import { describe, expect, it } from "vitest";
import { findOverlap, generateRandomLevel, solve } from "../src/core";
import type { Difficulty, GameMode } from "../src/core";

declare const process: { env: Record<string, string | undefined> };

const STRESS = process.env.STRESS === "1";
const TOTAL = Number(process.env.STRESS_COUNT ?? 1000);
const DIFFS: Difficulty[] = ["easy", "medium", "hard"];
const MODES: GameMode[] = ["classic", "gravity"];

function seedFor(i: number): string {
  return `S${i.toString(36).toUpperCase()}`.padStart(6, "A").slice(0, 6);
}

describe.skipIf(!STRESS)("generator stress", () => {
  it(`${TOTAL} seeds generate valid, solvable levels`, () => {
    let failures = 0;
    for (let i = 0; i < TOTAL; i++) {
      const mode = MODES[i % MODES.length];
      const difficulty = DIFFS[i % DIFFS.length];
      const seed = seedFor(i);
      const level = generateRandomLevel(mode, difficulty, seed);
      if (!level) {
        failures++;
        console.error(`[stress] null level: ${mode}/${difficulty}/${seed}`);
        continue;
      }
      const overlap = findOverlap(level.blocks);
      if (overlap) {
        failures++;
        console.error(`[stress] overlap: ${mode}/${difficulty}/${seed} ${overlap}`);
        continue;
      }
      if (!level.parIsExact && mode === "gravity") {
        failures++;
        console.error(`[stress] inexact gravity par: ${mode}/${difficulty}/${seed}`);
        continue;
      }
      const result = solve(level.grid, level.blocks, level.exit, {
        maxStates: 300_000,
        timeBudgetMs: 5_000,
        levelId: `stress-${i}`,
        isGravity: mode === "gravity"
      });
      if (!result || result.moves.length === 0) {
        failures++;
        console.error(`[stress] unsolved: ${mode}/${difficulty}/${seed}`);
        continue;
      }
      if (level.parIsExact && (!result.exact || result.moves.length !== level.precomputedPar)) {
        failures++;
        console.error(
          `[stress] bad par: ${mode}/${difficulty}/${seed} ` +
            `expected ${level.precomputedPar}, got ${result.moves.length} exact=${result.exact}`
        );
      }
    }
    expect(failures).toBe(0);
  }, 900_000);
});
