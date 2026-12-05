import { cloneBlocks, findOverlap, settleGravity } from "./physics";
import { PALETTE } from "./levels.generated";
import { solve } from "./solver";
import type { BlockDef, Difficulty, ExitDef, GameMode, Level, Vec3 } from "./types";

const SEED_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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
}

interface GravityParams {
  grids: Vec3[];
  extra: number;
  walkSteps: number;
  minPar: number;
  maxTry: number;
  bfsCap: number;
}

const CLASSIC_PARAMS: Record<Difficulty, ClassicParams> = {
  easy: { grids: [[3, 3, 3]], walkSteps: 28, minPar: 4, maxTry: 16 },
  medium: {
    grids: [
      [3, 3, 4],
      [4, 3, 3]
    ],
    walkSteps: 44,
    minPar: 6,
    maxTry: 20
  },
  hard: {
    grids: [
      [3, 3, 4],
      [4, 3, 3]
    ],
    walkSteps: 64,
    minPar: 8,
    maxTry: 12
  }
};

const GRAVITY_PARAMS: Record<Difficulty, GravityParams> = {
  easy: { grids: [[3, 3, 3]], extra: 3, walkSteps: 28, minPar: 4, maxTry: 12, bfsCap: 80000 },
  medium: {
    grids: [
      [3, 3, 4],
      [4, 3, 3]
    ],
    extra: 4,
    walkSteps: 40,
    minPar: 6,
    maxTry: 14,
    bfsCap: 120000
  },
  hard: {
    grids: [
      [4, 3, 3],
      [4, 3, 4]
    ],
    extra: 5,
    walkSteps: 54,
    minPar: 8,
    maxTry: 16,
    bfsCap: 150000
  }
};

interface WalkCandidate {
  i: number;
  dir: Vec3;
  nextKey: bigint;
  weight: number;
}

