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

### 4.2 经典模式：多种核心尺寸 + 阶梯走廊 + 大块优先填充 + 补块

**核心尺寸不固定**。随机经典关按难度加权从 6 种形状里选目标块，贴出口那一轴厚度恒为 1：

| 出口轴 | 可选核心尺寸                       |
| ------ | ---------------------------------- |
| z 面   | `1×1×1`、`2×1×1`、`1×2×1`、`2×2×1` |
| x 面   | `1×1×1`、`1×1×2`、`1×2×1`、`1×2×2` |

权重按难度倾斜：easy 偏大块（`0.12/0.18/0.25/0.45`）、medium 均匀、hard 偏小块（`0.58/0.2/0.15/0.07`）——因为 2×2 核心要求 2 格宽走廊，在 ≤60 格盘面上 par 上限只有 13 左右，做不出 hard 需要的深度。这样同一难度内核心形状有变化，而 par 阶梯仍能维持。

大核心（体积 ≥4）自动换到更大的盘面（easy 用 `4×4×3 / 5×4×3`，medium/hard 用 `5×4×3`），避免 2 格宽走廊在 36 格小盘上吃掉 37% 的格子。

1. **选核心尺寸与盘面**：按上面的权重和出口轴抽样，再按体积选盘面。
2. **选网格与出口**：出口可在出口面任意位置，**60% 靠边、40% 均匀**。
3. **采样目标距离**：枚举核心所有合法位置，按难度权重采样曼哈顿距离，在 `|d - target| ≤ 1` 的位置中选起点；`target ≥ 3` 优先选至少两个轴不同的位置。
4. **雕刻阶梯走廊**：`carveCorePath` 从起点到出口逐格移动核心，**每一步尽量换轴**。直线走廊会让核心一次滑到底，阶梯迫使它反复转向。
5. **口袋与填块**：走廊边界再开 2–4 格口袋；剩余格子用 1–4 格方块填充，生成阶段上限 `MAX_GENERATED_BLOCKS = 24`。
6. **形状放置（`pickShapePlacement`）**：当前格可以落在方块的**任意一格**，而不只是最小角；形状按体积**降序**尝试，plate 不再限量。这是 1×1 块占比从 ~70% 降到 30%–40% 的关键。
7. **标定 par**：easy 走严格 BFS（`bfsOnly + noDeadline`）；medium/hard 直接用 `astarOnly` 加权 A\*，par 记上界。`strictBand=true` 时 `minPar` / `maxPar` 是硬边界：补块后仍越界的候选直接丢弃、换 attempt；最后一轮兜底才允许下浮 2 步。
8. **搅动**：medium/hard 走 12–16 步短程反向漫步，核心锁死（×0.05），障碍往走廊/出口赶（×3 / ×1.8），只保留评分最高快照。
9. **补块（`densifyClassic`）**：把走廊里核心路过之后不再使用的空格填住，同样大块优先。

**补块（`densifyClassic`）**

- **安全格（免费）**：回放整条解路径，记录**每个块在每一步占用的格子**（`touchedMask`，含多格滑动的中间位置）。路径上从未被碰过的空格直接填，原解依然成立。
- **走廊格（验证）**：逐块试填，每填一块用 A\*（2500 状态）重解，解不出或 par 超 `fillMaxPar` 就回滚。试填次数写死 `FILL_MAX_TRIES = 14`，**不按墙钟截断**——按时间截断会破坏 seed 可复现性。
- **复解门禁（`FILL_VERIFY_STATES = 20000`）**：补块不改变原解，却会改变 A\* 的搜索顺序。实测曾有盘面补 3 块后从 8000 状态可解劣化到 30 万状态 / 193 秒。所以补完必须能在 20000 状态内重新解出，否则整关回退。

**踩过的坑**

- `touchedMask` 最初只记落点，忘了经典模式一次滑动可走多格，"安全格"被填进滑行路径把原解堵死；现按 `k = 1..steps` 逐格标记。
- easy 补块后曾因 `kept === 0` 跳过 BFS 复算。安全格是按 A\* 解算的，而精确 par 走 BFS，**两条路径不同**，补块仍可能堵掉最短解。现在 easy 无条件复跑 BFS。
- 独立 oracle 的状态键曾把核心和其它块一起排序。核心可能是 1×1，与补块同尺寸；现在 oracle 把核心单独编码（求解器本来就排除核心）。
- 全局替换核心尺寸时曾误改重力模式，导致重力 oracle 失败——改尺寸必须限定在 `generateClassicLevel` 段落内。

**试过但否决的路线：从密集已解盘反向游走**

原型做了核心 2×2×1 / 1×2×1 / 1×1×1 三版，从"核心在出口、密集 packing、留 6–8 个空格"的已解状态反向合法游走，规划核心路径 + 贪心清障。密度极好（空位 5%–12%），但**核心平均只能离出口 1–2 格**：贪心清障无法把有限的空格资源赶到核心前方，即使有 11 个合法块移动也清不开。这是滑块的本质困难，不是实现问题，所以放弃。

