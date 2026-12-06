import { cloneBlocks, findOverlap, settleGravity } from "./physics";
import { PALETTE } from "./levels.generated";
import { solve } from "./solver";
import { MAX_SOLVER_BLOCKS } from "./types";
import type { BlockDef, Difficulty, ExitDef, GameMode, Level, Move, SolveResult, Vec3 } from "./types";

const SEED_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * 生成阶段先填到 24 块，剩下的交给 densifyClassic 补到 MAX_SOLVER_BLOCKS。
 * 一次填到 32 会让初始盘面直接堵死走廊，A* 校准和漫步都变慢一个量级。
 */
const MAX_GENERATED_BLOCKS = 24;

/** 补块阶段最多试填多少次（每次都要重解一遍验证，是生成耗时的大头）。 */
const FILL_MAX_TRIES = 14;

/**
 * 补块后的复解预算。
 *
 * 补进去的块虽然不影响原解（安全格证明过），却会改变 A* 的搜索顺序：
 * 实测同一个 medium 盘面补 3 块后，从 8000 状态可解劣化到要 30 万状态。
 * 关卡本身仍然有解，但"能解"和"便宜地能解"是两回事——这里守住后者，
 * 否则求解器（以及依赖它的测试/提示功能）会被这种盘面拖死。
 */
const FILL_VERIFY_STATES = 20000;

export function generateSeedCode(len = 6): string {
  let out = "";
  for (let i = 0; i < len; i++) out += SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)];
  return out;
}

export function normalizeSeed(raw: string | undefined, len = 6): string {
  const clean = (raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, len);
  return clean || generateSeedCode(len);
}

export function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seedInt: number): () => number {
  let a = seedInt >>> 0;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function packBlocks(blocks: readonly BlockDef[]): bigint {
  let key = 0n;
  for (let i = 0; i < blocks.length; i++) {
    const p = blocks[i].pos;
    const packed12 = (p[0] & 15) | ((p[1] & 15) << 4) | ((p[2] & 15) << 8);
    key |= BigInt(packed12) << BigInt(i * 12);
  }
  return key;
}

interface ClassicParams {
  grids: Vec3[];
  walkSteps: number;
  minPar: number;
  maxTry: number;
  bfsCap: number;
  minCoreMoves: number;
  extraPocket: number;
  /** 补块阶段允许的 par 上限；填得越满 par 越高，低难度档位要靠它压住。 */
  fillMaxPar: number;
  /** 核心形状权重，顺序：[1×1×1, 薄片2×1, 竖条1×2, 大块2×2]。 */
  coreWeights: readonly number[];
  /** par 目标区间；超出上界就换 attempt，保证难度阶梯。 */
  maxPar: number;
  /** 大核心（2×2）专用盘面，避免 2 格宽走廊吃掉三分之一格子。 */
  largeGrids: Vec3[];
  /**
   * true 时 minPar/maxPar 是硬边界：补块后仍越界的盘面直接丢弃、换下一次 attempt。
   * 之前只按分数排序，`minPar` 形同建议值，导致 hard 抽到 11 步、比 medium 还简单。
   */
  strictBand: boolean;
}

const CLASSIC_PARAMS: Record<Difficulty, ClassicParams> = {
  easy: {
    grids: [
      [4, 3, 3],
      [3, 3, 4]
    ],
    walkSteps: 12,
    minPar: 5,
    maxTry: 10,
    bfsCap: 30000,
    minCoreMoves: 1,
    extraPocket: 3,
    fillMaxPar: 5,
    coreWeights: [0.12, 0.18, 0.25, 0.45],
    maxPar: 9,
    strictBand: false,
    largeGrids: [
      [4, 4, 3],
      [5, 4, 3]
    ]
  },
  medium: {
    grids: [
      [4, 4, 3],
      [4, 3, 4]
    ],
    walkSteps: 12,
    minPar: 8,
    maxTry: 16,
    bfsCap: 30000,
    minCoreMoves: 2,
    extraPocket: 3,
    fillMaxPar: 19,
    coreWeights: [0.25, 0.25, 0.25, 0.25],
    maxPar: 12,
    strictBand: true,
    largeGrids: [[5, 4, 3]]
  },
  hard: {
    grids: [
      [4, 4, 3],
      [5, 4, 3]
    ],
    walkSteps: 16,
    // 15 步在 ≤60 格盘面上只有约六成 seed 能稳定命中，兜底会掉到 12–14，
    // 反而让 hard 的标签不可信。13 是实测能稳定达到、又高于 medium 上界（12）的值。
    minPar: 13,
    maxTry: 16,
    bfsCap: 30000,
    minCoreMoves: 2,
    extraPocket: 4,
    fillMaxPar: 999,
    // 2×2 核心在 ≤60 格盘面上 par 上限只有 13 左右，做不出 hard 需要的深度，
    // 所以 hard 必须偏小核心（1×1 权重 0.58）。之前误改成偏大核心，
    // 结果 hard 实测 11–13 步、比 medium 还软。
    coreWeights: [0.58, 0.2, 0.15, 0.07],
    maxPar: 999,
    strictBand: true,
    largeGrids: [[5, 4, 3]]
  }
};

/** 按出口轴给出可选核心尺寸；贴出口的那一轴厚度恒为 1。 */
const CLASSIC_CORE_SHAPES: Record<"z" | "x", readonly Vec3[]> = {
  z: [
    [1, 1, 1],
    [2, 1, 1],
    [1, 2, 1],
    [2, 2, 1]
  ],
  x: [
    [1, 1, 1],
    [1, 1, 2],
    [1, 2, 1],
    [1, 2, 2]
  ]
};

function pickCoreShape(rng: () => number, axis: "z" | "x", weights: readonly number[]): Vec3 {
  const shapes = CLASSIC_CORE_SHAPES[axis];
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < shapes.length; i++) {
    r -= weights[i];
    if (r <= 0) return [...shapes[i]] as Vec3;
  }
  return [...shapes[shapes.length - 1]] as Vec3;
}

/**
 * 距离档位权重：下标 0 表示距离 1。
 * 同一难度内同时保留近距、中距、远距，避免所有局都贴在门口。
 */
const CLASSIC_DIST_WEIGHTS: Record<Difficulty, readonly number[]> = {
  easy: [0.1, 0.22, 0.3, 0.22, 0.1, 0.06],
  medium: [0.04, 0.1, 0.22, 0.3, 0.22, 0.12],
  hard: [0.02, 0.05, 0.12, 0.24, 0.3, 0.27]
};

interface GravityParams {
  grids: Vec3[];
  extra: number;
  walkSteps: number;
  minPar: number;
  /** 难度带上界：超过就当作「太重」，不交给该档位。 */
  maxPar: number;
  /** 带内理想值：多个候选都达标时，取最接近它的那个，避免同一档位忽难忽易。 */
  targetPar: number;
  maxTry: number;
  bfsCap: number;
}

