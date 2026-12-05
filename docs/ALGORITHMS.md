# Klotski-3D 算法说明书

本文是核心引擎的完整算法参考：描述每类算法的**问题、原理、实现位置、复杂度、边界条件**，并给出对应的**可执行验证**。原则：每条原理都要有独立于实现的检查，而不是让实现自己证明自己。

阅读顺序建议：第 1 章（数据模型）→ 第 2 章（物理规则）→ 第 3 章（求解器）→ 第 4 章（生成器）→ 第 5 章（异步层）→ 第 6 章（UI 侧算法）。第 7 章列出已知的设计取舍与边界，第 8 章是原理—测试映射总表。

---

## 1. 数据模型与状态表示

### 1.1 网格与方块

棋盘是尺寸 `grid = [GX, GY, GZ]` 的三维整数网格。方块用轴对齐包围盒（AABB）表示：

```ts
interface BlockDef {
  id: string;
  size: [number, number, number]; // 各轴占据的格数
  pos: [number, number, number]; // 最小角坐标（不是中心）
  isCore?: boolean; // 目标块，全局唯一
  color: number;
}
interface ExitDef {
  pos: [number, number, number]; // 目标块需要到达的左上角坐标
  size: [number, number, number]; // 等于目标块尺寸
  dir: [number, number, number]; // 出口朝向（渲染门框用）
}
```

**关键约定**

- `pos` 是 AABB 的**最小角**，占据的格子是 `pos[k] … pos[k]+size[k]-1`。
- 所有关卡的 `exit.size` 都等于目标块尺寸；胜利判定只需比较 `core.pos == exit.pos`（见 §6.1）。
- 占用网格线性下标：`idx = x + GX * (y + GY * z)`，即 z 为最外层、x 为最内层。

### 1.2 两种模式的规则差异

| 维度         | 经典模式 `classic`       | 重力模式 `gravity`        |
| ------------ | ------------------------ | ------------------------- |
| 可移动方向   | 6 向（±x ±y ±z）         | 4 向（±x ±z，禁 y）       |
| 单次滑动格数 | 1 … `max(GX,GY,GZ)-1`    | 固定 1 格                 |
| 移动后       | 直接停下                 | 立即重力沉降              |
| 目标         | 目标块到达 `exit.pos`    | 同左                      |
| 方向常量     | `DIRS_6`（physics.ts:3） | `DIRS_4`（physics.ts:12） |

### 1.3 求解器状态池

求解器不用对象数组存状态，而用一组 TypedArray 池（`solver.ts:21-29`），状态 `s` 的坐标为 `ASTAR_POS_POOL[s * n * 3 + i * 3 + k]`：

| 数组                      | 类型          | 用途                             |
| ------------------------- | ------------- | -------------------------------- |
| `ASTAR_POS_POOL`          | `Uint8Array`  | 所有状态的全部方块坐标           |
| `ASTAR_PARENT_POOL`       | `Int32Array`  | 父状态下标，用于回放路径         |
| `ASTAR_G_COST`            | `Uint16Array` | 从起点到该状态的步数 g           |
| `ASTAR_MOVE_BLK/DIR/STEP` | `Uint8Array`  | 到达该状态所走的方块、方向、格数 |

池按需扩容（`ensurePools`，solver.ts:34），上限 `MAX_POOL_STATES = 1_200_000`。默认请求 140,000 状态，约 10MB 量级。

**为什么这样设计**：一次搜索可能产生数十万个状态，每个状态含十几个方块。用结构化对象会产生大量 GC 压力；扁平 TypedArray 让状态展开/复制变成连续内存拷贝，且坐标可直接位运算打包。

---

## 2. 物理与移动规则（`physics.ts`）

### 2.1 AABB 重叠判定

两方块重叠当且仅当**三个轴上的投影都严格相交**（physics.ts:23）：