### 4.3 重力模式：支撑结构 + 沉降漫步

`generateGravityLevel`（generator.ts:479）：

1. **选网格与出口**：出口在底面 y=0 的 +z 或 +x 边界，目标块 2×2×1 或 1×2×2。
2. **支撑结构**：目标块初始放在 `liftY` 层（hard 且 GY≥4 时 45% 概率为 2，否则 1），下方每一层放一块与目标块同脚印的 1 高支撑块。
3. **散块**：随机放置 `extra` 个块（easy/medium/hard = 5/7/10），允许在已有方块顶上继续叠（整块底面必须有支撑），只要求底层至少留 2 个空格，避免开局堵死。早期只铺地板、`extra` 只有 3/4/5，空位占比高达 61%–71%，重力连锁几乎不发生。
4. **沉降漫步**（generator.ts:640-740）：只允许水平移动，每步后立即 `settleGravity`。候选权重：新状态未见过 ×2.5，见过 ×0.4，目标块远离出口额外 +2.2。新颖性 key 必须在**沉降后**计算，与 `seenStates` 存储坐标一致。
5. 记录评分最高的 5 个快照。easy/medium 逐个用精确 BFS 校准；hard 的候选状态空间太大，只解评分最高的 3 个并用加权 A*（返回真实可回放路径，par 记上界），取最接近 `targetPar` 且在 `[minPar, maxPar]` 内的一个。

### 4.4 难度参数

| 模式    | 难度   | 网格（小核心 / 大核心）       | 核心尺寸            | 漫步步数 | par 区间 | maxTry | BFS 上限 | fillMaxPar |
| ------- | ------ | ----------------------------- | ------------------- | -------- | -------- | ------ | -------- | ---------- |
| classic | easy   | 4×3×3 / 3×3×4 · 4×4×3 / 5×4×3 | 加权 6 选 1         | 12       | 5–9      | 10     | 30k      | 5          |
| classic | medium | 4×4×3 / 4×3×4 · 5×4×3         | 加权 6 选 1         | 12       | 8–12     | 16     | 30k      | 19         |
| classic | hard   | 4×4×3 / 5×4×3 · 5×4×3         | 加权 6 选 1（偏小） | 16       | 13–∞     | 16     | 30k      | ∞          |
| gravity | easy   | 3×3×3                         | 2×2×1 / 1×2×2       | 28       | 4–8      | 12     | 80k      | —          |
| gravity | medium | 3×3×4 / 4×3×3                 | 2×2×1 / 1×2×2       | 40       | 9–12     | 8      | 120k     | —          |
| gravity | hard   | 4×3×3 / 4×3×4                 | 2×2×1 / 1×2×2       | 54       | 11–26    | 6      | 150k     | —          |

> classic 的 `strictBand=true`：补块后仍越界的候选直接丢弃并换 attempt，`minPar` 是硬边界。hard 的 13 是实测能稳定命中的下限（15 只有约六成 seed 能达标，兜底反而会掉到 12–14）。gravity 的 hard 允许在最后一轮兜底下浮 2 步，实测 10–17、均值 12.5。

**洗牌注意**：曾用 `[...pool].sort(() => rng()-0.5)` 洗牌，这是非法比较器（不满足传递性，且 JS 引擎排序实现不同会产生不同结果）。现改为 Fisher-Yates（generator.ts:281），保证跨引擎确定性。

### 4.5 合法性、可解性与 par 语义

- **合法**：放置阶段逐格检查占用与边界；候选校准前调用 `findOverlap` 过滤；生成阶段块数不超过 `MAX_GENERATED_BLOCKS = 24`，补块后不超过 `MAX_SOLVER_BLOCKS = 32`。
- **有解**：初始盘面有一条从核心起点到出口的完整走廊，必然可解；推障碍和反向漫步都只走合法移动，因此每个快照可解；A\* 返回的是一条真实可回放的路径。补块阶段安全格不影响任何一步（见 §4.2 踩过的坑），走廊格逐块复解验证，最后还有一道 20000 状态的复解门禁。
- **par 精确性**：
  - classic easy：只接受 `bfsOnly + noDeadline` 的严格 BFS 结果，`parIsExact = true`。
  - classic medium/hard：初始盘面与搅动快照都用加权 A\*，`parIsExact = false`，`precomputedPar` 是**可达上界**，UI 显示“参考”。
  - gravity easy/medium：精确 BFS，`parIsExact = true`。
  - gravity hard：候选状态空间太大，精确 BFS 在 60k 内经常搜不完（只剩软候选可解，兜底会掉回 6–8 步）。改用加权 A\*，`parIsExact = false`，par 记上界。
- **实测（classic 20 种子/难度，gravity 10 种子/难度）**：

| 难度   | par 均值 | 空位占比 | 1×1 块占比 | 核心形状种类（8 局） | 精确 par | 平均耗时 |
| ------ | -------- | -------- | ---------- | -------------------- | -------- | -------- |
| easy   | 5.0      | ~18%     | ~24%       | 5 种                 | 10/10    | 0.3s     |
| medium | 10.7     | ~19%     | ~32%       | 4 种                 | 0/10     | 1.4s     |
| hard   | 17.4     | ~10%     | ~39%       | 4 种                 | 0/10     | 1.0s     |

