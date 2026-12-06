import { describe, expect, it } from "vitest";
import {
  computeStars,
  fallbackPar,
  formatTime,
  starThresholds,
  STAR_ONE,
  STAR_THREE,
  STAR_TWO
} from "../src/ui/scoring";

describe("computeStars", () => {
  it("par 内三星、1.35×par 内两星、超出后一星", () => {
    // par=20 → twoStarCap = ceil(27)+1 = 28
    expect(starThresholds(20).twoStarCap).toBe(28);
    expect(computeStars(20, 20)).toBe(STAR_THREE);
    expect(computeStars(1, 20)).toBe(STAR_THREE);
    expect(computeStars(21, 20)).toBe(STAR_TWO);
    expect(computeStars(28, 20)).toBe(STAR_TWO);
    expect(computeStars(29, 20)).toBe(STAR_ONE);
  });

  it("par 缺失时用盘面体积兜底，且不低于 5 步", () => {
    expect(fallbackPar(27)).toBe(7);
    expect(fallbackPar(8)).toBe(5);
    expect(fallbackPar(0)).toBe(5);
    // 4×4×3 = 48 → round(12) = 12
    expect(fallbackPar(48)).toBe(12);
    expect(computeStars(12, 0, 48)).toBe(STAR_THREE);
    expect(computeStars(13, 0, 48)).toBe(STAR_TWO);
  });

  it("星级随步数单调不增", () => {
    const order = [STAR_THREE, STAR_TWO, STAR_ONE];
    let last = 0;
    for (let moves = 1; moves <= 60; moves++) {
      const idx = order.indexOf(computeStars(moves, 18));
      expect(idx).toBeGreaterThanOrEqual(last);
      last = idx;
    }
  });
});

describe("formatTime", () => {
  it("补零到 mm:ss", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(9)).toBe("00:09");
    expect(formatTime(74)).toBe("01:14");
    expect(formatTime(600)).toBe("10:00");
  });

  it("负数与非法输入不产生 NaN 字符串", () => {
    expect(formatTime(-5)).toBe("00:00");
    expect(formatTime(Number.NaN)).toBe("00:00");
    expect(formatTime(59.9)).toBe("00:59");
  });
});