```
overlap(a,b) ⇔ ∀k ∈ {x,y,z}: a.pos[k] < b.pos[k]+b.size[k] ∧ b.pos[k] < a.pos[k]+a.size[k]
```

三个方向都用严格不等号，因此**面接触不算重叠**。例如 `a` 的右边界恰好等于 `b` 的左边界（`a.pos[x]+a.size[x] == b.pos[x]`）时，第二个轴条件 `b.pos[x] < a.pos[x]+a.size[x]` 退化为 `b.pos[x] < b.pos[x]`，为假，于是整体判为不重叠。`findOverlap` 对全部方块两两检查，返回第一对冲突描述（physics.ts:35）。

### 2.2 滑动合法性 `canMove`

**原理**：一次滑 N 格合法 ⇔ 从第 1 格到第 N 格，**每一个中间位置**都在界内且不与其他方块重叠。

```ts
canMove(blocks, grid, block, dir, steps=1, gravity=false): boolean
```

实现（physics.ts:46）：

1. 重力模式下若 `dir[1] !== 0 || steps !== 1` 直接拒绝——重力只允许水平单格。
2. 对 `s = 1 … steps`：计算目标位置 `pos + dir*s`，检查六面是否在 `[0, grid)` 内。
3. 遍历其他方块（跳过自身 `id`），用 §2.1 的 AABB 检查碰撞。
4. 任一中间格失败即返回 `false`。

这保证**不能穿墙、不能穿过方块**：即使终点位置空着，中间被挡也非法。

`validDirections`（physics.ts:87）枚举 6 向或 4 向，过滤出 `canMove(...,1)` 为真的方向；求解器与 UI 的方向生成都基于此语义。

### 2.3 重力沉降 `settleGravity`

**原理**：把一个方块正下方的支撑抽走后，它沿 -y 逐格下落，直到触底（y=0）或下方有支撑。支撑判定是：**某个其他方块的顶面格 `other.pos[1]+other.size[1]-1` 恰好等于当前方块下一格 `belowY`，且两者 x/z 投影相交**（physics.ts:101-126）。

实现要点：

- 先按 `pos[1]` 升序排序，**自底向上**处理：底层方块先落定，上层方块下落时才能看到它们作为支撑。
- 排序数组 `sorted` 与 `blocks` 共享对象引用，因此连锁下落能观察到已落定方块的新位置。
- 返回 `Map<id, 下落格数>`，供渲染层做下落动画。
- 函数签名是 `readonly BlockDef[]` 但**会原地修改** `pos[1]`；调用方如需保留原状态必须先 `cloneBlocks`。

### 2.4 占用网格 `buildOccupancy`

把方块集合展开成 `Uint8Array(GX*GY*GZ)`，每格写入 `方块下标+1`，0 表示空（physics.ts:129）。用于测试与几何辅助；求解器内有等价的内联版本（§3.3）。

---

## 3. 求解器（`solver.ts`）

### 3.1 问题与总体策略

给定关卡盘面，求一条把目标块移到出口的最短操作序列。一次"操作"= 选中一个方块 + 一个方向 + 滑若干格，计 1 步。

采用**两阶段搜索**：

- **阶段 1：严格无权 BFS**。首次命中目标即全局最优，返回 `exact: true`。
- **阶段 2：加权 A\***。BFS 预算耗尽后启用，返回可行但**不保证最优**的解，`exact: false`。
- `bfsOnly = true` 时跳过阶段 2，触顶直接返回 `null`——供生成器校准 par，杜绝用次优解冒充精确解。
- `astarOnly = true` 时跳过阶段 1，直接进入加权 A\*——供生成器处理深盘面，快速拿到可行解（`exact: false`）。

### 3.2 状态编码与同形块规范化

**坐标打包**（`packPositionsToBigInt`，solver.ts:47）：每个坐标用 4 bit（0–15），每块 3 轴共 12 bit，n 块拼成一个 BigInt（最多 32 块 × 12 bit = 384 bit）。键可作为 `Map<bigint, …>` 的键。