gravity 三档实测：easy par 4–7（均值 5.5，空位 49%）、medium 9–11（均值 9.8，空位 52%）、hard 10–17（均值 12.5，空位 44%），均无生成失败。

独立 HTML 版（同 8 种子）为 easy 5.0 / 11.5% / 32%、medium 12.5 / 11.5% / 39%、hard 14.5 / 16% / 32%，核心形状各 4–5 种，与模块版一致（求解预算不同导致 par 有浮动）。

- **核心尺寸多样化**：8 局里 easy 出现 `1×1×1 / 1×2×1 / 2×1×1 / 2×2×1 / 1×2×2`，hard 出现 `1×1×1 / 1×1×2 / 1×2×1 / 2×1×1 / 2×2×1`。目标块不再固定，视觉上有大小变化。
- **代价**：核心尺寸和 par 上限强相关——2×2 核心在 ≤60 格盘面上 par 上限约 13，1×1 核心能到 25+。所以 hard 的权重偏小核心，平均 par 从固定 1×1 时的 25.1 回落到 14.8，但仍高于 medium（12.6），阶梯没有反转。
- **与最初版本对比**：空位从 27%/21%/27% 降到 ~18%/19%/10%，1×1 块从 ~70% 降到 24%–39%；难度阶梯改为不重叠的硬边界（easy 5–9、medium 8–12、hard 13+），hard 不再出现 11–13 步的“假困难”。
- **复解门禁**：8 种子 × 3 档全部在 20000 状态内可重解，不存在“有解但解不动”的关卡。
- **离群值**：classic 的 `strictBand` 会把越界候选丢掉并换 attempt，最后一轮才允许下浮 2 步；20 种子实测 hard 13–39、无生成失败。gravity hard 仍可能在最后一轮兜底到 10 步（低于 `minPar=11`），但已从原来的 6–33 收敛到 10–17。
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
- 提示按钮调用 `solveAsyncDetailed`，把第一步高亮为落点；请求期间记录 `levelId` 与 `moveCount`，返回后校验，避免关卡/步数已变时写入过期提示。
- **内部块选中**：射线默认只取最近命中，密盘面上内部块会被外壳挡住。现在底栏 `‹ / ›`（与 `[` / `]` 共用 `cycleSelectedBlock`）可循环可移动块；`Alt + 点击` 或触屏长按同一位置会沿射线由外到内逐块切换（`nextRayBlockId` 纯函数 + 单测）。触屏点绿色落点改为**抬起时执行**，长按则取消移动、切换选中，避免长按时误走一步。

---

## 7. 已知设计取舍与边界

这些不是当前 bug，但在扩展功能时需要留意：

1. **出口判定只看坐标**：`core.pos == exit.pos`，未校验 `exit.size/dir`。现有关卡二者恒一致。
2. **求解器占用网格按盘面体积动态扩容**（solver.ts `ensureOccGrid`）：早期写死 64 格，盘面 >64 时越界写被静默丢弃、所有方向都判成“堵住”且不报错；现已按 `GX*GY*GZ` 扩容，并有 6×4×3（72 格）的回归测试。
3. **A\* 启发不可采纳**：`exact=false` 的解只保证可行，不能当最优 par 展示；生成器把它的长度作为参考上界，UI 用“参考”标签承接。
4. **重力 hard 的抬升代码不可达**：`liftY` 要求 `GY >= 4`，但 hard 网格 GY 恒为 3，双层支撑分支永不触发。
5. **回退候选的 minPar**：classic 的 `strictBand` 已把 `minPar` 变成硬边界（最后一轮允许下浮 2 步）；gravity 的 hard 仍可能在最后一轮兜底到 `minPar-1`（实测 10 步），换 seed 可避开。
6. **经典模式长距离局可能是参考 par**：走廊把解深度推高后，严格 BFS 的状态数会指数爆炸；medium/hard 的深盘面改用加权 A\*，`parIsExact=false`。如果必须保证最优 par，只能缩回短距离棋盘，二者不可兼得。
7. **经典模式随机生成仍限 5×4×3**：更大的盘面在 24 块生成上限下 BFS/A\* 明显变慢，暂不纳入。求解器的占用网格已动态扩容（不再有 64 格硬限制），6×4×3 可用于内置关卡/后续扩展。随机经典关的核心尺寸按权重变化（见 §4.2）；小核心 par 可到 25+，2×2 核心受几何限制上限约 13，所以 hard 必须偏小核心。
8. **`canMoveOffset` 与 `canMove` 重复**：需保持同步，建议未来统一为同一实现。
9. **教学关判定**：`evaluateStaticTutorial` 逐条比对实际执行动作前缀（逻辑抽到 `ui/tutorial.ts` 的 `matchTutorialProgress`，由 `tests/tutorial.test.ts` 覆盖），撤销会同步回退 trace；下一步的选中态无条件跟随提示块。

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