const GRAVITY_PARAMS: Record<Difficulty, GravityParams> = {
  easy: {
    grids: [[3, 3, 3]],
    extra: 5,
    walkSteps: 28,
    minPar: 4,
    maxPar: 8,
    targetPar: 6,
    maxTry: 12,
    bfsCap: 80000
  },
  medium: {
    grids: [
      [3, 3, 4],
      [4, 3, 3]
    ],
    extra: 7,
    walkSteps: 40,
    minPar: 9,
    maxPar: 12,
    targetPar: 10,
    maxTry: 8,
    bfsCap: 120000
  },
  hard: {
    grids: [
      [4, 3, 3],
      [4, 3, 4]
    ],
    extra: 10,
    walkSteps: 54,
    minPar: 11,
    maxPar: 26,
    targetPar: 14,
    maxTry: 6,
    bfsCap: 150000
  }
};

interface WalkCandidate {
  i: number;
  dir: Vec3;
  nextKey: bigint;
  weight: number;
}

function manhattan(a: Vec3, b: Vec3): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

function boxesOverlap(aPos: Vec3, aSize: Vec3, bPos: Vec3, bSize: Vec3): boolean {
  return (
    aPos[0] < bPos[0] + bSize[0] &&
    aPos[0] + aSize[0] > bPos[0] &&
    aPos[1] < bPos[1] + bSize[1] &&
    aPos[1] + aSize[1] > bPos[1] &&
    aPos[2] < bPos[2] + bSize[2] &&
    aPos[2] + aSize[2] > bPos[2]
  );
}

function listCorePositions(grid: Vec3, size: Vec3): Vec3[] {
  const out: Vec3[] = [];
  for (let x = 0; x <= grid[0] - size[0]; x++) {
    for (let y = 0; y <= grid[1] - size[1]; y++) {
      for (let z = 0; z <= grid[2] - size[2]; z++) {
        out.push([x, y, z]);
      }
    }
  }
  return out;
}

function markCoreVolume(occ: Int8Array, grid: Vec3, pos: Vec3, size: Vec3, value: number): void {
  const [GX, GY] = grid;
  const idxOf = (x: number, y: number, z: number): number => x + GX * (y + GY * z);
  for (let dx = 0; dx < size[0]; dx++) {
    for (let dy = 0; dy < size[1]; dy++) {
      for (let dz = 0; dz < size[2]; dz++) {
        occ[idxOf(pos[0] + dx, pos[1] + dy, pos[2] + dz)] = value;
      }
    }
  }
}

/**
 * 把核心从 from 移到 to 并沿途雕出空腔，返回步数。
 *
 * 走"阶梯"而不是逐轴直线：每次尽量换轴，核心每转一次向就多一步。
 * 直线走廊会被核心一次性滑到底（实测 par 只有 2-3），阶梯能把基础 par 拉到距离值。
 */
function carveCorePath(
  occ: Int8Array,
  grid: Vec3,
  size: Vec3,
  from: Vec3,
  to: Vec3,
  rng: () => number
): number {
  const cur: Vec3 = [...from];
  markCoreVolume(occ, grid, cur, size, -1);
  let lastAxis = -1;
  let steps = 0;
  while ((cur[0] !== to[0] || cur[1] !== to[1] || cur[2] !== to[2]) && steps < 64) {
    const need: number[] = [];
    if (cur[0] !== to[0]) need.push(0);
    if (cur[1] !== to[1]) need.push(1);
    if (cur[2] !== to[2]) need.push(2);
    if (need.length === 0) break;
    const fresh = need.filter((a) => a !== lastAxis);
    const pool = fresh.length > 0 ? fresh : need;
    const axis = pool[Math.floor(rng() * pool.length)];
    cur[axis] += to[axis] > cur[axis] ? 1 : -1;
    markCoreVolume(occ, grid, cur, size, -1);
    lastAxis = axis;
    steps++;
  }
  return steps;
}

function countExitBlockers(blocks: readonly BlockDef[], exitPos: Vec3, exitSize: Vec3): number {
  let count = 0;
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    if (boxesOverlap(b.pos, b.size, exitPos, exitSize)) count++;
  }
  return count;
}

function blockTouchesMaskAt(pos: Vec3, size: Vec3, mask: Uint8Array, grid: Vec3): boolean {
  const [GX, GY] = grid;
  const idxOf = (x: number, y: number, z: number): number => x + GX * (y + GY * z);
  for (let dx = 0; dx < size[0]; dx++) {
    for (let dy = 0; dy < size[1]; dy++) {
      for (let dz = 0; dz < size[2]; dz++) {
        if (mask[idxOf(pos[0] + dx, pos[1] + dy, pos[2] + dz)]) return true;
      }
    }
  }
  return false;
}

function countBlocksTouchingMask(blocks: readonly BlockDef[], mask: Uint8Array, grid: Vec3): number {
  let count = 0;
  for (let i = 1; i < blocks.length; i++) {
    if (blockTouchesMaskAt(blocks[i].pos, blocks[i].size, mask, grid)) count++;
  }
  return count;
}

function sampleTargetDistance(rng: () => number, difficulty: Difficulty, maxDist: number): number {
  const weights = CLASSIC_DIST_WEIGHTS[difficulty];
  const n = Math.min(maxDist, weights.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += weights[i];
  let r = rng() * sum;
  for (let i = 0; i < n; i++) {
    r -= weights[i];
    if (r <= 0) return i + 1;
  }
  return n;
}

/** 出口面坐标：60% 靠边，40% 任意，兼顾远距走廊和出口位置多样性。 */
function pickFaceCoord(rng: () => number, max: number): number {
  if (max <= 0) return 0;
  if (rng() < 0.6) return rng() < 0.5 ? 0 : max;
  return Math.floor(rng() * (max + 1));
}

function countAxisDiff(a: Vec3, b: Vec3): number {
  let diff = 0;
  if (a[0] !== b[0]) diff++;
  if (a[1] !== b[1]) diff++;
  if (a[2] !== b[2]) diff++;
  return diff;
}

const CLASSIC_DIRS: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1]
];

/**
 * 把障碍滑块推进出口区域：只做“堵门”这一种浅层加难，
 * 解深度只增加推入次数，精确 BFS 仍能轻松校准。
 */
interface ShapePlacement {
  pos: Vec3;
  size: Vec3;
  vol: number;
}

function shapeColor(size: Vec3, vol: number): number {
  return vol === 1 ? PALETTE.clay : vol === 4 ? PALETTE.ochre : size[1] === 2 ? PALETTE.sage : PALETTE.slate;
}

