import { describe, expect, it } from "vitest";
import { generateClassicLevel, generateGravityLevel } from "../src/core/generator";
import type { Difficulty, Level } from "../src/core/types";

/**
 * 难度阶梯回归：这些不是精确快照，而是「档位必须落在自己的区间里」。
 * 之前 hard 的核心权重被改成偏大核心，实测掉到 11–13 步、比 medium 还软；
 * 重力 hard 只解 5 个快照、20k 预算，兜底会交回 6–8 步。
 * 用固定种子锁住这两类回归。
 */
const SEEDS = ["BAND0", "BAND1", "BAND2", "BAND3", "BAND4", "BAND5", "BAND6", "BAND7"];

function collect(mode: "classic" | "gravity", diff: Difficulty): Level[] {
  const gen = mode === "classic" ? generateClassicLevel : generateGravityLevel;
  const levels: Level[] = [];
  for (const seed of SEEDS) {
    const lvl = gen(diff, seed);
    expect(lvl, `${mode}/${diff}/${seed} generated`).not.toBeNull();
    if (lvl) levels.push(lvl);
  }
  return levels;
}

function pars(levels: Level[]): number[] {
  return levels.map((l) => Number(l.precomputedPar) || 0);
}

function avg(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0) / Math.max(1, nums.length);
}

function emptyRatio(level: Level): number {
  const vol = level.grid[0] * level.grid[1] * level.grid[2];
  const used = level.blocks.reduce((a, b) => a + b.size[0] * b.size[1] * b.size[2], 0);
  return 1 - used / vol;
}

describe("难度阶梯", () => {
  it("classic：easy 5–9、medium 8–12、hard ≥13，均值单调递增", () => {
    const easy = pars(collect("classic", "easy"));
    const medium = pars(collect("classic", "medium"));
    const hard = pars(collect("classic", "hard"));

    for (const p of easy) expect(p).toBeGreaterThanOrEqual(5);
    for (const p of easy) expect(p).toBeLessThanOrEqual(9);
    for (const p of medium) expect(p).toBeGreaterThanOrEqual(8);
    for (const p of medium) expect(p).toBeLessThanOrEqual(12);
    for (const p of hard) expect(p).toBeGreaterThanOrEqual(13);

    expect(avg(easy)).toBeLessThan(avg(medium));
    expect(avg(medium)).toBeLessThan(avg(hard));
  }, 300_000);

  it("gravity：easy 4–8、medium 9–12、hard ≥10，均值递增且盘面不空", () => {
    const easy = collect("gravity", "easy");
    const medium = collect("gravity", "medium");
    const hard = collect("gravity", "hard");

    for (const p of pars(easy)) {
      expect(p).toBeGreaterThanOrEqual(4);
      expect(p).toBeLessThanOrEqual(8);
    }
    for (const p of pars(medium)) {
      expect(p).toBeGreaterThanOrEqual(9);
      expect(p).toBeLessThanOrEqual(12);
    }
    for (const p of pars(hard)) expect(p).toBeGreaterThanOrEqual(10);

    expect(avg(pars(easy))).toBeLessThan(avg(pars(medium)));
    expect(avg(pars(medium))).toBeLessThan(avg(pars(hard)));

    // 空位超过 60% 时重力连锁几乎不发生（旧版实测 61%–71%）。
    for (const lvl of [...easy, ...medium, ...hard]) {
      expect(emptyRatio(lvl), `${lvl.id} empty`).toBeLessThan(0.6);
    }
  }, 300_000);
});
