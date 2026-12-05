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

### 3.2 状态编码与同形块规范化

**坐标打包**（`packPositionsToBigInt`，solver.ts:47）：每个坐标用 4 bit（0–15），每块 3 轴共 12 bit，n 块拼成一个 BigInt（最多 24 块 × 12 bit = 288 bit）。键可作为 `Map<bigint, …>` 的键。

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

`levelId !== "tmp"` 时启用单槽缓存（solver.ts:90-95）。缓存键包含：模式、levelId、起始状态键、状态上限、时间预算、`noDeadline`、`bfsOnly`。**预算参数必须进键**——否则短预算超时的 `null` 会被长预算调用误命中，误判无解。生成器调用一律用 `levelId: "tmp"` 绕过缓存。

预算参数语义：

| 参数           | 默认值  | 作用                                   |
| -------------- | ------- | -------------------------------------- |
| `maxStates`    | 140,000 | 状态池上限；`ensurePools` 会取 `≤1.2M` |
| `timeBudgetMs` | 200     | 墙钟熔断（UI 提示调用设为 600）        |
| `noDeadline`   | false   | true 时忽略墙钟，只看状态数            |
| `bfsOnly`      | false   | true 时触顶返回 null，不降级           |

---

## 4. 关卡生成器（`generator.ts`）

### 4.1 种子到随机数

- `normalizeSeed`（generator.ts:14）：转大写、过滤非 `[A-Z0-9]`、截 6 位；空种子用 `generateSeedCode` 从 32 字符表随机生成。
- `hashSeed`（generator.ts:23）：FNV-1a 32 位哈希。
- `mulberry32`（generator.ts:32）：32 位 PRNG。

生成路径按 `mode:difficulty:seed#attempt` 播种，**每个 attempt 独立 PRNG**。生成过程不调用 `Math.random`（仅空种子时生成种子码会用），因此**同种子同盘面完全确定**。

### 4.2 经典模式：口袋雕刻 + 反向漫步

`generateClassicLevel`（generator.ts:124）：

1. **选网格与出口**：按难度取网格（easy 3×3×3；medium/hard 3×3×4 或 4×3×3）；72% 概率出口在 +z 面，否则 +x 面；出口位置在边界随机。
2. **L 型口袋**：目标块初始放在出口位置；从其相邻位置选一个"远离方向"，把目标块大小的一片格子标为预留空腔（`-1`）。再在空腔边界随机挑 2–3 格加入口袋，形成 L 形空腔。
3. **填块**：把剩余空格洗牌后，用小方块（1×1×1、1×2×1、2×1×1、1×1×2）和大板（2×1×2 等）逐个填充，保证不重叠、不越界。
4. **反向漫步**（generator.ts:341-442）：从"目标块已在出口"的可解局面出发，随机执行合法移动，**故意让目标块远离出口**（权重 ×3.5），让其他块进入出口区域（权重 ×2.5），并避开已访问状态。每步按评分
   `rank = 目标块距离×4 + 出口阻挡块数×3 + 步数×0.25`
   记录"最好"快照。因为从可解状态反向走，快照必然可解。
5. **精确校准**：对最佳快照调用 `solve(..., { noDeadline: true, bfsOnly: true })`；只有 `sol.exact` 才接受，`precomputedPar = sol.moves.length`。若 par 达到 `minPar` 立即返回，否则保留 par 最高者作为回退候选。
6. 最多尝试 `maxTry` 次（easy 16 / medium 20 / hard 12）。

### 4.3 重力模式：支撑结构 + 沉降漫步

`generateGravityLevel`（generator.ts:479）：

1. **选网格与出口**：出口在底面 y=0 的 +z 或 +x 边界，目标块 2×2×1 或 1×2×2。
2. **支撑结构**：目标块初始放在 `liftY` 层（hard 且 GY≥4 时 45% 概率为 2，否则 1），下方每一层放一块与目标块同脚印的 1 高支撑块。
3. **散块**：随机放置 `extra` 个块（3/4/5 个），要求底层仍有至少 4 个空格，避免开局堵死。
4. **沉降漫步**（generator.ts:640-740）：只允许水平移动，每步后立即 `settleGravity`。候选权重：新状态未见过 ×2.5，见过 ×0.4，目标块远离出口额外 +2.2。新颖性 key 必须在**沉降后**计算，与 `seenStates` 存储坐标一致。
5. 记录评分最高的 3 个快照，逐个用 BFS 校准 par，达到 `minPar` 即返回。

### 4.4 难度参数

| 模式    | 难度   | 网格          | 漫步步数 | minPar | maxTry | BFS 上限 |
| ------- | ------ | ------------- | -------- | ------ | ------ | -------- |
| classic | easy   | 3×3×3         | 28       | 4      | 16     | 40k      |
| classic | medium | 3×3×4 / 4×3×3 | 44       | 6      | 20     | 40k      |
| classic | hard   | 3×3×4 / 4×3×3 | 64       | 8      | 12     | 40k      |
| gravity | easy   | 3×3×3         | 28       | 4      | 12     | 80k      |
| gravity | medium | 3×3×4 / 4×3×3 | 40       | 6      | 14     | 120k     |
| gravity | hard   | 4×3×3 / 4×3×4 | 54       | 8      | 16     | 150k     |

