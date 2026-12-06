import { describe, expect, it } from "vitest";
import { getLastSolveStatus, solve, solveDetailed } from "../src/core/solver";
import type { BlockDef, ExitDef, Vec3 } from "../src/core/types";

function block(id: string, pos: Vec3, size: Vec3, isCore = false): BlockDef {
  return { id, pos, size, isCore, color: 0x888888 };
}

describe("solveDetailed 结束原因", () => {
  it("已解出时返回 solved", () => {
    const grid: Vec3 = [3, 3, 3];
    const exit: ExitDef = { pos: [2, 0, 2], size: [1, 1, 1], dir: [1, 0, 0] };
    const blocks = [block("core", [1, 0, 2], [1, 1, 1], true)];
    const { result, status } = solveDetailed(grid, blocks, exit, { maxStates: 5000, noDeadline: true });
    expect(result?.moves.length).toBe(1);
    expect(status).toBe("solved");
  });

  it("可达状态穷尽时返回 exhausted（真无解）", () => {
    // 2×2×2 的核心永远不可能「站」在 1×1×1 的出口格上（会越界），
    // 状态空间很小，BFS 会把可达状态全部展开并证明无解。
    const grid: Vec3 = [3, 3, 3];
    const exit: ExitDef = { pos: [2, 0, 2], size: [1, 1, 1], dir: [1, 0, 0] };
    const blocks = [block("core", [0, 0, 0], [2, 2, 2], true)];
    const { result, status } = solveDetailed(grid, blocks, exit, {
      maxStates: 5000,
      noDeadline: true,
      bfsOnly: true
    });
    expect(result).toBeNull();
    expect(status).toBe("exhausted");
  });

  it("状态预算耗尽时返回 budget（没搜完）", () => {
    const grid: Vec3 = [5, 3, 3];
    const exit: ExitDef = { pos: [4, 0, 2], size: [1, 1, 1], dir: [1, 0, 0] };
    const blocks: BlockDef[] = [block("core", [0, 0, 0], [1, 1, 1], true)];
    for (let x = 0; x < 5; x++) {
      for (let z = 0; z < 3; z++) {
        if (x === 0 && z === 0) continue;
        blocks.push(block(`f${x}_${z}`, [x, 0, z], [1, 1, 1]));
      }
    }
    const { result, status } = solveDetailed(grid, blocks, exit, {
      maxStates: 2,
      noDeadline: true,
      bfsOnly: true
    });
    expect(result).toBeNull();
    expect(status).toBe("budget");
  });

  it("solve() 的行为不变，状态可从 getLastSolveStatus 读到", () => {
    const grid: Vec3 = [3, 3, 3];
    const exit: ExitDef = { pos: [2, 0, 2], size: [1, 1, 1], dir: [1, 0, 0] };
    const blocks = [block("core", [2, 0, 2], [1, 1, 1], true)];
    const res = solve(grid, blocks, exit, { maxStates: 100, noDeadline: true });
    expect(res?.moves.length).toBe(0);
    expect(getLastSolveStatus()).toBe("solved");
  });

  it("缓存命中时状态与缓存结果一致（不会沿用上一次调用的 budget）", () => {
    const grid: Vec3 = [3, 3, 3];
    const exit: ExitDef = { pos: [2, 0, 2], size: [1, 1, 1], dir: [1, 0, 0] };
    const solvable = [block("core", [1, 0, 2], [1, 1, 1], true)];
    const opts = { maxStates: 5000, noDeadline: true, levelId: "cache-status" };

    // 先把全局缓存状态写成 budget。
    const stuck = [block("core", [0, 0, 0], [2, 2, 2], true)];
    const first = solveDetailed(grid, stuck, exit, {
      maxStates: 2,
      noDeadline: true,
      levelId: "cache-other",
      bfsOnly: true
    });
    expect(first.result).toBeNull();
    expect(first.status).toBe("budget");

    // 首次求解：缓存未命中，写入解；随后再求解同一局面会命中缓存。
    expect(solveDetailed(grid, solvable, exit, opts).status).toBe("solved");
    // 命中缓存必须返回 solved，而不是上一次遗留的 budget。
    expect(solveDetailed(grid, solvable, exit, opts).status).toBe("solved");
  });
});

describe("占位网格容量", () => {
  it("盘面超过 64 格也能正确判定移动（不再静默越界）", () => {
    // 6×4×3 = 72 格 > 旧的写死 64：核心在角落，一路直推到出口
    const grid: Vec3 = [6, 4, 3];
    const exit: ExitDef = { pos: [5, 0, 1], size: [1, 1, 1], dir: [1, 0, 0] };
    const blocks = [block("core", [0, 0, 1], [1, 1, 1], true)];
    const res = solve(grid, blocks, exit, { maxStates: 20000, noDeadline: true, bfsOnly: true });
    expect(res).not.toBeNull();
    // 经典模式一次滑动可以连走多格，所以是「1 步 × 5 格」而不是 5 步
    expect(res?.moves.length).toBe(1);
    expect(res?.moves[0].dir).toEqual([1, 0, 0]);
    expect(res?.moves[0].steps).toBe(5);
  });
});