function pickShapePlacement(
  occ: ArrayLike<number>,
  grid: Vec3,
  cell: Vec3,
  shapes: readonly Vec3[],
  rng: () => number,
  allowed?: Uint8Array,
  preferLarge = false
): ShapePlacement | null {
  const [GX, GY, GZ] = grid;
  const idx = (x: number, y: number, z: number): number => x + GX * (y + GY * z);
  const shuffle = <T>(a: T[]): void => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  };
  const pool = [...shapes];
  shuffle(pool);
  // 稳定排序：同体积之间保持洗牌顺序，跨引擎仍确定；大块优先可压低 1×1 比例。
  if (preferLarge) pool.sort((a, b) => b[0] * b[1] * b[2] - a[0] * a[1] * a[2]);
  for (const shp of pool) {
    const offsets: Vec3[] = [];
    for (let dx = 0; dx < shp[0]; dx++)
      for (let dy = 0; dy < shp[1]; dy++) for (let dz = 0; dz < shp[2]; dz++) offsets.push([dx, dy, dz]);
    shuffle(offsets);
    for (const [ox, oy, oz] of offsets) {
      const pos: Vec3 = [cell[0] - ox, cell[1] - oy, cell[2] - oz];
      if (pos[0] < 0 || pos[1] < 0 || pos[2] < 0) continue;
      if (pos[0] + shp[0] > GX || pos[1] + shp[1] > GY || pos[2] + shp[2] > GZ) continue;
      let ok = true;
      for (let dx = 0; dx < shp[0] && ok; dx++)
        for (let dy = 0; dy < shp[1] && ok; dy++)
          for (let dz = 0; dz < shp[2] && ok; dz++) {
            const i = idx(pos[0] + dx, pos[1] + dy, pos[2] + dz);
            if (occ[i] !== 0 || (allowed && allowed[i] !== 1)) ok = false;
          }
      if (ok) return { pos, size: [...shp] as Vec3, vol: shp[0] * shp[1] * shp[2] };
    }
  }
  return null;
}

function pushBlockersIntoExit(
  blocks: BlockDef[],
  grid: Vec3,
  exitPos: Vec3,
  exitSize: Vec3,
  count: number,
  rng: () => number
): number {
  const [GX, GY, GZ] = grid;
  let pushed = 0;
  for (let n = 0; n < count; n++) {
    const candidates: Array<{ i: number; dir: Vec3 }> = [];
    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i];
      for (const dir of CLASSIC_DIRS) {
        const nextPos: Vec3 = [b.pos[0] + dir[0], b.pos[1] + dir[1], b.pos[2] + dir[2]];
        if (
          nextPos[0] < 0 ||
          nextPos[1] < 0 ||
          nextPos[2] < 0 ||
          nextPos[0] + b.size[0] > GX ||
          nextPos[1] + b.size[1] > GY ||
          nextPos[2] + b.size[2] > GZ
        )
          continue;
        let blocked = false;
        for (let j = 0; j < blocks.length; j++) {
          if (i === j) continue;
          if (boxesOverlap(nextPos, b.size, blocks[j].pos, blocks[j].size)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
        if (boxesOverlap(nextPos, b.size, exitPos, exitSize)) {
          candidates.push({ i, dir });
        }
      }
    }
    if (candidates.length === 0) break;
    const chosen = candidates[Math.floor(rng() * candidates.length)];
    const b = blocks[chosen.i];
    b.pos = [b.pos[0] + chosen.dir[0], b.pos[1] + chosen.dir[1], b.pos[2] + chosen.dir[2]];
    pushed++;
  }
  return pushed;
}

/**
 * 经典模式：距离档位 + 远端走廊 + 反向漫步 + 精确解校准。
 *
 * 和旧版的关键区别：
 * 1. 出口可以落在出口面的任意位置，不再只贴四角；
 * 2. 先按种子抽一个目标距离，再在该距离上选核心起点；
 * 3. 从起点到出口雕出核心截面宽的走廊，长路径真实可行；
 * 4. 漫步阶段保持核心远离出口，并把障碍滑块往走廊和出口里赶；
 * 5. 求解后同时校验距离档位、核心移动次数与精确 par。
 */
/** 解路径上被任何块占用过的格子掩码（含初始态与每一步的落点）。 */
function touchedMask(grid: Vec3, blocks: readonly BlockDef[], moves: readonly Move[]): Uint8Array {
  const [GX, GY, GZ] = grid;
  const mask = new Uint8Array(GX * GY * GZ);
  const cur = cloneBlocks(blocks);
  const mark = (): void => {
    for (const b of cur) {
      for (let dx = 0; dx < b.size[0]; dx++) {
        for (let dy = 0; dy < b.size[1]; dy++) {
          for (let dz = 0; dz < b.size[2]; dz++) {
            mask[b.pos[0] + dx + GX * (b.pos[1] + dy + GY * (b.pos[2] + dz))] = 1;
          }
        }
      }
    }
  };
  mark();
  for (const m of moves) {
    const b = cur.find((x) => x.id === m.blockId);
    if (!b) continue;
    const from: Vec3 = [b.pos[0], b.pos[1], b.pos[2]];
    // 经典模式一次滑动可以走多格，中间每一格都要算“占用过”：
    // 只记落点的话，补块会填进滑行路径上，把原解堵死。
    for (let k = 1; k <= m.steps; k++) {
      b.pos = [from[0] + m.dir[0] * k, from[1] + m.dir[1] * k, from[2] + m.dir[2] * k];
      mark();
    }
  }
  return mask;
}

/**
 * 补块：把随机关里剩下的空位填满。
 *
 * 空位几乎全部来自核心走廊，但"整条解路径上从没被任何块占用过"的格子可以直接填：
 * 原解依然成立，par 和精确性都不变，等于免费涨密度。剩下的走廊本体逐块试填，
 * 每填一块重新求解验证，失败即回滚。
 *
 * 密度和难度在这里并不对立——填得越满，核心越难直冲，par 反而上升。
 * 低难度档位靠 fillMaxPar 压住这个上升，避免"简单关"被填成中等关。
 */
