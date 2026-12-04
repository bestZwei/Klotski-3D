import { describe, expect, it } from "vitest";
import {
  C01_PATH,
  CLASSIC_LEVELS,
  G01_PATH,
  GRAVITY_LEVELS,
  canMove,
  findOverlap,
  settleGravity
} from "../src/core";
import type { BlockDef, Level, Move, Vec3 } from "../src/core";

function applyMove(level: Level, blocks: BlockDef[], move: Move): void {
  const block = blocks.find((b) => b.id === move.blockId);
  if (!block) throw new Error(`missing block ${move.blockId}`);
  const gravity = level.tutorialType === "g01" || level.id.startsWith("g_");
  if (!canMove(blocks, level.grid, block, move.dir, move.steps, gravity)) {
    throw new Error(`illegal move ${move.blockId} ${move.dir} x${move.steps}`);
  }
  block.pos = [
    block.pos[0] + move.dir[0] * move.steps,
    block.pos[1] + move.dir[1] * move.steps,
    block.pos[2] + move.dir[2] * move.steps
  ] as Vec3;
  if (gravity) settleGravity(blocks);
}

function replay(level: Level, moves: readonly Move[]): BlockDef[] {
  const blocks = level.blocks.map((b) => ({ ...b, pos: [...b.pos] as Vec3, size: [...b.size] as Vec3 }));
  for (const move of moves) applyMove(level, blocks, move);
  return blocks;
}

function expectAtExit(level: Level, blocks: BlockDef[]): void {
  const core = blocks.find((b) => b.isCore);
  expect(core).toBeDefined();
  expect(core?.pos).toEqual(level.exit.pos);
}

describe("built-in levels", () => {
  const all: Array<[string, Level[]]> = [
    ["classic", CLASSIC_LEVELS],
    ["gravity", GRAVITY_LEVELS]
  ];

  for (const [mode, levels] of all) {
    it(`${mode}: no overlapping or out-of-bounds blocks`, () => {
      for (const level of levels) {
        expect(findOverlap(level.blocks), `${level.id} overlap`).toBeNull();
        for (const b of level.blocks) {
          for (let axis = 0; axis < 3; axis++) {
            expect(b.pos[axis], `${level.id}/${b.id} min`).toBeGreaterThanOrEqual(0);
            expect(b.pos[axis] + b.size[axis], `${level.id}/${b.id} max`).toBeLessThanOrEqual(
              level.grid[axis]
            );
          }
        }
        const core = level.blocks.find((b) => b.isCore);
        expect(core, `${level.id} core`).toBeDefined();
        expect(core?.size, `${level.id} core size`).toEqual(level.exit.size);
      }
    });
  }

  it("classic tutorial path replays to the exit", () => {
    const level = CLASSIC_LEVELS[0];
    expect(C01_PATH.length).toBe(level.precomputedPar);
    expectAtExit(level, replay(level, C01_PATH));
  });

  it("gravity tutorial path replays to the exit", () => {
    const level = GRAVITY_LEVELS[0];
    expect(G01_PATH.length).toBe(level.precomputedPar);
    expectAtExit(level, replay(level, G01_PATH));
  });
});
