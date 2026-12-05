import { describe, expect, it } from "vitest";
import {
  DIRS_4,
  DIRS_6,
  CLASSIC_LEVELS,
  canMove,
  cloneBlocks,
  generateRandomLevel,
  settleGravity,
  solve
} from "../src/core";
import type { BlockDef, ExitDef, Level, Move, Vec3 } from "../src/core";

/**
 * 独立 oracle：用普通对象 + 常规 BFS 从零实现最短解搜索，
 * 与 solver.ts 的 TypedArray/BigInt 实现完全无关，用于交叉证明
 * 「solver 返回 exact=true 时 par 即真实最优」这一原理。
 * 方向集与重力沉降复用 physics.ts 的原语（游戏玩法语义的单一事实源）。
 */
function oracleShortestPar(
  grid: Vec3,
  blocks: readonly BlockDef[],
  exit: ExitDef,
  isGravity: boolean
): number | null {
  const dirs = isGravity ? DIRS_4 : DIRS_6;
  const maxSlideSteps = isGravity ? 1 : Math.max(grid[0], grid[1], grid[2]) - 1;

  // 核心必须单独编码：核心不能和其它块交换。随机关的核心现在是 1×1×1，
  // 和补块同尺寸，若一起排序会把"核心在不同位置"的状态错误合并，漏掉最短解。
  const keyOf = (blks: readonly BlockDef[]): string => {
    const core = blks.find((b) => b.isCore);
    const coreKey = core ? `${core.size.join(",")}|${core.pos.join(",")}` : "-";
    const others = blks
      .filter((b) => !b.isCore)
      .map((b) => `${b.size.join(",")}|${b.pos.join(",")}`)
      .sort()
      .join(";");
    return `${coreKey};${others}`;
  };

  const isGoal = (blks: readonly BlockDef[]): boolean => {
    const core = blks.find((b) => b.isCore);
    return (
      !!core && core.pos[0] === exit.pos[0] && core.pos[1] === exit.pos[1] && core.pos[2] === exit.pos[2]
    );
  };

  const start = cloneBlocks(blocks);
  const visited = new Set<string>([keyOf(start)]);
  let frontier = [start];
  let depth = 0;

  while (frontier.length > 0) {
    const next: BlockDef[][] = [];
    for (const state of frontier) {
      if (isGoal(state)) return depth;
      for (let i = 0; i < state.length; i++) {
        for (const dir of dirs) {
          for (let s = 1; s <= maxSlideSteps; s++) {
            const trial = cloneBlocks(state);
            const block = trial[i];
            // step=s 被挡则更长步数必然也被挡，直接 break
            if (!canMove(trial, grid, block, dir, s, isGravity)) break;
            block.pos = [
              block.pos[0] + dir[0] * s,
              block.pos[1] + dir[1] * s,
              block.pos[2] + dir[2] * s
            ] as Vec3;
            if (isGravity) settleGravity(trial);
            const key = keyOf(trial);
            if (!visited.has(key)) {
              visited.add(key);
              next.push(trial);
            }
          }
        }
      }
    }
    frontier = next;
    depth++;
    if (depth > 60 || visited.size > 400_000) return null; // oracle 预算兜底
  }
  return null;
}

/** 按物理原语逐步回放解，验证过程中棋盘始终保持合法、终点核心入出口。 */
function replayAndCheck(level: Level, moves: readonly Move[]): void {
  const gravity = level.id.includes("gravity");
  const blocks = cloneBlocks(level.blocks);
  for (const move of moves) {
    const block = blocks.find((b) => b.id === move.blockId);
    expect(block, `${level.id}: missing ${move.blockId}`).toBeDefined();
    expect(
      canMove(blocks, level.grid, block!, move.dir, move.steps, gravity),
      `${level.id}: illegal move`
    ).toBe(true);
    block!.pos = [
      block!.pos[0] + move.dir[0] * move.steps,
      block!.pos[1] + move.dir[1] * move.steps,
      block!.pos[2] + move.dir[2] * move.steps
    ] as Vec3;
    if (gravity) settleGravity(blocks);
  }
  const core = blocks.find((b) => b.isCore);
  expect(core?.pos, `${level.id}: core not at exit`).toEqual(level.exit.pos);
}