**同形块等价合并**（solver.ts:110-160）：尺寸相同的**非核心**方块在逻辑上不可区分，交换它们的位置不产生新局面。实现把这类方块分为一组，编码时把组内坐标打包值排序后再写入键；核心块和尺寸唯一的方块单独编码。这大幅压缩搜索空间，且不会误合并不同状态（核心块永不参与分组）。

### 3.3 邻居展开 `expandNeighbors`

这是两个阶段共用的核心（solver.ts:178-319）：

1. 用内联占用网格写出当前状态所有方块占据的格子（值 = 方块下标+1）。
2. 遍历每个方块 `i`、每个方向 `d`、每个步数 `step = 1 … maxSlideSteps`：
   - 越界则 `break`（更远只会更越界）。
   - 检查方块 AABB 内所有格：若占用值非 0 且不是自己，则 `break`（被挡后更长步数必非法）。
   - 复制当前状态到新槽位，把该块坐标改为新位置。
3. **重力模式**：立刻做内联沉降——按 y 插入排序所有方块，逐块用 `ASTAR_SETTLE_OCC` 检查下方支撑并下落（solver.ts:240-280）。语义与 `physics.settleGravity` 一致，只是用占用网格加速。
4. 计算新状态的规范化键；若 `bestGMap` 中无此键或新 g 更小，则记录父指针、动作、g，并压入状态池。
5. 若新状态的目标块坐标等于 `exit.pos`，沿 `ASTAR_PARENT_POOL` 回溯并反转，得到路径。

**复杂度**：每个状态展开 `≤ n × |DIRS| × maxSlideSteps` 个候选，每个候选碰撞检查 `O(块体积)`；n ≤ 24。

### 3.4 BFS 阶段：为什么 exact=true 可信

FIFO 队列用 `head` 游标遍历状态池（solver.ts:321-342）。BFS 按步数层序展开，**第一次命中目标的状态层数就是最短步数**，因此 `exact: true` 在理论上成立。预算检查每 256 个状态做一次 `performance.now()`，避免频繁系统调用。

若 `noDeadline = true`（生成器用），截止时间设为 `Infinity`，只按状态数截断——保证同一输入跨机器确定性。

### 3.5 A\* 兜底阶段

当 BFS 因预算耗尽未找到解且 `bfsOnly = false` 时启用（solver.ts:352-453）：

- **启发函数** `h = 1.4 × 目标块到出口的曼哈顿距离 + 0.6 × 出口通道上的阻挡块数`（solver.ts:359-376）。
- **优先队列**：手写二叉最小堆 `heapIdx/heapF`（solver.ts:378-420），按 `f = g + 1.65 × h` 出队。
- 出队时用 `canonicalKey` 重新核对 `g`，丢弃过期条目（惰性删除）。
- 找到解返回 `exact: false`。

**注意**：该启发函数**不可采纳**（系数 1.4 > 1，且一次滑动可走多格而代价恒为 1），加上权重 1.65，所以 A\* 解**不保证最优**。这是有意的取舍：宁可给一个可行提示，也不空手返回。所有展示给用户的 `exact` 标记都如实反映这一点。

### 3.6 缓存与预算门控

`levelId !== "tmp"` 时启用单槽缓存（solver.ts:90-95）。缓存键包含：模式、levelId、起始状态键、状态上限、时间预算、`noDeadline`、`bfsOnly`、`astarOnly`。**预算参数必须进键**——否则短预算超时的 `null` 会被长预算调用误命中，误判无解。生成器调用一律用 `levelId: "tmp"` 绕过缓存。

预算参数语义：

