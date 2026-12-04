import { describe, expect, it } from "vitest";
import {
  DIRS_4,
  DIRS_6,
  buildOccupancy,
  canMove,
  cloneBlocks,
  findOverlap,
  settleGravity,
  validDirections
} from "../src/core";
import type { BlockDef, Vec3 } from "../src/core";

const GRID: Vec3 = [4, 4, 4];

function block(id: string, pos: Vec3, size: Vec3 = [1, 1, 1], isCore = false): BlockDef {
  return { id, pos, size, color: 0, isCore };
}

describe("physics: canMove 边界与碰撞原理", () => {
  it("越界移动被拒绝（六个方向贴近边界均不可越）", () => {
    const b = block("core", [0, 0, 0], [2, 1, 1], true);
    expect(canMove([b], GRID, b, [-1, 0, 0])).toBe(false);
    expect(canMove([b], GRID, b, [0, -1, 0])).toBe(false);
    expect(canMove([b], GRID, b, [0, 0, -1])).toBe(false);

    const bMax = block("core", [2, 3, 3], [2, 1, 1], true);
    expect(canMove([bMax], GRID, bMax, [1, 0, 0])).toBe(false);
    expect(canMove([bMax], GRID, bMax, [0, 1, 0])).toBe(false);
    expect(canMove([bMax], GRID, bMax, [0, 0, 1])).toBe(false);
  });

  it("他块阻挡被拒绝，自身占据的格子不阻挡", () => {
    const a = block("a", [0, 0, 0], [1, 1, 1], true);
    const wall = block("w", [1, 0, 0]);
    expect(canMove([a, wall], GRID, a, [1, 0, 0])).toBe(false);

    // 自身 2x1x1：向 +x 移动一步，目标区域与自身旧区域重叠，必须放行
    const self = block("core", [0, 0, 0], [2, 1, 1], true);
    expect(canMove([self], GRID, self, [1, 0, 0])).toBe(true);
  });

  it("滑动原理：多格滑动合法 ⇔ 每一中间格均合法", () => {
    const a = block("a", [0, 0, 0], [1, 1, 1], true);
    // [1,0,0] 有墙，[2,0,0] 空：step=1 非法，step=2 也必须非法（滑动被墙挡住）
    const wallNear = block("w", [1, 0, 0]);
    expect(canMove([a, wallNear], GRID, a, [1, 0, 0], 1)).toBe(false);
    expect(canMove([a, wallNear], GRID, a, [1, 0, 0], 2)).toBe(false);

    // [1,0,0] 空、[2,0,0] 有墙：step=1 合法，step=2 非法
    const wallFar = block("w", [2, 0, 0]);
    expect(canMove([a, wallFar], GRID, a, [1, 0, 0], 1)).toBe(true);
    expect(canMove([a, wallFar], GRID, a, [1, 0, 0], 2)).toBe(false);
    expect(canMove([a, wallFar], GRID, a, [1, 0, 0], 3)).toBe(false);
  });

  it("重力模式约束：禁止 y 轴移动、禁止多格滑动", () => {
    const a = block("core", [1, 1, 1], [1, 1, 1], true);
    expect(canMove([a], GRID, a, [0, 1, 0], 1, true)).toBe(false);
    expect(canMove([a], GRID, a, [0, -1, 0], 1, true)).toBe(false);
    expect(canMove([a], GRID, a, [1, 0, 0], 1, true)).toBe(true);
    expect(canMove([a], GRID, a, [1, 0, 0], 2, true)).toBe(false);
  });
});

describe("physics: validDirections 方向集原理", () => {
  it("经典模式候选方向 ⊆ 6 向；重力模式候选方向 ⊆ 4 向（无 y 分量）", () => {
    const a = block("core", [1, 1, 1], [1, 1, 1], true);
    const classicDirs = validDirections([a], GRID, a, false);
    for (const d of classicDirs) expect(DIRS_6).toContainEqual(d);

    const gravityDirs = validDirections([a], GRID, a, true);
    for (const d of gravityDirs) {
      expect(DIRS_4).toContainEqual(d);
      expect(d[1]).toBe(0);
    }
    // 3x3x3 中心的孤立方块：经典模式 6 向全部可行，重力模式 4 向全部可行
    expect(classicDirs).toHaveLength(6);
    expect(gravityDirs).toHaveLength(4);
  });
});

describe("physics: settleGravity 重力沉降原理", () => {
  it("无支撑方块落到底面 y=0，并报告下落格数", () => {
    const a = block("a", [1, 3, 1], [1, 1, 1], true);
    const drops = settleGravity([a]);
    expect(a.pos[1]).toBe(0);
    expect(drops.get("a")).toBe(3);
  });

  it("有支撑方块停在支撑面之上", () => {
    const floor = block("f", [1, 0, 1]);
    const a = block("a", [1, 3, 1], [1, 1, 1], true);
    settleGravity([floor, a]);
    expect(floor.pos[1]).toBe(0);
    expect(a.pos[1]).toBe(1);
  });

  it("自底向上处理：叠放柱整体沉降后保持相对顺序", () => {
    // 底块 f(1x1x1)@y0、上块 a@y2：a 下落 1 格落在 f 上
    const f = block("f", [1, 0, 1]);
    const a = block("a", [1, 2, 1], [1, 1, 1], true);
    settleGravity([a, f]);
    expect(f.pos[1]).toBe(0);
    expect(a.pos[1]).toBe(1);
  });

  it("下平面尺寸不同的支撑：只要 x/z 投影相交即视为支撑", () => {
    // 2x1x2 平台在 y0，1x1x1 方块悬于其半空，应落在平台上
    const platform = block("p", [1, 0, 1], [2, 1, 2]);
    const a = block("a", [2, 3, 2], [1, 1, 1], true);
    settleGravity([platform, a]);
    expect(a.pos[1]).toBe(1);
  });
});

describe("physics: buildOccupancy 占用网格原理", () => {
  it("占用值与方块覆盖一一对应（下标 = x + GX*(y + GY*z)）", () => {
    const a = block("a", [1, 2, 0], [2, 1, 1], true);
    const occ = buildOccupancy(GRID, [a]);
    expect(occ[1 + 4 * (2 + 4 * 0)]).toBe(1);
    expect(occ[2 + 4 * (2 + 4 * 0)]).toBe(1);
    expect(occ[0 + 4 * (2 + 4 * 0)]).toBe(0);
    expect(occ.filter((v) => v === 1)).toHaveLength(2);
  });

  it("与 findOverlap 一致：重叠棋盘必然产生非空占用冲突描述", () => {
    const a = block("a", [0, 0, 0], [2, 1, 1], true);
    const b = block("b", [1, 0, 0]);
    expect(findOverlap([a, b])).not.toBeNull();
    expect(cloneBlocks([a, b])).toEqual([a, b]);
  });
});
