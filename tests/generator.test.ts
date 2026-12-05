import { describe, expect, it } from "vitest";
import { canMove, findOverlap, generateRandomLevel, normalizeSeed, settleGravity, solve } from "../src/core";
import type { BlockDef, Difficulty, GameMode, Level, Move, Vec3 } from "../src/core";

const MODES: GameMode[] = ["classic", "gravity"];
const DIFFS: Difficulty[] = ["easy", "medium", "hard"];
const SEEDS = ["73Y89Y", "ABC123", "Q7K2MP"];

function replay(level: Level, moves: readonly Move[]): BlockDef[] {
  const blocks = level.blocks.map((b) => ({ ...b, pos: [...b.pos] as Vec3, size: [...b.size] as Vec3 }));
  const gravity = level.id.startsWith("rand_gravity_");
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

function expectValid(level: Level, label: string): void {
  expect(level, `${label} generated`).not.toBeNull();
  expect(findOverlap(level.blocks), `${label} overlap`).toBeNull();
  const core = level.blocks.find((b) => b.isCore);
  expect(core, `${label} core`).toBeDefined();
  expect(core?.size, `${label} core size`).toEqual(level.exit.size);
  expect(typeof level.parIsExact, `${label} par exact flag`).toBe("boolean");

  for (const b of level.blocks) {
    for (let axis = 0; axis < 3; axis++) {
      expect(b.pos[axis], `${label}/${b.id} min`).toBeGreaterThanOrEqual(0);
      expect(b.pos[axis] + b.size[axis], `${label}/${b.id} max`).toBeLessThanOrEqual(level.grid[axis]);
    }
  }

  const result = solve(level.grid, level.blocks, level.exit, {
    maxStates: 300_000,
    timeBudgetMs: 5_000,
    levelId: `verify-${label}`,
    isGravity: level.id.startsWith("rand_gravity_")
  });
  expect(result, `${label} unsolved`).not.toBeNull();
  expect(result!.moves.length, `${label} empty solution`).toBeGreaterThan(0);
  if (level.parIsExact) {
    expect(result!.exact, `${label} expected exact`).toBe(true);
    expect(result!.moves.length, `${label} par mismatch`).toBe(level.precomputedPar);
  }
  expect(replay(level, result!.moves).find((b) => b.isCore)?.pos).toEqual(level.exit.pos);
}

describe("random generator", () => {
  for (const mode of MODES) {
    for (const diff of DIFFS) {
      for (const seed of SEEDS) {
        it(`${mode}/${diff}/${seed} is valid and solvable`, () => {
          expectValid(generateRandomLevel(mode, diff, seed) as Level, `${mode}/${diff}/${seed}`);
        });
      }
    }
  }

  it("is deterministic for the same seed", () => {
    const a = generateRandomLevel("classic", "medium", "73Y89Y");
    const b = generateRandomLevel("classic", "medium", "73Y89Y");
    expect(a?.blocks).toEqual(b?.blocks);
    expect(a?.precomputedPar).toBe(b?.precomputedPar);
  });

  it("normalizes dirty seeds", () => {
    expect(normalizeSeed(" 73y89y ")).toBe("73Y89Y");
    expect(normalizeSeed("ab-c1 23")).toBe("ABC123");
    expect(normalizeSeed("")).toHaveLength(6);
  });
});