| 参数           | 默认值  | 作用                                           |
| -------------- | ------- | ---------------------------------------------- |
| `maxStates`    | 140,000 | 状态池上限；`ensurePools` 会取 `≤1.2M`         |
| `timeBudgetMs` | 200     | 墙钟熔断（UI 提示调用设为 600）                |
| `noDeadline`   | false   | true 时忽略墙钟，只看状态数                    |
| `bfsOnly`      | false   | true 时触顶返回 null，不降级                   |
| `astarOnly`    | false   | true 时跳过 BFS，直接加权 A\*（`exact=false`） |

---

## 4. 关卡生成器（`generator.ts`）

### 4.1 种子到随机数

- `normalizeSeed`（generator.ts:14）：转大写、过滤非 `[A-Z0-9]`、截 6 位；空种子用 `generateSeedCode` 从 32 字符表随机生成。
- `hashSeed`（generator.ts:23）：FNV-1a 32 位哈希。
- `mulberry32`（generator.ts:32）：32 位 PRNG。

生成路径按 `mode:difficulty:seed#attempt` 播种，**每个 attempt 独立 PRNG**。生成过程不调用 `Math.random`（仅空种子时生成种子码会用），因此**同种子同盘面完全确定**。

### 4.2 经典模式：距离档位 + 阶梯走廊 + 定向搅动 + 补块

旧版只把目标块放在出口旁边，3×3 面上 2×2 核心只有 4 个合法位置，最大曼哈顿距离只有 2，所以“长途突围”在几何上就不可能。新版 `generateClassicLevel`（generator.ts）改为：

1. **选网格与出口**：easy `4×3×3 / 3×3×4`；medium `4×4×3 / 4×3×4`；hard `4×4×3 / 5×4×3`。出口可在出口面任意位置，**60% 靠边、40% 均匀**——靠边偏置保证远距目标有足够空间。
2. **采样目标距离**：枚举核心所有合法位置，算到出口的曼哈顿距离上限 `maxDist`；按难度权重采样目标距离。权重表 `CLASSIC_DIST_WEIGHTS` 的每一档都保留近/中/远，只是 easy 偏近、hard 偏远，所以同一难度内也会“有时近、有时远”。
3. **选远端起点**：在 `|d - target| ≤ 1` 的位置中随机选；`target ≥ 2` 优先选不与出口体积重叠的位置，`target ≥ 3` 优先选至少两个轴不同的位置。
4. **雕刻阶梯走廊**：`carveCorePath` 从起点到出口逐格移动核心，**每一步都尽量换轴**，把沿途核心体积标为 `-1`，出口格保留为 `1`。这一点很关键：逐轴走直线时核心可以一次滑到底，实测 par 只有 2–3；阶梯迫使核心反复转向，基础 par 直接拉到距离值。
5. **口袋与填块**：走廊边界随机再开 2–4 格口袋；剩余格子用 1–4 格方块填充，生成阶段上限 `MAX_GENERATED_BLOCKS = 24`（不是求解器的 32，见第 9 步）。
6. **标定 par**：easy 走严格 BFS（`bfsOnly + noDeadline`），必须拿到精确 par；medium/hard 的阶梯走廊会让 BFS 状态空间爆炸，**初始盘面也直接用 `astarOnly` 加权 A\***，par 记为上界。
7. **深盘面搅动**：medium/hard 走 12–16 步短程反向漫步——核心锁死（权重 ×0.05），障碍往走廊/出口赶（进出口 ×3、进走廊 ×1.8），只保留评分最高的 3 个快照、取第 1 个用 A\* 求解。
8. **选优**：同时校验距离档位（`|dist-target| ≤ 1`）、核心移动次数（`dist ≥ 3` 时 medium/hard 要求 ≥2）、`minPar`；满足即返回，否则保留综合分最高者。评分里 par 的权重（×3）高于距离（×8 惩罚），所以回退时也会优先给更深的解。easy 只接受精确解。
9. **补块（`densifyClassic`）**：选优通过后再把空位填满，见下。

**为什么需要补块**：走廊是空位的主要来源。2×2 核心的走廊必然 2 格宽，一条贯穿盘面的走廊就吃掉 25%–40% 的格子，盘面看起来"空荡荡"。但走廊里有一半格子是**核心路过之后就再也不用的**，这部分完全可以让别的块住进去。

