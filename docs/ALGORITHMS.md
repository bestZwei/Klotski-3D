# 算法原理与验证

本文描述 Klotski-3D 核心引擎的算法原理，以及每条原理在测试套件中对应的**可执行检查**。原则：每一条原理都必须有独立于实现的验证手段，而不是"实现自己证明自己"。

## 1. 棋盘状态表示

- 棋盘为 `grid: Vec3` 尺寸的 3D 网格，方块 `BlockDef { id, size, pos, isCore }` 以轴对齐盒表示。
- 占用判定与移动校验全部由 `physics.ts` 提供：`canMove`（边界 + 碰撞 + 重力约束）、`settleGravity`（自底向上沉降）、`buildOccupancy`。

**检查** → `tests/physics.test.ts`

- 越界/碰撞/自身格子放行的边界真值表
- 滑动原理：多格滑动合法 ⇔ 每个中间格均合法（被挡后更长步数必非法）
- 重力模式：禁 y 轴移动、禁多格滑动
- 沉降：落底 y=0、停在支撑面、叠放柱相对顺序保持

## 2. 求解器（`solver.ts`）

### 2.1 状态池与规范化键

- 状态池用 TypedArray 按需扩容（上限 `MAX_POOL_STATES = 1.2M`），坐标以 4bit/轴 打包进 BigInt 键。
- **同形块等价合并**：尺寸相同的非核心方块可互换，其坐标排序后编码 —— 大幅压缩搜索空间。

### 2.2 两阶段搜索

1. **阶段 1：严格 BFS**。首次命中即全局最优，`exact = true`。
2. **阶段 2：加权 A\*** 兜底。仅在 BFS 预算（状态数 / 墙钟）耗尽时启用，权重 `ASTAR_WEIGHT = 1.65` > 1 加速收敛，返回 `exact = false` 的可行解。
3. 门控开关：`bfsOnly = true` 时触顶直接返回 `null`（生成器校准 par 用），绝不以非最优解冒充精确解。

### 2.3 重力语义一致性

重力模式下求解器内部的内联沉降（占用网格 + 按 y 排序）与 `physics.settleGravity` 必须语义一致。

**检查** → `tests/solver.invariants.test.ts`

- **健全性**：核心被围死 → `null`（无解不得编造解）；核心已在出口 → 空解 `exact=true`
- **滑动分解不变量**：解的多格滑动拆成单格序列后仍合法且到达出口
- **确定性**：同输入 → 同解
- **独立 oracle 交叉验证**：测试内含一个与 solver 实现完全无关的朴素 BFS（普通对象 + 常规键），对随机 easy 关卡与内置小关卡断言 `solver par == oracle 最短步数 == 声明 par` —— 这是"exact=true 即真实最优"的独立证明
- **重力一致性**：gravity 关卡的 oracle 使用 `physics.settleGravity` 沉降，交叉验证求解器内联沉降语义
- **预算门控**：`bfsOnly` 触顶 → `null`；正常路径小池触发 A\* 兜底 → `exact=false` 且解可回放

## 3. 关卡生成器（`generator.ts`）

- **种子 → 随机数**：FNV-1a 哈希 + mulberry32 PRNG，同种子全流程确定。
- **生成方式**：从可解布局随机游走构造，`noDeadline + bfsOnly` 的精确 BFS 校准 par，难度参数集中在 `CLASSIC_PARAMS / GRAVITY_PARAMS`。

**检查** → `tests/generator.test.ts`

- 18 组 mode × difficulty × seed：生成的关卡无重叠、核心尺寸匹配出口、界内、`parIsExact` 且回放达出口
- 同种子确定性；脏种子规范化

## 4. 原理与测试的映射总表

| 原理                       | 检查文件                                                  |
| -------------------------- | --------------------------------------------------------- |
| 移动/碰撞/重力规则         | `tests/physics.test.ts`                                   |
| 解的合法性（逐步回放）     | `tests/solver.test.ts`, `tests/solver.invariants.test.ts` |
| BFS 最优性（独立交叉证明） | `tests/solver.invariants.test.ts`                         |
| A\* 兜底可行性 + 门控      | `tests/solver.invariants.test.ts`                         |
| 生成器正确性/确定性        | `tests/generator.test.ts`                                 |
| 大规模种子压力             | `tests/generator.stress.test.ts`（`STRESS=1` 启用）       |
| 端到端（真实浏览器）       | `tools/e2e-smoke.mjs`                                     |