function densifyClassic(level: Level, difficulty: Difficulty, params: ClassicParams, seed: string): Level {
  const grid = level.grid;
  const [GX, GY, GZ] = grid;
  const blocks = cloneBlocks(level.blocks);

  const baseSol = solve(grid, cloneBlocks(blocks), level.exit, {
    maxStates: 8000,
    levelId: "tmp",
    isGravity: false,
    noDeadline: true,
    astarOnly: true
  });
  if (!baseSol) return level;

  const rng = mulberry32(hashSeed(`classic:fill:v1:${difficulty}:${seed}`));
  const touched = touchedMask(grid, blocks, baseSol.moves);
  const occ = new Uint8Array(GX * GY * GZ);
  for (const b of blocks) {
    for (let dx = 0; dx < b.size[0]; dx++) {
      for (let dy = 0; dy < b.size[1]; dy++) {
        for (let dz = 0; dz < b.size[2]; dz++) {
          occ[b.pos[0] + dx + GX * (b.pos[1] + dy + GY * (b.pos[2] + dz))] = 1;
        }
      }
    }
  }

  const safeCells: Vec3[] = [];
  const riskyCells: Vec3[] = [];
  for (let x = 0; x < GX; x++) {
    for (let y = 0; y < GY; y++) {
      for (let z = 0; z < GZ; z++) {
        const i = x + GX * (y + GY * z);
        if (occ[i] !== 0) continue;
        (touched[i] === 0 ? safeCells : riskyCells).push([x, y, z]);
      }
    }
  }
  for (const arr of [safeCells, riskyCells]) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  let seq = 0;
  const addFiller = (cell: Vec3): void => {
    blocks.push({ id: `f${seq++}`, isCore: false, size: [1, 1, 1], pos: cell, color: PALETTE.clay });
  };

  const safeAllowed = new Uint8Array(occ.length);
  for (let i = 0; i < occ.length; i++) safeAllowed[i] = touched[i] === 0 ? 1 : 0;
  const fillerShapes: Vec3[] = [
    [2, 1, 2],
    [2, 2, 1],
    [1, 2, 2],
    [1, 2, 1],
    [2, 1, 1],
    [1, 1, 2],
    [1, 1, 1]
  ];
  for (const cell of safeCells) {
    if (blocks.length >= MAX_SOLVER_BLOCKS) break;
    const placement = pickShapePlacement(occ, grid, cell, fillerShapes, rng, safeAllowed, true);
    if (!placement) continue;
    const { pos, size, vol } = placement;
    for (let dx = 0; dx < size[0]; dx++)
      for (let dy = 0; dy < size[1]; dy++)
        for (let dz = 0; dz < size[2]; dz++) occ[pos[0] + dx + GX * (pos[1] + dy + GY * (pos[2] + dz))] = 1;
    blocks.push({ id: `f${seq++}`, isCore: false, size, pos, color: shapeColor(size, vol) });
  }

  // 2. 走廊格：逐块试填 + 重新求解，解不出或 par 超标就回滚。
  //    试填次数写死而不是按墙钟截断：按时间截断会让同一 seed 在不同机器上出不同的关。
  let par = level.precomputedPar;
  let tries = 0;
  let kept = 0;
  for (const cell of riskyCells) {
    if (blocks.length >= MAX_SOLVER_BLOCKS) break;
    if (tries++ >= FILL_MAX_TRIES) break;
    addFiller(cell);
    const sol = solve(grid, cloneBlocks(blocks), level.exit, {
      maxStates: 2500,
      levelId: "tmp",
      isGravity: false,
      noDeadline: true,
      astarOnly: true
    });
    if (sol && sol.moves.length <= params.fillMaxPar) {
      par = sol.moves.length;
      kept++;
    } else {
      blocks.pop();
    }
  }

  if (blocks.length === level.blocks.length) return level;

  // 补完必须还能“便宜地”解出来，否则整关回退到未补块版本。
  if (difficulty !== "easy") {
    const verify = solve(grid, cloneBlocks(blocks), level.exit, {
      maxStates: FILL_VERIFY_STATES,
      levelId: "tmp",
      isGravity: false,
      noDeadline: true,
      astarOnly: true
    });
    if (!verify) return level;
    // 只填了安全格时原解依然是最优解，par 和精确性都不用重新校准。
    if (kept === 0) return { ...level, blocks };
    return { ...level, blocks, precomputedPar: par };
  }

  // 3. easy 必须保持精确 par：补完再跑一次 BFS，拿不到就整关回退。
  //    注意不能因为 kept===0 就跳过——安全格是按 A* 解路径算的，
  //    而精确 par 走的是 BFS，两条路径不同时补块仍可能堵掉最短解。
  const exact = solve(grid, cloneBlocks(blocks), level.exit, {
    maxStates: params.bfsCap,
    levelId: "tmp",
    isGravity: false,
    noDeadline: true,
    bfsOnly: true
  });
  if (!exact) return level;
  return { ...level, blocks, precomputedPar: exact.moves.length, parIsExact: true };
}

/** 经典随机关的重试轮数：每轮 maxTry 次独立随机流。 */
const CLASSIC_RETRY_ROUNDS = 4;