`densifyClassic` 分两段：

- **安全格（免费）**：先按已求出的解回放整条路径，记录**每个块在每一步占用的格子**（`touchedMask`）。路径上从未被任何块碰过的空格，填进去不会影响任何一步移动——原解依然成立，所以 `par` 和精确性都不用重算，直接填。
- **走廊格（验证）**：剩下的空格逐块试填 1×1，每填一块用 A\*（`maxStates: 2500`）重解验证，解不出或 `par` 超过 `fillMaxPar` 就回滚。试填次数写死 `FILL_MAX_TRIES = 14`，**不按墙钟截断**——按时间截断会让同一个 seed 在不同机器上生成不同的关卡，破坏可复现性。

补块不只是"填满"：盘子越满，核心越难直冲，`par` 会顺带上升（实测 easy 4.0→4.4、medium 8.5→9.6、hard 8.4→9.4）。所以**密度和难度在这里不是对立的**，`fillMaxPar`（easy 5 / medium 19 / hard ∞）就是用来防止"简单关被填成中等关"的闸门。

**为什么补完还要复解（`FILL_VERIFY_STATES = 20000`）**：安全格虽然不影响原解，却会改变 A\* 的搜索顺序。实测 seed `73Y89Y` 的 medium 盘面：18 块时 8000 状态就能解出 par 11，补 3 块后仍**有解**，但要跑到 30 万状态、193 秒才找得到。关卡本身没问题，可求解器（以及依赖它的测试、未来的提示功能）会被这种盘面拖死。所以补完必须能在 20000 状态内重新解出来，否则整关回退到未补块版本——守住的是"**便宜地**能解"，不是"能解"。

**踩过的坑**：`touchedMask` 最初只标记每一步的**落点**，忘了经典模式一次滑动可以走多格。结果"安全格"被填进了滑行路径中间，原解直接被堵死，生成出的关卡实际不可解。现在按 `k = 1..steps` 逐格标记中间位置。

**为什么 easy 不能提前返回**：easy 的初始盘面就是“走廊全空”，核心能一路直冲，par 只有 2–3。早期版本拿到第一个候选就 `return`，导致 easy 长期停在 par≈3。现在 easy 也会跑完全部尝试，并用“推障碍堵门”把 1–2 个障碍推进出口，取其中最深的一局。

**几何上限（实测结论）**：2×2 核心要求走廊至少 2 格宽，而 2 格宽的走廊在 ≤60 格的盘面上无法做成互不重叠的迷宫——绕回来就会和自身连通成空地，核心反而能直冲。因此随机经典的 par 上限约为 **13**；内置手工关卡（`c_02` par 10、`c_07` par 13）也落在同一区间。想要 par 20+ 必须改结构（更小的核心或更大的盘面），不是调参能解决的。

### 4.3 重力模式：支撑结构 + 沉降漫步

`generateGravityLevel`（generator.ts:479）：

1. **选网格与出口**：出口在底面 y=0 的 +z 或 +x 边界，目标块 2×2×1 或 1×2×2。
2. **支撑结构**：目标块初始放在 `liftY` 层（hard 且 GY≥4 时 45% 概率为 2，否则 1），下方每一层放一块与目标块同脚印的 1 高支撑块。
3. **散块**：随机放置 `extra` 个块（3/4/5 个），要求底层仍有至少 4 个空格，避免开局堵死。
4. **沉降漫步**（generator.ts:640-740）：只允许水平移动，每步后立即 `settleGravity`。候选权重：新状态未见过 ×2.5，见过 ×0.4，目标块远离出口额外 +2.2。新颖性 key 必须在**沉降后**计算，与 `seenStates` 存储坐标一致。
5. 记录评分最高的 3 个快照，逐个用 BFS 校准 par，达到 `minPar` 即返回。

