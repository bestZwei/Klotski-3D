/**
 * 计分与格式化：从 legacy/game.js 里抽出来，让 UI 层第一次有可单测的纯逻辑。
 * 之前星级判定写在通关回调里（依赖 DOM 与全局状态），没有任何测试覆盖。
 */

export const STAR_THREE = "★★★";
export const STAR_TWO = "★★";
export const STAR_ONE = "★";

export interface StarThresholds {
  /** 三星基准步数：关卡 par；par 缺失时按盘面体积给一个保守值。 */
  refPar: number;
  /** 两星上限：超过它只剩一星。 */
  twoStarCap: number;
}

/**
 * par 缺失时的兜底基准。
 * 原来写死在通关回调里：max(5, round(盘面体积 * 0.25))。
 */
export function fallbackPar(gridVolume: number): number {
  return Math.max(5, Math.round((Number(gridVolume) || 0) * 0.25));
}

export function starThresholds(par: number, gridVolume = 0): StarThresholds {
  const refPar = Number(par) > 0 ? Number(par) : fallbackPar(gridVolume);
  return { refPar, twoStarCap: Math.ceil(refPar * 1.35) + 1 };
}

/** 步数 → 星级：par 内三星，1.35×par 内两星，其余一星。 */
export function computeStars(moveCount: number, par: number, gridVolume = 0): string {
  const { refPar, twoStarCap } = starThresholds(par, gridVolume);
  if (moveCount > twoStarCap) return STAR_ONE;
  if (moveCount > refPar) return STAR_TWO;
  return STAR_THREE;
}

/** 秒 → mm:ss（超过 1 小时继续按分钟累加，不会回绕）。 */
export function formatTime(sec: number): string {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
