import type { BlockDef, Vec3 } from "./types";

export const DIRS_6: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1]
];

export const DIRS_4: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1]
];

export function cloneBlocks(blocks: readonly BlockDef[]): BlockDef[] {
  return blocks.map((b) => ({ ...b, pos: [...b.pos] as Vec3, size: [...b.size] as Vec3 }));
}

export function isOverlapping(a: BlockDef, b: BlockDef): boolean {
  return (
    a.pos[0] < b.pos[0] + b.size[0] &&
    b.pos[0] < a.pos[0] + a.size[0] &&
    a.pos[1] < b.pos[1] + b.size[1] &&
    b.pos[1] < a.pos[1] + a.size[1] &&
    a.pos[2] < b.pos[2] + b.size[2] &&
    b.pos[2] < a.pos[2] + a.size[2]
  );
}

/** 返回第一对重叠方块的描述；无重叠返回 null。 */
export function findOverlap(blocks: readonly BlockDef[]): string | null {
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      if (isOverlapping(blocks[i], blocks[j])) {
        return `${blocks[i].id}@${blocks[i].pos.join(",")} overlaps ${blocks[j].id}@${blocks[j].pos.join(",")}`;
      }
    }
  }
  return null;
}

export function canMove(
  blocks: readonly BlockDef[],
  grid: Vec3,
  block: BlockDef,
  dir: Vec3,
  steps = 1,
  gravity = false
): boolean {
  if (gravity && (dir[1] !== 0 || steps !== 1)) return false;
  const [GX, GY, GZ] = grid;
  for (let s = 1; s <= steps; s++) {
    const nx = block.pos[0] + dir[0] * s;
    const ny = block.pos[1] + dir[1] * s;
    const nz = block.pos[2] + dir[2] * s;
    if (
      nx < 0 ||
      ny < 0 ||
      nz < 0 ||
      nx + block.size[0] > GX ||
      ny + block.size[1] > GY ||
      nz + block.size[2] > GZ
    ) {
      return false;
    }
    for (const other of blocks) {
      if (other.id === block.id) continue;
      if (
        nx < other.pos[0] + other.size[0] &&
        nx + block.size[0] > other.pos[0] &&
        ny < other.pos[1] + other.size[1] &&
        ny + block.size[1] > other.pos[1] &&
        nz < other.pos[2] + other.size[2] &&
        nz + block.size[2] > other.pos[2]
      ) {
        return false;
      }
    }
  }
  return true;
}

export function validDirections(
  blocks: readonly BlockDef[],
  grid: Vec3,
  block: BlockDef,
  gravity = false
): Vec3[] {
  const dirs = gravity ? DIRS_4 : DIRS_6;
  return dirs.filter((d) => canMove(blocks, grid, block, d, 1, gravity));
}

/**
 * 重力沉降：按 y 从小到大处理，逐格下落到支撑面。
 * 与单文件版本完全一致（只下落、不处理重叠），返回每块的下落格数。
 */
export function settleGravity(blocks: readonly BlockDef[]): Map<string, number> {
  const drops = new Map<string, number>();
  const sorted = [...blocks].sort((a, b) => a.pos[1] - b.pos[1]);
  for (const b of sorted) {
    let dropSteps = 0;
    while (b.pos[1] > 0) {
      const belowY = b.pos[1] - 1;
      let supported = false;
      for (const other of blocks) {
        if (other.id === b.id) continue;
        if (other.pos[1] + other.size[1] - 1 !== belowY) continue;
        const overlapX = b.pos[0] < other.pos[0] + other.size[0] && b.pos[0] + b.size[0] > other.pos[0];
        const overlapZ = b.pos[2] < other.pos[2] + other.size[2] && b.pos[2] + b.size[2] > other.pos[2];
        if (overlapX && overlapZ) {
          supported = true;
          break;
        }
      }
      if (supported) break;
      b.pos[1] -= 1;
      dropSteps++;
    }
    if (dropSteps > 0) drops.set(b.id, dropSteps);
  }
  return drops;
}

/** 构建占用网格，值为 blocks 下标 + 1，0 表示空。 */
export function buildOccupancy(grid: Vec3, blocks: readonly BlockDef[]): Uint8Array {
  const [GX, GY, GZ] = grid;
  const occ = new Uint8Array(GX * GY * GZ);
  blocks.forEach((b, i) => {
    for (let dx = 0; dx < b.size[0]; dx++) {
      for (let dy = 0; dy < b.size[1]; dy++) {
        for (let dz = 0; dz < b.size[2]; dz++) {
          occ[b.pos[0] + dx + GX * (b.pos[1] + dy + GY * (b.pos[2] + dz))] = i + 1;
        }
      }
    }
  });
  return occ;
}