### 4.4 难度参数

| 模式 | 难度 | 网格 | 漫步步数 | minPar | maxTry | BFS 上限 | fillMaxPar |
| ------- | ------ | ------------- | -------- | ------ | ------ | -------- |
| classic | easy | 4×3×3 / 3×3×4 | 12 | 5 | 5 | 30k | 5 |
| classic | medium | 4×4×3 / 4×3×4 | 12 | 8 | 8 | 30k | 19 |
| classic | hard | 4×4×3 / 5×4×3 | 16 | 10 | 12 | 30k | ∞ |
| gravity | easy | 3×3×3 | 28 | 4 | 12 | 80k | — |
| gravity | medium | 3×3×4 / 4×3×3 | 40 | 6 | 14 | 120k | — |
| gravity | hard | 4×3×3 / 4×3×4 | 54 | 8 | 16 | 150k | — |

**洗牌注意**：曾用 `[...pool].sort(() => rng()-0.5)` 洗牌，这是非法比较器（不满足传递性，且 JS 引擎排序实现不同会产生不同结果）。现改为 Fisher-Yates（generator.ts:281），保证跨引擎确定性。

### 4.5 合法性、可解性与 par 语义

- **合法**：放置阶段逐格检查占用与边界；候选校准前调用 `findOverlap` 过滤；生成阶段块数不超过 `MAX_GENERATED_BLOCKS = 24`，补块后不超过 `MAX_SOLVER_BLOCKS = 32`。
- **有解**：初始盘面有一条从核心起点到出口的完整走廊，必然可解；推障碍和反向漫步都只走合法移动，因此每个快照可解；A\* 返回的是一条真实可回放的路径。补块阶段安全格不影响任何一步（见 §4.2 踩过的坑），走廊格逐块复解验证，最后还有一道 20000 状态的复解门禁。
- **par 精确性**：
  - easy：只接受 `bfsOnly + noDeadline` 的严格 BFS 结果，`parIsExact = true`。
  - medium/hard：初始盘面与搅动快照都用加权 A\*，`parIsExact = false`，`precomputedPar` 是**可达上界**，UI 显示“参考”。
- **实测（8 种子/难度，模块版与单文件版一致，补块后）**：

| 难度   | par 均值（区间） | 方块 | 空位占比 | 精确 par | 平均耗时 |
| ------ | ---------------- | ---- | -------- | -------- | -------- |
| easy   | 4.4（4–5）       | 19.1 | 27.1%    | 8/8      | 2.1s     |
| medium | 9.6（8–14）      | 26.6 | 21.1%    | 0/8      | 2.6s     |
| hard   | 9.4（5–14）      | 28.6 | 27.0%    | 0/8      | 5.7s     |

- **补块前后对比（同一组种子）**：medium 空位 29.7%→21.1%、方块 22.5→26.6、par 8.5→9.6；hard 空位 37.6%→27.0%、方块 22.8→28.6、par 8.4→9.4；easy 空位 37.0%→27.1%、par 4.2→4.4（仍 8/8 精确）。空位普遍降了约四分之一到三分之一。
- **复解门禁**：8 个种子 × 3 档全部能在 20000 状态内重新解出（单次 0.01–0.19s），这条不满足就整关回退，所以不存在"有解但解不动"的关卡。
- **难度阶梯**：easy/medium/hard 的 par 均值是 4.4 / 9.6 / 9.4。medium 与 hard 在 par 上几乎持平——这是 §4.2 几何上限的直接后果（走廊长度换来的 par 增量只有 +1 左右），hard 的区分度主要落在方块数（28.9 vs 26.6）和走廊长度上，而不是 par。
- **耗时**：补块是生成耗时的大头（easy +1.4s、medium +1.3s、hard +1.2s）。hard 的 5.7s 里有 4.5s 是补块之前就存在的基线（12 次 attempt，每次 A\* + 16 步漫步），不是补块引入的。
- **离群值**：medium/hard 偶尔仍会给出 par≈5 的偏浅局面（搅动后盘面不可解，只能回退到初始解）。这是 A\* 兜底的固有代价，`minPar` 只影响回退时的排序，不是硬保证。
- **回归验证**：`tests/generator.test.ts` 对每局重解并回放；`tests/solver.invariants.test.ts` 用独立 BFS oracle 交叉验证 easy 的精确 par。