export function generateClassicLevel(difficulty: Difficulty, seed: string): Level | null {
  const params = CLASSIC_PARAMS[difficulty];
  // 兜底候选按 par 取最大，而不是按综合分：综合分里「距离档位命中」占 100 分，
  // 会让一个 9 步但距离漂亮的盘面压过 13 步的盘面，最后兜底交出一个不够难的关。
  let fallbackCandidate: Level | null = null;
  let fallbackPar = -1;
  let bestScore = -Infinity;

  // 分轮重试：单轮用尽仍落在难度带外时，换一条随机流再来一轮。
  // 个别 seed 的几何就是「怎么搅都不够难」，与其交一个假困难，不如多试几轮。
  for (let round = 0; round < CLASSIC_RETRY_ROUNDS; round++) {
    for (let attempt = 0; attempt < params.maxTry; attempt++) {
      const rng = mulberry32(hashSeed(`classic:v2:${difficulty}:${seed}#${round}.${attempt}`));

      // 1. 先定核心尺寸，再据此选盘面：2×2 核心需要 2 格宽走廊，小盘会空掉三分之一。
      const exitAxis = rng() < 0.72 ? "z" : "x";
      const coreSize = pickCoreShape(rng, exitAxis, params.coreWeights);
      const footprint = coreSize[0] * coreSize[1] * coreSize[2];
      const gridPool = footprint >= 4 ? params.largeGrids : params.grids;
      const grid = [...gridPool[Math.floor(rng() * gridPool.length)]] as Vec3;
      const [GX, GY, GZ] = grid;

      let exitPos: Vec3;
      let exitDir: Vec3;
      if (exitAxis === "z") {
        exitPos = [pickFaceCoord(rng, GX - coreSize[0]), pickFaceCoord(rng, GY - coreSize[1]), GZ - 1];
        exitDir = [0, 0, 1];
      } else {
        exitPos = [
          GX - coreSize[0],
          pickFaceCoord(rng, GY - coreSize[1]),
          pickFaceCoord(rng, GZ - coreSize[2])
        ];
        exitDir = [1, 0, 0];
      }

      const exitDef: ExitDef = { pos: exitPos, size: coreSize, dir: exitDir };
      const occ = new Int8Array(GX * GY * GZ);
      const idxOf = (x: number, y: number, z: number): number => x + GX * (y + GY * z);

      // 2. 采样目标距离，并在该距离档位上选核心起点。
      const allPositions = listCorePositions(grid, coreSize);
      let maxDist = 0;
      for (const p of allPositions) maxDist = Math.max(maxDist, manhattan(p, exitPos));
      if (maxDist < 1) continue;
      const targetDist = sampleTargetDistance(rng, difficulty, maxDist);

      let startCandidates = allPositions.filter((p) => {
        const d = manhattan(p, exitPos);
        return d > 0 && Math.abs(d - targetDist) <= 1;
      });
      if (targetDist >= 2) {
        const nonOverlapping = startCandidates.filter((p) => !boxesOverlap(p, coreSize, exitPos, coreSize));
        if (nonOverlapping.length > 0) startCandidates = nonOverlapping;
      }
      if (targetDist >= 3) {
        const turned = startCandidates.filter((p) => countAxisDiff(p, exitPos) >= 2);
        if (turned.length > 0) startCandidates = turned;
      }
      if (startCandidates.length === 0) {
        startCandidates = allPositions.filter((p) => manhattan(p, exitPos) > 0);
      }
      if (startCandidates.length === 0) continue;
      const startPos = startCandidates[Math.floor(rng() * startCandidates.length)];

      // 3. 雕出从起点到出口的核心走廊；出口格保留给目标块，不填障碍。
      carveCorePath(occ, grid, coreSize, startPos, exitPos, rng);
      markCoreVolume(occ, grid, exitPos, coreSize, 1);

      // 4. 走廊周围再开少量口袋，给核心和障碍滑块留出腾挪空间。
      const frontier: Vec3[] = [];
      const frontierSeen = new Set<number>();
      for (let x = 0; x < GX; x++) {
        for (let y = 0; y < GY; y++) {
          for (let z = 0; z < GZ; z++) {
            if (occ[idxOf(x, y, z)] !== -1) continue;
            for (const [dx, dy, dz] of [
              [1, 0, 0],
              [-1, 0, 0],
              [0, 1, 0],
              [0, -1, 0],
              [0, 0, 1],
              [0, 0, -1]
            ] as Vec3[]) {
              const nx = x + dx;
              const ny = y + dy;
              const nz = z + dz;
              if (
                nx < 0 ||
                ny < 0 ||
                nz < 0 ||
                nx >= GX ||
                ny >= GY ||
                nz >= GZ ||
                occ[idxOf(nx, ny, nz)] !== 0
              )
                continue;
              const fi = idxOf(nx, ny, nz);
              if (frontierSeen.has(fi)) continue;
              frontierSeen.add(fi);
              frontier.push([nx, ny, nz]);
            }
          }
        }
      }
      for (let i = frontier.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [frontier[i], frontier[j]] = [frontier[j], frontier[i]];
      }
      const extraPocketCells = Math.min(frontier.length, params.extraPocket);
      for (let k = 0; k < extraPocketCells; k++) {
        const [fx, fy, fz] = frontier[k];
        occ[idxOf(fx, fy, fz)] = -1;
      }

      // 走廊掩码用于漫步评分：滑入走廊的障碍越多，核心越难一路直冲。
      const tubeMask = new Uint8Array(occ.length);
      for (let i = 0; i < occ.length; i++) {
        if (occ[i] === -1) tubeMask[i] = 1;
      }

      // 5. 填充剩余格子；核心放在远端起点，不占出口。
      const remainCells: Vec3[] = [];
      for (let x = 0; x < GX; x++) {
        for (let y = 0; y < GY; y++) {
          for (let z = 0; z < GZ; z++) {
            if (occ[idxOf(x, y, z)] === 0) remainCells.push([x, y, z]);
          }
        }
      }
      for (let i = remainCells.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [remainCells[i], remainCells[j]] = [remainCells[j], remainCells[i]];
      }

      const blocksList: BlockDef[] = [
        { id: "core", isCore: true, size: [...coreSize], pos: [...startPos], color: PALETTE.core }
      ];
      let seq = 1;
      const smallShapes: Vec3[] = [
        [1, 2, 1],
        [2, 1, 1],
        [1, 1, 2],
        [1, 1, 1]
      ];
      const plateShapes: Vec3[] = [
        [2, 1, 2],
        [2, 2, 1],
        [1, 2, 2]
      ];

      for (const [cx, cy, cz] of remainCells) {
        if (blocksList.length >= MAX_GENERATED_BLOCKS) break;
        if (occ[idxOf(cx, cy, cz)] !== 0) continue;
        const shapePool = [...plateShapes, ...smallShapes];
        const placement = pickShapePlacement(occ, grid, [cx, cy, cz], shapePool, rng, undefined, true);
        if (!placement) continue;
        const { pos, size, vol } = placement;
        for (let dx = 0; dx < size[0]; dx++)
          for (let dy = 0; dy < size[1]; dy++)
            for (let dz = 0; dz < size[2]; dz++) occ[idxOf(pos[0] + dx, pos[1] + dy, pos[2] + dz)] = 1;
        blocksList.push({ id: `r${seq++}`, isCore: false, size, pos, color: shapeColor(size, vol) });
      }

      // 6. 先解一次初始盘面：走廊本身是通的，只要出口的块能清掉就可解，可快速拿到精确 par。
      const initialBlocks = cloneBlocks(blocksList);
      // easy 必须是精确 par，走 BFS；medium/hard 的 par 本来就是参考值，
      // 阶梯走廊会让 BFS 状态空间爆掉，直接用 A* 快速拿解。
      const initialSol =
        difficulty === "easy"
          ? solve(grid, initialBlocks, exitDef, {
              maxStates: params.bfsCap,
              levelId: "tmp",
              isGravity: false,
              noDeadline: true,
              bfsOnly: true
            })
          : solve(grid, initialBlocks, exitDef, {
              maxStates: 8000,
              levelId: "tmp",
              isGravity: false,
              noDeadline: true,
              astarOnly: true
            });

      const consider = (blocks: BlockDef[], sol: SolveResult | null): Level | null => {
        if (!sol || sol.moves.length < 1) return null;
        const core = blocks[0];
        const dist = manhattan(core.pos, exitPos);
        const coreMoves = sol.moves.filter((m) => m.blockId === "core");
        const coreTravel = coreMoves.reduce((sum, m) => sum + m.steps, 0);
        const bandOk = Math.abs(dist - targetDist) <= 1;
        const needCoreMoves = dist >= 3 ? params.minCoreMoves : 1;
        const coreOk = coreMoves.length >= needCoreMoves;
        const parOk = sol.moves.length >= params.minPar && sol.moves.length <= params.maxPar;

        const level: Level = {
          id: `rand_classic_${difficulty}_${seed}`,
          isRandom: true,
          num: "🎲",
          seed,
          difficulty,
          grid,
          exit: exitDef,
          blocks,
          precomputedPar: sol.moves.length,
          parIsExact: sol.exact
        };

        // 只要 par 达标就收工：距离档位只作为回退排序的参考，不再是硬条件。
        if (coreOk && parOk) return level;

        const score =
          (bandOk ? 100 : 0) +
          (coreOk ? 40 : 0) +
          sol.moves.length * 3 +
          coreTravel * 2 +
          dist * 2 -
          Math.abs(dist - targetDist) * 8;
        const par = sol.moves.length;
        if (par > fallbackPar || (par === fallbackPar && score > bestScore)) {
          fallbackPar = par;
          bestScore = score;
          fallbackCandidate = level;
        }
        return null;
      };

      // 通关后再补块：走廊空位是"空荡荡"的根源，补完 par 还会顺带上升。
      // 补块会改变 par，所以难度带判定必须放在补块之后：
      // 否则「accept 时 14 步、补完 19 步」的盘面会突破 maxPar 上界。
      const accept = (hit: Level): Level | null => {
        const dense = densifyClassic(hit, difficulty, params, seed);
        if (!params.strictBand) return dense;
        // 下限用候选阶段的估值判定：补块后的复解预算只有 2500 状态，
        // 同一个盘面常常估出更短的路（更接近真值），用它当下限会把够难的盘面误杀。
        if (hit.precomputedPar < params.minPar) return null;
        // 上界必须看补块后的值：补块会把 par 顶上去，medium 的 15 步上限靠它兜住。
        if (dense.precomputedPar > params.maxPar) return null;
        return dense;
      };

      const exactHit = consider(initialBlocks, initialSol);
      if (exactHit) {
        const accepted = accept(exactHit);
        if (accepted) return accepted;
      }

      // 6b. 浅层加难：只对低 par 档位做“推障碍堵门”，保持精确 BFS 可校准。
      if (difficulty === "easy") {
        const pushedBlocks = cloneBlocks(initialBlocks);
        for (let k = 0; k < 2; k++) {
          if (pushBlockersIntoExit(pushedBlocks, grid, exitPos, coreSize, 1, rng) === 0) break;
          const sol = solve(grid, pushedBlocks, exitDef, {
            maxStates: 10000,
            levelId: "tmp",
            isGravity: false,
            noDeadline: true,
            bfsOnly: true
          });
          const hit = consider(pushedBlocks, sol);
          if (hit) {
            const accepted = accept(hit);
            if (accepted) return accepted;
          }
        }
      }

      // easy 档位只走精确 BFS：宁可 par 低一点，也不引入参考 par。
      // 但仍要把所有尝试都跑完，否则会一直停在"核心直冲出口"的浅解上。
      if (difficulty === "easy") continue;

      // 7. 短程反向漫步：只做少量搅动，避免解深度爆炸；深盘面交给 A* 快速拿可行解。
      const allDirs: Vec3[] = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1]
      ];
      const visitedKeys = new Set<bigint>([packBlocks(blocksList)]);
      const snapshots: Array<{ score: number; blocks: BlockDef[] }> = [];
      const pushSnapshot = (score: number): void => {
        snapshots.push({ score, blocks: cloneBlocks(blocksList) });
        snapshots.sort((a, b) => b.score - a.score);
        if (snapshots.length > 3) snapshots.length = 3;
      };

      for (let step = 0; step < params.walkSteps; step++) {
        const candidates: WalkCandidate[] = [];
        for (let i = 0; i < blocksList.length; i++) {
          const b = blocksList[i];
          for (const dir of allDirs) {
            const nextPos: Vec3 = [b.pos[0] + dir[0], b.pos[1] + dir[1], b.pos[2] + dir[2]];
            if (
              nextPos[0] < 0 ||
              nextPos[1] < 0 ||
              nextPos[2] < 0 ||
              nextPos[0] + b.size[0] > GX ||
              nextPos[1] + b.size[1] > GY ||
              nextPos[2] + b.size[2] > GZ
            )
              continue;
            let blocked = false;
            for (let j = 0; j < blocksList.length; j++) {
              if (i === j) continue;
              const o = blocksList[j];
              if (
                nextPos[0] < o.pos[0] + o.size[0] &&
                nextPos[0] + b.size[0] > o.pos[0] &&
                nextPos[1] < o.pos[1] + o.size[1] &&
                nextPos[1] + b.size[1] > o.pos[1] &&
                nextPos[2] < o.pos[2] + o.size[2] &&
                nextPos[2] + b.size[2] > o.pos[2]
              ) {
                blocked = true;
                break;
              }
            }
            if (blocked) continue;

            const oldPos = b.pos;
            b.pos = nextPos;
            const nextKey = packBlocks(blocksList);
            b.pos = oldPos;
            if (visitedKeys.has(nextKey)) continue;

            let weight = 1.0;
            if (i === 0) {
              // 漫步阶段锁住核心：距离档位已经由起点决定，这里只搅动障碍滑块。
              weight *= 0.05;
            } else {
              if (boxesOverlap(nextPos, b.size, exitPos, coreSize)) weight *= 3.0;
              else if (blockTouchesMaskAt(nextPos, b.size, tubeMask, grid)) weight *= 1.8;
            }
            candidates.push({ i, dir, nextKey, weight });
          }
        }

        if (candidates.length === 0) break;
        let sumW = 0;
        for (const c of candidates) sumW += c.weight;
        let r = rng() * sumW;
        let chosen = candidates[candidates.length - 1];
        for (const c of candidates) {
          r -= c.weight;
          if (r <= 0) {
            chosen = c;
            break;
          }
        }

        const blk = blocksList[chosen.i];
        blk.pos[0] += chosen.dir[0];
        blk.pos[1] += chosen.dir[1];
        blk.pos[2] += chosen.dir[2];
        visitedKeys.add(chosen.nextKey);

        const core = blocksList[0];
        const coreDist = manhattan(core.pos, exitPos);
        if (coreDist > 0) {
          const exitBlockers = countExitBlockers(blocksList, exitPos, coreSize);
          const tubeBlockers = countBlocksTouchingMask(blocksList, tubeMask, grid);
          const score =
            -Math.abs(coreDist - targetDist) * 10 + exitBlockers * 4 + tubeBlockers * 1.5 + step * 0.05;
          pushSnapshot(score);
        }
      }

      // 8. 深盘面用 A* 快速拿可行解；par 标记为参考值，由 UI 的“参考”标签承接。
      for (const snap of snapshots.slice(0, 1)) {
        if (findOverlap(snap.blocks)) continue;
        const sol = solve(grid, snap.blocks, exitDef, {
          maxStates: 10000,
          levelId: "tmp",
          isGravity: false,
          noDeadline: true,
          astarOnly: true
        });
        const hit = consider(snap.blocks, sol);
        if (hit) {
          const accepted = accept(hit);
          if (accepted) return accepted;
        }
      }
    }

    if (!fallbackCandidate) continue;
    const fallback = densifyClassic(fallbackCandidate, difficulty, params, seed);
    if (!params.strictBand) return fallback;
    // 兜底允许下浮 2 步：par 本身是 A* 估值（UI 标「参考」），
    // 卡死在边界上会让一部分 seed 直接生成失败。
    // 但只允许在最后一轮放宽：前几轮一旦接受 13 步就提前 return，
    // 等于把「hard 实测 12–13」固化下来，多轮重试也就白做了。
    const par = fallback.precomputedPar;
    const lastRound = round === CLASSIC_RETRY_ROUNDS - 1;
    const floor = lastRound ? params.minPar - 2 : params.minPar;
    if (par && par >= floor && par <= params.maxPar) return fallback;
    // 最后一轮仍不达标也交出去：生成失败比「难度略偏软」更伤。
    if (lastRound) return fallback;
  }

  return null;
}