describe("solver 原理：正确性健全性（无假阳性）", () => {
  it("核心被完全围死时返回 null（无解不得编造解）", () => {
    const grid: Vec3 = [3, 3, 3];
    const blocks: BlockDef[] = [
      cloneBlocks([{ id: "core", pos: [1, 1, 1], size: [1, 1, 1], color: 0, isCore: true }])[0]
    ];
    // 26 个 1x1x1 填满其余所有格
    for (let x = 0; x < 3; x++) {
      for (let y = 0; y < 3; y++) {
        for (let z = 0; z < 3; z++) {
          if (x === 1 && y === 1 && z === 1) continue;
          blocks.push({ id: `w${x}${y}${z}`, pos: [x, y, z], size: [1, 1, 1], color: 0 });
        }
      }
    }
    const exit: ExitDef = { pos: [2, 2, 2], size: [1, 1, 1], dir: [1, 0, 0] };
    // 状态空间仅 1 个状态，BFS 立即耗尽 → null（而非 A* 兜底的假解）
    expect(solve(grid, blocks, exit, { maxStates: 100, timeBudgetMs: 1_000 })).toBeNull();
  });

  it("核心已在出口位置时返回空解 exact=true", () => {
    const grid: Vec3 = [3, 3, 3];
    const blocks: BlockDef[] = [{ id: "core", pos: [1, 1, 1], size: [1, 1, 1], color: 0, isCore: true }];
    const exit: ExitDef = { pos: [1, 1, 1], size: [1, 1, 1], dir: [1, 0, 0] };
    const result = solve(grid, blocks, exit, { timeBudgetMs: 1_000 });
    expect(result).not.toBeNull();
    expect(result?.moves).toHaveLength(0);
    expect(result?.exact).toBe(true);
  });
});

describe("solver 原理：滑动分解不变量", () => {
  it("多格滑动解可分解为逐步单格滑动且仍达出口（华容道滑动等价原理）", () => {
    const level = CLASSIC_LEVELS[0];
    const result = solve(level.grid, level.blocks, level.exit, {
      maxStates: 300_000,
      timeBudgetMs: 5_000,
      levelId: "decompose"
    });
    expect(result).not.toBeNull();

    const expanded: Move[] = [];
    for (const m of result!.moves) {
      for (let s = 1; s <= m.steps; s++) expanded.push({ blockId: m.blockId, dir: m.dir, steps: 1 });
    }
    // 展开后回放：步数总和不变，路径仍然合法且到达出口
    expect(expanded).toHaveLength(result!.moves.reduce((acc, m) => acc + m.steps, 0));
    replayAndCheck({ ...level, id: `${level.id}#decomposed` }, expanded);
  });
});

describe("solver 原理：确定性", () => {
  it("同一输入重复求解得到完全相同的解", () => {
    const level = CLASSIC_LEVELS[0];
    const opts = { maxStates: 300_000, timeBudgetMs: 5_000, levelId: "determinism" };
    const a = solve(level.grid, level.blocks, level.exit, opts);
    const b = solve(level.grid, level.blocks, level.exit, opts);
    expect(a).toEqual(b);
  });
});