---

## 5. 异步 Worker 层

`solver.worker.ts` / `generator.worker.ts` 在 Worker 线程调用核心算法；`*-client.ts` 维护请求 id → Promise 的映射。

**通信协议**：请求含 `type/id/参数`；响应含 `type/id/result|level/elapsedMs/error`。

**可靠性机制**（近期修复）：

- **错误传播**：worker 内 `try/catch` 捕获异常，通过 `error` 字段回传；客户端 `reject(new Error(error))`，不再把崩溃误读成"无解"（solver-client.ts:25、generator-client.ts:29）。
- **超时**：两个客户端各设 15 秒兜底超时（生成器实测最坏 <0.6s，求解器有自身 `timeBudgetMs`）。超时后 `pending.delete(id)` 并 reject。
- **资源清理**：`onmessage`/`onerror`/超时/`dispose` 四条路径都清除 timer；`dispose` 会 reject 所有在途 Promise，避免悬空。
- **降级**：环境无 `Worker` 时回退到同步调用（会阻塞主线程，仅兜底）。
- **ESM worker**：`vite.config.ts` 设 `worker.format = "es"`，两个 `new Worker(new URL(...))` 都带 `{ type: "module" }`。dev 下 Vite 直接提供带 `import` 的模块文件，若用 classic worker（iife）会当成普通脚本解析并抛 `Cannot use import statement outside a module`；生产构建则把 worker 打成独立 ESM chunk。

---

## 6. UI 侧算法（`legacy/game.js`）

### 6.1 移动执行与胜利判定

- `canMoveOffset`（game.js:960）是 `physics.canMove` 的 UI 镜像（逐格边界 + AABB + 重力约束）。两者逻辑当前一致，但**是重复实现**，存在漂移风险。
- `executeMove`（game.js:995）是唯一执行入口：拖拽、键盘、点击幽灵三条交互路径最终都调用它。它强制重力模式 `steps=1`，压入历史快照，`moveCount++`，移动方块并沉降，最后调用 `assertNoBlockOverlap` 开发期哨兵。
- **胜利判定**（game.js:1036）：目标块 `pos` 三个坐标等于 `exit.pos` 即通关。

### 6.2 重力预览

`simulateGravityPreview`（game.js:985）克隆所有方块，把移动块平移一格后调用 `settleGravity`，返回模拟盘面与下落格数；`refreshVisualGuides` 据此画幽灵。因为预览与实际执行复用同一个 `settleGravity`，源块的落点显示一定准确。

### 6.3 拆解视图与提示

- `getExplodedWorldPos` / `updateBoardExplodeTransform`（game.js:348、352）：按拆解系数 `factor` 对棋盘做 XZ 缩放与 Y 拉伸，出口门框跟随出口格的新位置。
- 提示按钮调用 `solveAsync`，把第一步高亮为落点；请求期间记录 `levelId` 与 `moveCount`，返回后校验，避免关卡/步数已变时写入过期提示。

---

## 7. 已知设计取舍与边界

这些不是当前 bug，但在扩展功能时需要留意：