/** 重力模式：多层支撑塌落结构 + 每次横移后立即沉降 + 精确解校准。 */
export function generateGravityLevel(difficulty: Difficulty, seed: string): Level | null {
  const params = GRAVITY_PARAMS[difficulty];
  let bestLevel: Level | null = null;
  let bestPar = -1;

  for (let attempt = 0; attempt < params.maxTry; attempt++) {
    const rng = mulberry32(hashSeed(`gravity:${difficulty}:${seed}#${attempt}`));
    const grid = [...params.grids[Math.floor(rng() * params.grids.length)]] as Vec3;
    const [GX, GY, GZ] = grid;

    const exitAxis = rng() < 0.7 ? "z" : "x";
    let coreSize: Vec3;
    let exitPos: Vec3;
    let exitDir: Vec3;
    if (exitAxis === "z") {
      coreSize = [2, 2, 1];
      const ex = Math.floor(rng() * (GX - coreSize[0] + 1));
      exitPos = [ex, 0, GZ - coreSize[2]];
      exitDir = [0, 0, 1];
    } else {
      coreSize = [1, 2, 2];
      const ez = Math.floor(rng() * (GZ - coreSize[2] + 1));
      exitPos = [GX - coreSize[0], 0, ez];
      exitDir = [1, 0, 0];
    }

    const exitDef: ExitDef = { pos: exitPos, size: coreSize, dir: exitDir };
    const occ = new Int8Array(GX * GY * GZ);
    const idxOf = (x: number, y: number, z: number): number => x + GX * (y + GY * z);

    const blocksList: BlockDef[] = [];
    let seq = 1;

    const liftY = difficulty === "hard" && GY >= 4 && rng() < 0.45 ? 2 : 1;
    const startX = Math.max(0, Math.min(GX - coreSize[0], exitPos[0] + (rng() < 0.5 ? -1 : 1)));
    const startZ = Math.max(0, Math.min(GZ - coreSize[2], exitPos[2] - 1));
    const corePos: Vec3 = [startX, liftY, startZ];

    blocksList.push({ id: "core", isCore: true, size: [...coreSize], pos: corePos, color: PALETTE.core });
    for (let dx = 0; dx < coreSize[0]; dx++) {
      for (let dy = 0; dy < coreSize[1]; dy++) {
        for (let dz = 0; dz < coreSize[2]; dz++) {
          occ[idxOf(corePos[0] + dx, corePos[1] + dy, corePos[2] + dz)] = 1;
        }
      }
    }

    for (let y = 0; y < liftY; y++) {
      blocksList.push({
        id: `g${seq++}`,
        isCore: false,
        size: [coreSize[0], 1, coreSize[2]],
        pos: [corePos[0], y, corePos[2]],
        color: y === 0 ? PALETTE.slate : PALETTE.ochre
      });
      for (let dx = 0; dx < coreSize[0]; dx++) {
        for (let dz = 0; dz < coreSize[2]; dz++) {
          occ[idxOf(corePos[0] + dx, y, corePos[2] + dz)] = 1;
        }
      }
    }

    const shapes: Vec3[] = [
      [1, 2, 1],
      [1, 1, 2],
      [2, 1, 1],
      [1, 1, 1]
    ];
    let placed = 0;
    // 只在地板铺一层会很快把地面占满（还要留出核心的通路），
    // 于是重力局长期是「几乎空的盒子」：空位 60%+、遮挡极少，连锁下落几乎不发生。
    // 这里允许在已有方块顶上继续叠：只要整块底面都有支撑，落成后就是稳定结构。
    const boxFree = (px: number, py: number, pz: number, shp: Vec3): boolean => {
      for (let dx = 0; dx < shp[0]; dx++)
        for (let dy = 0; dy < shp[1]; dy++)
          for (let dz = 0; dz < shp[2]; dz++) if (occ[idxOf(px + dx, py + dy, pz + dz)] !== 0) return false;
      return true;
    };
    const boxSupported = (px: number, py: number, pz: number, shp: Vec3): boolean => {
      if (py === 0) return true;
      for (let dx = 0; dx < shp[0]; dx++)
        for (let dz = 0; dz < shp[2]; dz++) if (occ[idxOf(px + dx, py - 1, pz + dz)] === 0) return false;
      return true;
    };
    for (let t = 0; t < 96 && placed < params.extra; t++) {
      const shp = shapes[Math.floor(rng() * shapes.length)];
      const px = Math.floor(rng() * (GX - shp[0] + 1));
      const pz = Math.floor(rng() * (GZ - shp[2] + 1));
      const maxY = GY - shp[1];
      const ys: number[] = [];
      for (let y = 0; y <= maxY; y++) {
        if (boxFree(px, y, pz, shp) && boxSupported(px, y, pz, shp)) ys.push(y);
      }
      if (ys.length === 0) continue;
      const py = ys[Math.floor(rng() * ys.length)];

      // 地板层还要留出至少 2 格空地，否则核心在底层无路可走。
      if (py === 0) {
        let floorFree = 0;
        for (let x = 0; x < GX; x++) {
          for (let z = 0; z < GZ; z++) {
            if (occ[idxOf(x, 0, z)] === 0) floorFree++;
          }
        }
        if (floorFree - shp[0] * shp[2] < 2) continue;
      }

      for (let dx = 0; dx < shp[0]; dx++) {
        for (let dy = 0; dy < shp[1]; dy++) {
          for (let dz = 0; dz < shp[2]; dz++) {
            occ[idxOf(px + dx, py + dy, pz + dz)] = 1;
          }
        }
      }
      const vol = shp[0] * shp[1] * shp[2];
      blocksList.push({
        id: `g${seq++}`,
        isCore: false,
        size: [...shp],
        pos: [px, py, pz],
        color: vol === 1 ? PALETTE.clay : shp[1] === 2 ? PALETTE.sage : PALETTE.slate
      });
      placed++;
    }

    const dirs: Vec3[] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1]
    ];
    const seenStates = new Set<bigint>([packBlocks(blocksList)]);
    const topSnapshots: Array<{ score: number; blocks: BlockDef[] }> = [];

    const scoreSnapshot = (blks: BlockDef[]): number => {
      const core = blks[0];
      const dist =
        Math.abs(core.pos[0] - exitPos[0]) +
        Math.abs(core.pos[1] - exitPos[1]) +
        Math.abs(core.pos[2] - exitPos[2]);
      let corridorBlockers = 0;
      for (let i = 1; i < blks.length; i++) {
        const b = blks[i];
        if (
          b.pos[0] < exitPos[0] + coreSize[0] &&
          b.pos[0] + b.size[0] > exitPos[0] &&
          b.pos[2] < exitPos[2] + coreSize[2] &&
          b.pos[2] + b.size[2] > exitPos[2]
        ) {
          corridorBlockers++;
        }
      }
      return dist * 3.0 + core.pos[1] * 4.5 + corridorBlockers * 2.2;
    };

    for (let step = 0; step < params.walkSteps; step++) {
      const candidates: WalkCandidate[] = [];
      for (let i = 0; i < blocksList.length; i++) {
        const b = blocksList[i];
        for (const dir of dirs) {
          const nx = b.pos[0] + dir[0];
          const ny = b.pos[1];
          const nz = b.pos[2] + dir[2];
          if (nx < 0 || nz < 0 || nx + b.size[0] > GX || nz + b.size[2] > GZ) continue;
          let blocked = false;
          for (let j = 0; j < blocksList.length; j++) {
            if (i === j) continue;
            const o = blocksList[j];
            if (
              nx < o.pos[0] + o.size[0] &&
              nx + b.size[0] > o.pos[0] &&
              ny < o.pos[1] + o.size[1] &&
              ny + b.size[1] > o.pos[1] &&
              nz < o.pos[2] + o.size[2] &&
              nz + b.size[2] > o.pos[2]
            ) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;

          if (ny > 0) {
            let supported = false;
            for (let j = 0; j < blocksList.length; j++) {
              if (i === j) continue;
              const o = blocksList[j];
              if (
                o.pos[1] + o.size[1] === ny &&
                nx < o.pos[0] + o.size[0] &&
                nx + b.size[0] > o.pos[0] &&
                nz < o.pos[2] + o.size[2] &&
                nz + b.size[2] > o.pos[2]
              ) {
                supported = true;
                break;
              }
            }
            if (!supported) continue;
          }

          let orphanAbove = false;
          const topY = b.pos[1] + b.size[1];
          for (let j = 0; j < blocksList.length; j++) {
            if (i === j) continue;
            const up = blocksList[j];
            if (up.pos[1] !== topY) continue;
            let stillSup = false;
            if (
              nx < up.pos[0] + up.size[0] &&
              nx + b.size[0] > up.pos[0] &&
              nz < up.pos[2] + up.size[2] &&
              nz + b.size[2] > up.pos[2]
            ) {
              stillSup = true;
            }
            for (let k = 0; k < blocksList.length && !stillSup; k++) {
              if (k === i || k === j) continue;
              const sup = blocksList[k];
              if (
                sup.pos[1] + sup.size[1] === topY &&
                sup.pos[0] < up.pos[0] + up.size[0] &&
                sup.pos[0] + sup.size[0] > up.pos[0] &&
                sup.pos[2] < up.pos[2] + up.size[2] &&
                sup.pos[2] + sup.size[2] > up.pos[2]
              ) {
                stillSup = true;
              }
            }
            if (!stillSup) {
              orphanAbove = true;
              break;
            }
          }
          if (orphanAbove) continue;

          // 必须与 seenStates 用同一套坐标：先算出沉降后的盘面再取 key。
          const oldPos = b.pos;
          b.pos = [nx, ny, nz];
          const trialBlocks = cloneBlocks(blocksList);
          settleGravity(trialBlocks);
          const nextKey = packBlocks(trialBlocks);
          b.pos = oldPos;

          const isNovel = !seenStates.has(nextKey);
          let weight = isNovel ? 2.5 : 0.4;
          if (i === 0) {
            const oldD =
              Math.abs(b.pos[0] - exitPos[0]) +
              Math.abs(b.pos[1] - exitPos[1]) +
              Math.abs(b.pos[2] - exitPos[2]);
            const newD = Math.abs(nx - exitPos[0]) + Math.abs(ny - exitPos[1]) + Math.abs(nz - exitPos[2]);
            if (newD > oldD) weight += 2.2;
          }
          candidates.push({ i, dir, nextKey, weight });
        }
      }

      if (candidates.length === 0) break;
      let sumW = 0;
      for (const c of candidates) sumW += c.weight;
      let r = rng() * sumW;
      let chosen = candidates[candidates.length - 1];
      for (const c of candidates) {
        r -= c.weight;
        if (r <= 0) {
          chosen = c;
          break;
        }
      }

      blocksList[chosen.i].pos[0] += chosen.dir[0];
      blocksList[chosen.i].pos[2] += chosen.dir[2];
      settleGravity(blocksList);
      seenStates.add(packBlocks(blocksList));

      const core = blocksList[0];
      if (!(core.pos[0] === exitPos[0] && core.pos[1] === exitPos[1] && core.pos[2] === exitPos[2])) {
        topSnapshots.push({
          score: scoreSnapshot(blocksList) + rng() * 1.5,
          blocks: cloneBlocks(blocksList)
        });
        topSnapshots.sort((a, b) => b.score - a.score);
        if (topSnapshots.length > 5) topSnapshots.length = 5;
      }
    }

    topSnapshots.push({ score: 0, blocks: cloneBlocks(blocksList) });

    // 同一 attempt 里的几个候选都解一遍，再按「最接近 targetPar」挑一个：
    // 之前是「第一个达到 minPar 的就收」，于是同一档位会忽而 4 步忽而 28 步。
    // hard 只解评分最高的 3 个：候选越难越容易撞预算，解 6 个会把时间拖到 10s+，
    // 而真正够难的往往就是评分最高的那几个。
    let bandLevel: Level | null = null;
    let bandGap = Number.POSITIVE_INFINITY;
    const solveLimit = difficulty === "hard" ? 3 : topSnapshots.length;
    // hard 的候选盘面状态空间太大，60k 的精确 BFS 常常搜不完 → 只剩软候选能解，
    // 兜底就掉回 6–8 步。这里改用加权 A*（与 classic medium/hard 同一策略）：
    // 返回的仍是真实可回放路径，只是 par 记上界、UI 标「参考」。
    const useAstar = difficulty === "hard";
    for (const snap of topSnapshots.slice(0, solveLimit)) {
      if (findOverlap(snap.blocks)) continue;
      const sol = solve(grid, snap.blocks, exitDef, {
        maxStates: Math.min(params.bfsCap, useAstar ? 60000 : 20000),
        levelId: "tmp",
        isGravity: true,
        noDeadline: true,
        bfsOnly: !useAstar,
        astarOnly: useAstar
      });
      if (!sol || sol.moves.length < 2) continue;

      const level: Level = {
        id: `rand_gravity_${difficulty}_${seed}`,
        isRandom: true,
        num: "🎲",
        seed,
        difficulty,
        grid,
        exit: exitDef,
        blocks: snap.blocks,
        precomputedPar: sol.moves.length,
        parIsExact: sol.exact
      };
      const par = sol.moves.length;
      if (par >= params.minPar && par <= params.maxPar) {
        const gap = Math.abs(par - params.targetPar);
        if (gap < bandGap) {
          bandGap = gap;
          bandLevel = level;
          // 已经贴近目标值就没必要再解剩下的候选（每次 BFS 都要几十万次扩展）
          if (gap <= 1) break;
        }
      } else if (par > bestPar) {
        bestPar = par;
        bestLevel = level;
      }
    }
    if (bandLevel) return bandLevel;
  }

  return bestLevel;
}

export function generateRandomLevel(mode: GameMode, difficulty: Difficulty, rawSeed?: string): Level | null {
  const seed = normalizeSeed(rawSeed);
  return mode === "gravity" ? generateGravityLevel(difficulty, seed) : generateClassicLevel(difficulty, seed);
}