**洗牌注意**：曾用 `[...pool].sort(() => rng()-0.5)` 洗牌，这是非法比较器（不满足传递性，且 JS 引擎排序实现不同会产生不同结果）。现改为 Fisher-Yates（generator.ts:281），保证跨引擎确定性。

### 4.5 为什么生成的关卡一定合法、有解、par 精确

- **合法**：放置阶段逐格检查占用与边界；候选校准前调用 `findOverlap` 过滤。
- **有解**：初始局面（目标块在出口 / 未被堵死的快照）可解，反向漫步只沿合法移动走，因此每个快照可解。
- **par 精确**：只接受 `bfsOnly + noDeadline` 的严格 BFS 结果，`exact` 必为 true；若求解失败则丢弃该候选。
- **实测**：两模式 × 三难度 × 15 种子 = 90 局，无重叠、无越界、par 与独立 BFS 重算完全一致，失败 0。

---

## 5. 异步 Worker 层

`solver.worker.ts` / `generator.worker.ts` 在 Worker 线程调用核心算法；`*-client.ts` 维护请求 id → Promise 的映射。

**通信协议**：请求含 `type/id/参数`；响应含 `type/id/result|level/elapsedMs/error`。

**可靠性机制**（近期修复）：

- **错误传播**：worker 内 `try/catch` 捕获异常，通过 `error` 字段回传；客户端 `reject(new Error(error))`，不再把崩溃误读成"无解"（solver-client.ts:25、generator-client.ts:29）。
- **超时**：两个客户端各设 15 秒兜底超时（生成器实测最坏 <0.6s，求解器有自身 `timeBudgetMs`）。超时后 `pending.delete(id)` 并 reject。
- **资源清理**：`onmessage`/`onerror`/超时/`dispose` 四条路径都清除 timer；`dispose` 会 reject 所有在途 Promise，避免悬空。
- **降级**：环境无 `Worker` 时回退到同步调用（会阻塞主线程，仅兜底）。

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
2. **求解器占用网格固定 64 格**（solver.ts:27）：网格体积 >64 时越界写被静默丢弃，碰撞检测失效。现有关卡最大 48 格。
3. **A\* 启发不可采纳**：`exact=false` 的解只保证可行，不能当 par 展示。
4. **重力 hard 的抬升代码不可达**：`liftY` 要求 `GY >= 4`，但 hard 网格 GY 恒为 3，双层支撑分支永不触发。
5. **生成器回退候选不校验 minPar**：部分种子可能产生 par=1/2 的 "hard" 关（par 仍精确）。
6. **经典模式目标块离出口较近**：棋盘小（3×3×3～4×3×4），目标块物理上最多移动 4–5 格；实测 60 局中 38 局目标块仅离出口 1 格、22 局 2 格，难度主要来自挪挡路块（平均每局 3.6–6.5 步）而非目标块长途移动。重力模式目标块平均移动 2.5–4.3 步，观感不同。
7. **`canMoveOffset` 与 `canMove` 重复**：需保持同步，建议未来统一为同一实现。
8. **教学关判定**：`evaluateStaticTutorial` 逐条比对实际执行动作前缀，撤销会同步回退 trace。

---

## 8. 原理—测试映射总表

| 原理                                                     | 检查文件                          |
| -------------------------------------------------------- | --------------------------------- |
| AABB 重叠 / 越界 / 自身放行                              | `tests/physics.test.ts`           |
| 滑动分解（多格 ⇔ 逐格合法）                              | `tests/physics.test.ts`           |
| 重力方向约束 / 沉降 / 支撑 / 顺序                        | `tests/physics.test.ts`           |
| 占用网格索引一致性                                       | `tests/physics.test.ts`           |
| 内置关卡合法性 / 教学路径回放                            | `tests/levels.test.ts`            |
| 全部内置关 par 与求解器一致                              | `tests/solver.test.ts`            |
| 无解不得编造解 / 起点在出口返回空解                      | `tests/solver.invariants.test.ts` |
| 解的多格滑动可分解且仍达出口                             | `tests/solver.invariants.test.ts` |
| 求解确定性                                               | `tests/solver.invariants.test.ts` |
| **BFS 最优性（独立朴素 BFS 交叉验证）**                  | `tests/solver.invariants.test.ts` |
| 重力沉降语义一致性（oracle 用 `settleGravity`）          | `tests/solver.invariants.test.ts` |
| 预算门控：`bfsOnly` 触顶返回 null / A\* 兜底 exact=false | `tests/solver.invariants.test.ts` |
| 生成器：无重叠 / 界内 / par 精确且可回放                 | `tests/generator.test.ts`         |
| 种子确定性与脏种子规范化                                 | `tests/generator.test.ts`         |
| 大规模种子压力（默认跳过，`STRESS=1` 启用）              | `tests/generator.stress.test.ts`  |
| 真实浏览器端到端（生成 + 提示）                          | `tools/e2e-smoke.mjs`             |

**关于独立 oracle**：`tests/solver.invariants.test.ts` 内实现了一个与位压缩求解器完全无关的朴素 BFS（普通对象状态 + 字符串键），对内置小关卡和随机 easy 关卡断言 `solver.par == oracle 最短步数 == 声明 par`。这是"`exact=true` 即真实最优"的独立证明，而不是求解器自证。