1. **出口判定只看坐标**：`core.pos == exit.pos`，未校验 `exit.size/dir`。现有关卡二者恒一致。
2. **求解器占用网格固定 64 格**（solver.ts:27）：网格体积 >64 时越界写被静默丢弃，碰撞检测失效。现有关卡最大 60 格（5×4×3），仍留 4 格余量。
3. **A\* 启发不可采纳**：`exact=false` 的解只保证可行，不能当最优 par 展示；生成器把它的长度作为参考上界，UI 用“参考”标签承接。
4. **重力 hard 的抬升代码不可达**：`liftY` 要求 `GY >= 4`，但 hard 网格 GY 恒为 3，双层支撑分支永不触发。
5. **生成器回退候选不校验 minPar**：easy 可能返回 par=2/3 的关（par 仍精确），medium/hard 的参考 par 可能低于 `minPar`。
6. **经典模式长距离局可能是参考 par**：走廊把解深度推高后，严格 BFS 的状态数会指数爆炸；medium/hard 的深盘面改用加权 A\*，`parIsExact=false`。如果必须保证最优 par，只能缩回短距离棋盘，二者不可兼得。
7. **经典模式最大网格 5×4×3**：4×4×4 及更大的盘面在 24 块生成上限下 BFS/A\* 都明显变慢，暂不纳入随机生成。受此限制，随机经典关的 par 上限约 13（见 §4.2 几何上限），难度阶梯只能做到 4 / 9.5 / 9.5 这个量级。另外求解器的 `ASTAR_OCC_GRID` 固定 `Uint8Array(64)`，**盘面格数不能超过 64**，这也是 6×4×3（72 格）不能用的原因。
8. **`canMoveOffset` 与 `canMove` 重复**：需保持同步，建议未来统一为同一实现。
9. **教学关判定**：`evaluateStaticTutorial` 逐条比对实际执行动作前缀，撤销会同步回退 trace。

---

## 8. 原理—测试映射总表

| 原理                                                                            | 检查文件                          |
| ------------------------------------------------------------------------------- | --------------------------------- |
| AABB 重叠 / 越界 / 自身放行                                                     | `tests/physics.test.ts`           |
| 滑动分解（多格 ⇔ 逐格合法）                                                     | `tests/physics.test.ts`           |
| 重力方向约束 / 沉降 / 支撑 / 顺序                                               | `tests/physics.test.ts`           |
| 占用网格索引一致性                                                              | `tests/physics.test.ts`           |
| 内置关卡合法性 / 教学路径回放                                                   | `tests/levels.test.ts`            |
| 全部内置关 par 与求解器一致                                                     | `tests/solver.test.ts`            |
| 无解不得编造解 / 起点在出口返回空解                                             | `tests/solver.invariants.test.ts` |
| 解的多格滑动可分解且仍达出口                                                    | `tests/solver.invariants.test.ts` |
| 求解确定性                                                                      | `tests/solver.invariants.test.ts` |
| **BFS 最优性（独立朴素 BFS 交叉验证）**                                         | `tests/solver.invariants.test.ts` |
| 重力沉降语义一致性（oracle 用 `settleGravity`）                                 | `tests/solver.invariants.test.ts` |
| 预算门控：`bfsOnly` 触顶返回 null / `astarOnly` 跳过 BFS / A\* 兜底 exact=false | `tests/solver.invariants.test.ts` |
| 生成器：无重叠 / 界内 / 可解且可回放；easy 精确 par                             | `tests/generator.test.ts`         |
| 种子确定性与脏种子规范化                                                        | `tests/generator.test.ts`         |
| 大规模种子压力（默认跳过，`STRESS=1` 启用）                                     | `tests/generator.stress.test.ts`  |
| Worker ESM 配置一致性（dev 专属语法错误守卫）                                   | `tests/worker-config.test.ts`     |
| 真实浏览器端到端（生成 + 提示）                                                 | `tools/e2e-smoke.mjs`             |

**关于独立 oracle**：`tests/solver.invariants.test.ts` 内实现了一个与位压缩求解器完全无关的朴素 BFS（普通对象状态 + 字符串键），对内置小关卡和随机 easy 关卡断言 `solver.par == oracle 最短步数 == 声明 par`。这是"`exact=true` 即真实最优"的独立证明，而不是求解器自证。