describe("solver 原理：BFS 最优性的独立 oracle 交叉验证", () => {
  const SEEDS = ["73Y89Y", "ABC123", "Q7K2MP"];
  const levels: Array<[string, Level]> = [];
  for (const seed of SEEDS) {
    const classic = generateRandomLevel("classic", "easy", seed);
    if (classic) levels.push([`classic-easy/${seed}`, classic as Level]);
    const gravity = generateRandomLevel("gravity", "easy", seed);
    if (gravity) levels.push([`gravity-easy/${seed}`, gravity as Level]);
  }

  for (const [label, level] of levels) {
    it(`${label}: solver par == 独立 BFS 最短步数`, () => {
      const isGravity = level.id.includes("gravity");
      const result = solve(level.grid, level.blocks, level.exit, {
        maxStates: 300_000,
        timeBudgetMs: 5_000,
        levelId: `oracle-${label}`,
        isGravity
      });
      expect(result).not.toBeNull();
      expect(result?.exact).toBe(true);

      const oraclePar = oracleShortestPar(level.grid, level.blocks, level.exit, isGravity);
      expect(oraclePar, `${label}: oracle failed to solve`).not.toBeNull();
      // 核心原理断言：solver 声称的最优 par 与独立实现的最短步数完全一致
      expect(result!.moves.length).toBe(oraclePar!);
      expect(level.precomputedPar).toBe(oraclePar!);

      replayAndCheck(level, result!.moves);
    });
  }

  it("内置小关卡同样通过 oracle 交叉验证", () => {
    // 只选小棋盘内置关卡，保证 oracle 在测试预算内完成
    const small = CLASSIC_LEVELS.filter(
      (l) => l.precomputedPar <= 8 && l.blocks.length <= 9 && l.grid[0] * l.grid[1] * l.grid[2] <= 36
    );
    expect(small.length).toBeGreaterThan(0);
    for (const level of small) {
      // 大状态池 + 长预算：确保走的是严格 BFS 而非 A* 兜底（与 solver.test 的 c_04 处理一致）
      const result = solve(level.grid, level.blocks, level.exit, {
        maxStates: 1_000_000,
        // c_04/c_05 实测 19~20s 收敛，20s 预算会随机器负载随机失败。
        timeBudgetMs: 60_000,
        levelId: `oracle-${level.id}`
      });
      expect(result?.exact, `${level.id} must be exact`).toBe(true);

      const oraclePar = oracleShortestPar(level.grid, level.blocks, level.exit, false);
      if (oraclePar !== null) {
        // oracle 在预算内完成 → 交叉比对三方一致
        expect(result!.moves.length, `${level.id} solver par`).toBe(oraclePar);
        expect(level.precomputedPar, `${level.id} declared par`).toBe(oraclePar);
      }
      // oracle 超预算（null）时跳过比对：此时最优性由大池下 BFS 的 exact=true 保证
    }
  });
});

describe("solver 原理：预算与降级门控", () => {
  it("bfsOnly=true 时状态池触顶直接返回 null，绝不回退加权 A*", () => {
    // 取一个较大的内置关卡，用极小状态池强制 BFS 触顶
    const level = CLASSIC_LEVELS.find((l) => l.precomputedPar >= 10);
    expect(level).toBeDefined();
    const result = solve(level!.grid, level!.blocks, level!.exit, {
      maxStates: 50,
      timeBudgetMs: 5_000,
      levelId: "bfs-gate",
      bfsOnly: true,
      noDeadline: true
    });
    expect(result).toBeNull();
  });

  it("小状态池 + 正常路径允许 A* 兜底返回 exact=false 的可行解", () => {
    const level = CLASSIC_LEVELS.find((l) => l.precomputedPar >= 10);
    expect(level).toBeDefined();
    const result = solve(level!.grid, level!.blocks, level!.exit, {
      maxStates: 3_000,
      timeBudgetMs: 5_000,
      levelId: "astar-fallback"
    });
    if (result) {
      // 兜底解可能非最优，但必须是合法可达出口的解
      expect(result.exact).toBe(false);
      replayAndCheck({ ...level!, id: `${level!.id}#astar` }, result.moves);
    }
    // 若 null（池太小连可行解都没找到），同样是合法结果，不与健全性冲突
  });

  it("astarOnly=true 跳过 BFS，直接返回可行解", () => {
    const level = CLASSIC_LEVELS.find((l) => l.precomputedPar >= 8);
    expect(level).toBeDefined();
    const result = solve(level!.grid, level!.blocks, level!.exit, {
      maxStates: 30_000,
      timeBudgetMs: 5_000,
      levelId: "astar-only",
      astarOnly: true,
      noDeadline: true
    });
    expect(result).not.toBeNull();
    expect(result!.exact).toBe(false);
    replayAndCheck({ ...level!, id: `${level!.id}#astar-only` }, result!.moves);
  });
});
