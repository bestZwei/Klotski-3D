import { describe, expect, it } from "vitest";
import {
  CLASSIC_LEVELS,
  GRAVITY_LEVELS,
  MAX_SOLVER_BLOCKS,
  canMove,
  settleGravity,
  solve
} from "../src/core";
import type { BlockDef, Level, Move, Vec3 } from "../src/core";

function replay(level: Level, moves: readonly Move[]): BlockDef[] {
  const blocks = level.blocks.map((b) => ({ ...b, pos: [...b.pos] as Vec3, size: [...b.size] as Vec3 }));
  const gravity = level.id.startsWith("g_");
  for (const move of moves) {
    const block = blocks.find((b) => b.id === move.blockId);
    if (!block) throw new Error(`missing ${move.blockId}`);
    if (!canMove(blocks, level.grid, block, move.dir, move.steps, gravity)) {
      throw new Error(`illegal ${move.blockId} ${move.dir} x${move.steps}`);
    }
    block.pos = [
      block.pos[0] + move.dir[0] * move.steps,
      block.pos[1] + move.dir[1] * move.steps,
      block.pos[2] + move.dir[2] * move.steps
    ] as Vec3;
    if (gravity) settleGravity(blocks);
  }
  return blocks;
}

describe("solver", () => {
  const cases: Array<[string, Level[]]> = [
    ["classic", CLASSIC_LEVELS],
    ["gravity", GRAVITY_LEVELS]
  ];

  for (const [mode, levels] of cases) {
    for (const level of levels) {
      it(`${mode}/${level.id}: exact par ${level.precomputedPar}`, () => {
        // c_04 / c_05 的状态空间超过 40 万，只有放大状态池才能证明最优
        const needsBigPool = level.id === "c_04" || level.id === "c_05";
        const result = solve(level.grid, level.blocks, level.exit, {
          maxStates: needsBigPool ? 1_000_000 : 300_000,
          // c_04/c_05 实测要 19~20s 才收敛，卡在 20s 上会随机器负载随机翻车；
          // 这里的时间预算只是防挂死，不是被测断言，给足余量。
          timeBudgetMs: needsBigPool ? 60_000 : 5_000,
          levelId: level.id,
          isGravity: mode === "gravity"
        });
        expect(result, `${level.id} unsolved`).not.toBeNull();
        expect(result?.exact, `${level.id} not exact`).toBe(true);
        expect(result?.moves.length, `${level.id} par mismatch`).toBe(level.precomputedPar);

        const finalBlocks = replay(level, result?.moves ?? []);
        expect(finalBlocks.find((b) => b.isCore)?.pos).toEqual(level.exit.pos);
      });
    }
  }

  it("rejects boards beyond the solver block cap", () => {
    const level = CLASSIC_LEVELS[0];
    const blocks: BlockDef[] = [];
    for (let i = 0; i < MAX_SOLVER_BLOCKS + 1; i++) {
      blocks.push({ id: `b${i}`, size: [1, 1, 1], pos: [0, 0, 0], color: 0 });
    }
    expect(solve(level.grid, blocks, level.exit, { timeBudgetMs: 50 })).toBeNull();
  });
});