/** 经典模式：L 型口袋雕刻 + 状态去重反向漫步 + 精确解校准。 */
export function generateClassicLevel(difficulty: Difficulty, seed: string): Level | null {
  const params = CLASSIC_PARAMS[difficulty];
  let bestCandidate: Level | null = null;
  let bestScore = -1;

  for (let attempt = 0; attempt < params.maxTry; attempt++) {
    const rng = mulberry32(hashSeed(`classic:${difficulty}:${seed}#${attempt}`));
    const grid = [...params.grids[Math.floor(rng() * params.grids.length)]] as Vec3;
    const [GX, GY, GZ] = grid;

    const exitAxis = rng() < 0.72 ? "z" : "x";
    let coreSize: Vec3;
    let exitPos: Vec3;
    let exitDir: Vec3;
    if (exitAxis === "z") {
      coreSize = [2, 2, 1];
      const ex = rng() < 0.5 ? 0 : GX - 2;
      const ey = rng() < 0.5 ? 0 : GY - 2;
      exitPos = [ex, ey, GZ - 1];
      exitDir = [0, 0, 1];
    } else {
      coreSize = [1, 2, 2];
      const ey = rng() < 0.5 ? 0 : GY - 2;
      const ez = rng() < 0.5 ? 0 : GZ - 2;
      exitPos = [GX - 1, ey, ez];
      exitDir = [1, 0, 0];
    }

    const exitDef: ExitDef = { pos: exitPos, size: coreSize, dir: exitDir };
    const occ = new Int8Array(GX * GY * GZ);
    const idxOf = (x: number, y: number, z: number): number => x + GX * (y + GY * z);

    const blocksList: BlockDef[] = [
      { id: "core", isCore: true, size: [...coreSize], pos: [...exitPos], color: PALETTE.core }
    ];
    for (let dx = 0; dx < coreSize[0]; dx++) {
      for (let dy = 0; dy < coreSize[1]; dy++) {
        for (let dz = 0; dz < coreSize[2]; dz++) {
          occ[idxOf(exitPos[0] + dx, exitPos[1] + dy, exitPos[2] + dz)] = 1;
        }
      }
    }

    const perpDirs: Vec3[] = [];
    for (const dir of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1]
    ] as Vec3[]) {
      const nx = exitPos[0] + dir[0];
      const ny = exitPos[1] + dir[1];
      const nz = exitPos[2] + dir[2];
      if (
        nx >= 0 &&
        ny >= 0 &&
        nz >= 0 &&
        nx + coreSize[0] <= GX &&
        ny + coreSize[1] <= GY &&
        nz + coreSize[2] <= GZ
      ) {
        perpDirs.push(dir);
      }
    }
    const primaryAwayDir = perpDirs[Math.floor(rng() * perpDirs.length)];
    const awayCorePos: Vec3 = [
      exitPos[0] + primaryAwayDir[0],
      exitPos[1] + primaryAwayDir[1],
      exitPos[2] + primaryAwayDir[2]
    ];

    for (let dx = 0; dx < coreSize[0]; dx++) {
      for (let dy = 0; dy < coreSize[1]; dy++) {
        for (let dz = 0; dz < coreSize[2]; dz++) {
          const cx = awayCorePos[0] + dx;
          const cy = awayCorePos[1] + dy;
          const cz = awayCorePos[2] + dz;
          if (occ[idxOf(cx, cy, cz)] === 0) occ[idxOf(cx, cy, cz)] = -1;
        }
      }
    }

    const frontier: Vec3[] = [];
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
              nx >= 0 &&
              ny >= 0 &&
              nz >= 0 &&
              nx < GX &&
              ny < GY &&
              nz < GZ &&
              occ[idxOf(nx, ny, nz)] === 0
            ) {
              frontier.push([nx, ny, nz]);
            }
          }
        }
      }
    }
    for (let i = frontier.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [frontier[i], frontier[j]] = [frontier[j], frontier[i]];
    }
    const extraPocketCells = Math.min(frontier.length, difficulty === "easy" ? 3 : 2);
    for (let k = 0; k < extraPocketCells; k++) {
      const [fx, fy, fz] = frontier[k];
      occ[idxOf(fx, fy, fz)] = -1;
    }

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

    let seq = 1;
    let plateUsed = false;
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
      if (occ[idxOf(cx, cy, cz)] !== 0) continue;
      let chosenShp: Vec3 = [1, 1, 1];
      const shapePool =
        !plateUsed && difficulty !== "easy" && rng() < 0.35 ? [...plateShapes, ...smallShapes] : smallShapes;
      // Fisher-Yates：sort 的比较器必须是确定函数，用 rng 作比较器会随引擎排序实现变化。
      const shuffled = [...shapePool];
      for (let si = shuffled.length - 1; si > 0; si--) {
        const sj = Math.floor(rng() * (si + 1));
        [shuffled[si], shuffled[sj]] = [shuffled[sj], shuffled[si]];
      }

      for (const shp of shuffled) {
        if (cx + shp[0] > GX || cy + shp[1] > GY || cz + shp[2] > GZ) continue;
        let ok = true;
        for (let dx = 0; dx < shp[0] && ok; dx++) {
          for (let dy = 0; dy < shp[1] && ok; dy++) {
            for (let dz = 0; dz < shp[2] && ok; dz++) {
              if (occ[idxOf(cx + dx, cy + dy, cz + dz)] !== 0) ok = false;
            }
          }
        }
        if (ok) {
          chosenShp = shp;
          break;
        }
      }

      const vol = chosenShp[0] * chosenShp[1] * chosenShp[2];
      if (vol === 4) plateUsed = true;
      for (let dx = 0; dx < chosenShp[0]; dx++) {
        for (let dy = 0; dy < chosenShp[1]; dy++) {
          for (let dz = 0; dz < chosenShp[2]; dz++) {
            occ[idxOf(cx + dx, cy + dy, cz + dz)] = 1;
          }
        }
      }
      blocksList.push({
        id: `r${seq++}`,
        isCore: false,
        size: [...chosenShp],
        pos: [cx, cy, cz],
        color:
          vol === 1
            ? PALETTE.clay
            : vol === 4
              ? PALETTE.ochre
              : chosenShp[1] === 2
                ? PALETTE.sage
                : PALETTE.slate
      });
    }

    const allDirs: Vec3[] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1]
    ];
    const visitedKeys = new Set<bigint>([packBlocks(blocksList)]);
    let bestSnapshot: BlockDef[] | null = null;
    let bestSnapRank = -1;

    for (let step = 0; step < params.walkSteps; step++) {
      const candidates: WalkCandidate[] = [];
      for (let i = 0; i < blocksList.length; i++) {
        const b = blocksList[i];
        for (const dir of allDirs) {
          const nx = b.pos[0] + dir[0];
          const ny = b.pos[1] + dir[1];
          const nz = b.pos[2] + dir[2];
          if (nx < 0 || ny < 0 || nz < 0 || nx + b.size[0] > GX || ny + b.size[1] > GY || nz + b.size[2] > GZ)
            continue;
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

          const oldPos = b.pos;
          b.pos = [nx, ny, nz];
          const nextKey = packBlocks(blocksList);
          b.pos = oldPos;
          if (visitedKeys.has(nextKey)) continue;

          let weight = 1.0;
          if (i === 0) {
            const oldD =
              Math.abs(b.pos[0] - exitPos[0]) +
              Math.abs(b.pos[1] - exitPos[1]) +
              Math.abs(b.pos[2] - exitPos[2]);
            const newD = Math.abs(nx - exitPos[0]) + Math.abs(ny - exitPos[1]) + Math.abs(nz - exitPos[2]);
            if (newD > oldD) weight *= 3.5;
          } else {
            const entersExit =
              nx < exitPos[0] + coreSize[0] &&
              nx + b.size[0] > exitPos[0] &&
              ny < exitPos[1] + coreSize[1] &&
              ny + b.size[1] > exitPos[1] &&
              nz < exitPos[2] + coreSize[2] &&
              nz + b.size[2] > exitPos[2];
            if (entersExit) weight *= 2.5;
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
      const coreDist =
        Math.abs(core.pos[0] - exitPos[0]) +
        Math.abs(core.pos[1] - exitPos[1]) +
        Math.abs(core.pos[2] - exitPos[2]);
      if (coreDist > 0) {
        let exitBlockers = 0;
        for (let k = 1; k < blocksList.length; k++) {
          const o = blocksList[k];
          if (
            o.pos[0] < exitPos[0] + coreSize[0] &&
            o.pos[0] + o.size[0] > exitPos[0] &&
            o.pos[1] < exitPos[1] + coreSize[1] &&
            o.pos[1] + o.size[1] > exitPos[1] &&
            o.pos[2] < exitPos[2] + coreSize[2] &&
            o.pos[2] + o.size[2] > exitPos[2]
          ) {
            exitBlockers++;
          }
        }
        const rank = coreDist * 4 + exitBlockers * 3 + (step + 1) * 0.25;
        if (rank > bestSnapRank) {
          bestSnapRank = rank;
          bestSnapshot = cloneBlocks(blocksList);
        }
      }
    }

    if (!bestSnapshot) continue;
    if (findOverlap(bestSnapshot)) continue;

    const sol = solve(grid, bestSnapshot, exitDef, {
      maxStates: 40000,
      levelId: "tmp",
      isGravity: false,
      noDeadline: true,
      bfsOnly: true
    });
    if (!sol || !sol.exact || sol.moves.length < 1) continue;

    const level: Level = {
      id: `rand_classic_${difficulty}_${seed}`,
      isRandom: true,
      num: "🎲",
      seed,
      difficulty,
      grid,
      exit: exitDef,
      blocks: bestSnapshot,
      precomputedPar: sol.moves.length,
      parIsExact: true
    };
    if (sol.moves.length >= params.minPar) return level;
    if (sol.moves.length > bestScore) {
      bestScore = sol.moves.length;
      bestCandidate = level;
    }
  }

  return bestCandidate;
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
    for (let t = 0; t < 28 && placed < params.extra; t++) {
      const shp = shapes[Math.floor(rng() * shapes.length)];
      const px = Math.floor(rng() * (GX - shp[0] + 1));
      const pz = Math.floor(rng() * (GZ - shp[2] + 1));
      let fits = true;
      for (let dx = 0; dx < shp[0] && fits; dx++) {
        for (let dy = 0; dy < shp[1] && fits; dy++) {
          for (let dz = 0; dz < shp[2] && fits; dz++) {
            if (occ[idxOf(px + dx, dy, pz + dz)] !== 0) fits = false;
          }
        }
      }
      if (!fits) continue;
      let floorFree = 0;
      for (let x = 0; x < GX; x++) {
        for (let z = 0; z < GZ; z++) {
          if (occ[idxOf(x, 0, z)] === 0) floorFree++;
        }
      }
      if (floorFree - shp[0] * shp[2] < 4) continue;

      for (let dx = 0; dx < shp[0]; dx++) {
        for (let dy = 0; dy < shp[1]; dy++) {
          for (let dz = 0; dz < shp[2]; dz++) {
            occ[idxOf(px + dx, dy, pz + dz)] = 1;
          }
        }
      }
      const vol = shp[0] * shp[1] * shp[2];
      blocksList.push({
        id: `g${seq++}`,
        isCore: false,
        size: [...shp],
        pos: [px, 0, pz],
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
        if (topSnapshots.length > 3) topSnapshots.length = 3;
      }
    }

    topSnapshots.push({ score: 0, blocks: cloneBlocks(blocksList) });

    for (const snap of topSnapshots) {
      if (findOverlap(snap.blocks)) continue;
      const sol = solve(grid, snap.blocks, exitDef, {
        maxStates: Math.min(params.bfsCap, 60000),
        levelId: "tmp",
        isGravity: true,
        noDeadline: true,
        bfsOnly: true
      });
      if (!sol || !sol.exact || sol.moves.length < 2) continue;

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
        parIsExact: true
      };
      if (sol.moves.length >= params.minPar) return level;
      if (sol.moves.length > bestPar) {
        bestPar = sol.moves.length;
        bestLevel = level;
      }
    }
  }

  return bestLevel;
}

export function generateRandomLevel(mode: GameMode, difficulty: Difficulty, rawSeed?: string): Level | null {
  const seed = normalizeSeed(rawSeed);
  return mode === "gravity" ? generateGravityLevel(difficulty, seed) : generateClassicLevel(difficulty, seed);
}
