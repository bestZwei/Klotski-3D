import type { BlockDef, ExitDef, Move, SolveOptions, SolveResult, Vec3 } from "./types";
import { MAX_SOLVER_BLOCKS } from "./types";
import { DIRS_4, DIRS_6 } from "./physics";

/**
 * 状态池按需扩容：默认 185k（约 13MB），测试/离线校验可请求到 1M（约 72MB）。
 * 运行时 hint 使用默认值，避免移动端一次性占用过多内存。
 */
const MAX_POOL_STATES = 1_200_000;

/** 求解器可调参数：默认状态预算 / 默认墙钟预算 / A* 启发权重 */
const DEFAULT_MAX_STATES = 140_000;
const DEFAULT_TIME_BUDGET_MS = 200;
/** 加权 A* 的权重系数：>1 加速收敛（牺牲最优性），仅用于 exact=false 的兜底阶段 */
const ASTAR_WEIGHT = 1.65;
/** 启发函数系数：曼哈顿距离项 / 出口通道阻挡块计数项 */
const HEURISTIC_DIST_WEIGHT = 1.4;
const HEURISTIC_BLOCKER_WEIGHT = 0.6;
let poolCapacity = 0;
let poolStride = 0;

let ASTAR_POS_POOL = new Uint8Array(0);
let ASTAR_PARENT_POOL = new Int32Array(0);
let ASTAR_G_COST = new Uint16Array(0);
let ASTAR_MOVE_BLK = new Uint8Array(0);
let ASTAR_MOVE_DIR = new Uint8Array(0);
let ASTAR_MOVE_STEP = new Uint8Array(0);
const ASTAR_OCC_GRID = new Uint8Array(64);
const ASTAR_SETTLE_OCC = new Uint8Array(64);
const ASTAR_SORT_ORDER = new Uint8Array(MAX_SOLVER_BLOCKS);

let cachedSolKey = "";
let cachedSolResult: SolveResult | null = null;

function ensurePools(states: number, blocks: number): number {
  const cap = Math.max(1, Math.min(states, MAX_POOL_STATES));
  const stride = Math.max(1, blocks);
  // 状态池的步长就是本次的块数——下面所有下标都是 `state * n * 3`，
  // 所以按 cap × n 精确开池即可。固定乘 MAX_SOLVER_BLOCKS 会白占 3–4 倍内存，
  // 内置 8 块关卡也要吃满 32 倍步长，大搜索（如 c_04 的 100 万状态）直接掉出时间预算。
  if (cap <= poolCapacity && stride <= poolStride) return poolCapacity;
  poolCapacity = cap;
  poolStride = stride;
  ASTAR_POS_POOL = new Uint8Array(poolCapacity * poolStride * 3);
  ASTAR_PARENT_POOL = new Int32Array(cap);
  ASTAR_G_COST = new Uint16Array(cap);
  ASTAR_MOVE_BLK = new Uint8Array(cap);
  ASTAR_MOVE_DIR = new Uint8Array(cap);
  ASTAR_MOVE_STEP = new Uint8Array(cap);
  return poolCapacity;
}

function packPositionsToBigInt(poolOffset: number, n: number): bigint {
  let key = 0n;
  for (let i = 0; i < n; i++) {
    const base = poolOffset + i * 3;
    const packed12 =
      (ASTAR_POS_POOL[base] & 15) |
      ((ASTAR_POS_POOL[base + 1] & 15) << 4) |
      ((ASTAR_POS_POOL[base + 2] & 15) << 8);
    key |= BigInt(packed12) << BigInt(i * 12);
  }
  return key;
}

/**
 * 位压缩求解器：阶段 1 为严格无权 BFS（首次命中即全局最优），
 * 阶段 2 在时间/状态预算耗尽时回退到加权 A*（exact = false）。
 */
export function solve(
  gridSize: Vec3,
  blocksState: readonly BlockDef[],
  exitDef: ExitDef,
  options: SolveOptions = {}
): SolveResult | null {
  const n = blocksState.length;
  if (n === 0 || n > MAX_SOLVER_BLOCKS) return null;

  const maxStates = options.maxStates ?? DEFAULT_MAX_STATES;
  const stateCap = Math.min(maxStates, ensurePools(maxStates, n));
  const levelId = options.levelId ?? "tmp";
  const isGravity = options.isGravity ?? false;
  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
  const noDeadline = options.noDeadline ?? false;
  const bfsOnly = options.bfsOnly ?? false;
  const astarOnly = options.astarOnly ?? false;

  const coreIdx = blocksState.findIndex((b) => b.isCore);
  if (coreIdx < 0) return null;

  for (let i = 0; i < n; i++) {
    ASTAR_POS_POOL[i * 3] = blocksState[i].pos[0];
    ASTAR_POS_POOL[i * 3 + 1] = blocksState[i].pos[1];
    ASTAR_POS_POOL[i * 3 + 2] = blocksState[i].pos[2];
  }

  const startKey = packPositionsToBigInt(0, n);
  // 预算参数必须进缓存键：短预算超时缓存 null，长预算调用若命中会误判无解。
  const cacheTag = `${isGravity ? "G" : "C"}_${levelId}_${startKey.toString(36)}_${stateCap}_${timeBudgetMs}_${noDeadline ? 1 : 0}_${bfsOnly ? 1 : 0}_${astarOnly ? 1 : 0}`;
  if (levelId !== "tmp" && cacheTag === cachedSolKey) {
    return cachedSolResult;
  }

  const [GX, GY, GZ] = gridSize;
  const DIRS: readonly Vec3[] = isGravity ? DIRS_4 : DIRS_6;
  const maxSlideSteps = isGravity ? 1 : Math.max(GX, GY, GZ) - 1;

  const sxArr = new Uint8Array(n);
  const syArr = new Uint8Array(n);
  const szArr = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    sxArr[i] = blocksState[i].size[0];
    syArr[i] = blocksState[i].size[1];
    szArr[i] = blocksState[i].size[2];
  }

  // 同尺寸的非核心方块彼此等价：把它们的坐标排序后再编码，
  // 可把「交换两个同形块」产生的重复状态合并，显著压缩搜索空间。
  const groups: number[][] = [];
  const bySize = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (i === coreIdx) continue;
    const sig = `${sxArr[i]},${syArr[i]},${szArr[i]}`;
    const list = bySize.get(sig);
    if (list) list.push(i);
    else bySize.set(sig, [i]);
  }
  const grouped = new Set<number>();
  for (const list of bySize.values()) {
    if (list.length > 1) {
      groups.push(list);
      for (const i of list) grouped.add(i);
    }
  }
  const singles: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!grouped.has(i)) singles.push(i);
  }

  const canonicalKey = (off: number): bigint => {
    let key = 0n;
    let shift = 0;
    for (const group of groups) {
      const packed: number[] = [];
      for (const i of group) {
        packed.push(
          (ASTAR_POS_POOL[off + i * 3] & 15) |
            ((ASTAR_POS_POOL[off + i * 3 + 1] & 15) << 4) |
            ((ASTAR_POS_POOL[off + i * 3 + 2] & 15) << 8)
        );
      }
      packed.sort((a, b) => a - b);
      for (const v of packed) {
        key |= BigInt(v) << BigInt(shift);
        shift += 12;
      }
    }
    for (const i of singles) {
      const packed =
        (ASTAR_POS_POOL[off + i * 3] & 15) |
        ((ASTAR_POS_POOL[off + i * 3 + 1] & 15) << 4) |
        ((ASTAR_POS_POOL[off + i * 3 + 2] & 15) << 8);
      key |= BigInt(packed) << BigInt(shift);
      shift += 12;
    }
    return key;
  };

  const ex = exitDef.pos[0];
  const ey = exitDef.pos[1];
  const ez = exitDef.pos[2];
  if (
    ASTAR_POS_POOL[coreIdx * 3] === ex &&
    ASTAR_POS_POOL[coreIdx * 3 + 1] === ey &&
    ASTAR_POS_POOL[coreIdx * 3 + 2] === ez
  ) {
    const emptyRes: SolveResult = { moves: [], exact: true };
    if (levelId !== "tmp") {
      cachedSolKey = cacheTag;
      cachedSolResult = emptyRes;
    }
    return emptyRes;
  }

  const expandNeighbors = (
    curState: number,
    stateCountRef: { val: number },
    cap: number,
    bestGMap: Map<bigint, number>,
    onNewState: ((newIdx: number, nextOff: number, nextG: number) => void) | null
  ): Move[] | null => {
    const curOff = curState * n * 3;
    const curG = ASTAR_G_COST[curState];

    ASTAR_OCC_GRID.fill(0);
    for (let i = 0; i < n; i++) {
      const px = ASTAR_POS_POOL[curOff + i * 3];
      const py = ASTAR_POS_POOL[curOff + i * 3 + 1];
      const pz = ASTAR_POS_POOL[curOff + i * 3 + 2];
      const sx = sxArr[i];
      const sy = syArr[i];
      const sz = szArr[i];
      for (let dx = 0; dx < sx; dx++) {
        for (let dy = 0; dy < sy; dy++) {
          for (let dz = 0; dz < sz; dz++) {
            ASTAR_OCC_GRID[px + dx + GX * (py + dy + GY * (pz + dz))] = i + 1;
          }
        }
      }
    }

    for (let i = 0; i < n && stateCountRef.val < cap; i++) {
      const px = ASTAR_POS_POOL[curOff + i * 3];
      const py = ASTAR_POS_POOL[curOff + i * 3 + 1];
      const pz = ASTAR_POS_POOL[curOff + i * 3 + 2];
      const sx = sxArr[i];
      const sy = syArr[i];
      const sz = szArr[i];

      for (let d = 0; d < DIRS.length && stateCountRef.val < cap; d++) {
        const dir = DIRS[d];
        for (let step = 1; step <= maxSlideSteps; step++) {
          const nx = px + dir[0] * step;
          const ny = py + dir[1] * step;
          const nz = pz + dir[2] * step;
          if (nx < 0 || ny < 0 || nz < 0 || nx + sx > GX || ny + sy > GY || nz + sz > GZ) break;

          let blocked = false;
          for (let dx = 0; dx < sx && !blocked; dx++) {
            for (let dy = 0; dy < sy && !blocked; dy++) {
              for (let dz = 0; dz < sz && !blocked; dz++) {
                const idAt = ASTAR_OCC_GRID[nx + dx + GX * (ny + dy + GY * (nz + dz))];
                if (idAt !== 0 && idAt !== i + 1) blocked = true;
              }
            }
          }
          if (blocked) break;

          const nextOff = stateCountRef.val * n * 3;
          for (let k = 0; k < n * 3; k++) {
            ASTAR_POS_POOL[nextOff + k] = ASTAR_POS_POOL[curOff + k];
          }
          ASTAR_POS_POOL[nextOff + i * 3] = nx;
          ASTAR_POS_POOL[nextOff + i * 3 + 1] = ny;
          ASTAR_POS_POOL[nextOff + i * 3 + 2] = nz;

          if (isGravity) {
            for (let idx = 0; idx < n; idx++) ASTAR_SORT_ORDER[idx] = idx;
            for (let a = 1; a < n; a++) {
              const keyB = ASTAR_SORT_ORDER[a];
              const keyY = ASTAR_POS_POOL[nextOff + keyB * 3 + 1];
              let b = a - 1;
              while (b >= 0 && ASTAR_POS_POOL[nextOff + ASTAR_SORT_ORDER[b] * 3 + 1] > keyY) {
                ASTAR_SORT_ORDER[b + 1] = ASTAR_SORT_ORDER[b];
                b--;
              }
              ASTAR_SORT_ORDER[b + 1] = keyB;
            }
            ASTAR_SETTLE_OCC.fill(0);
            for (let sIdx = 0; sIdx < n; sIdx++) {
              const bId = ASTAR_SORT_ORDER[sIdx];
              const bpx = ASTAR_POS_POOL[nextOff + bId * 3];
              let bpy = ASTAR_POS_POOL[nextOff + bId * 3 + 1];
              const bpz = ASTAR_POS_POOL[nextOff + bId * 3 + 2];
              const bsx = sxArr[bId];
              const bsy = syArr[bId];
              const bsz = szArr[bId];
              while (bpy > 0) {
                let sup = false;
                for (let dx = 0; dx < bsx && !sup; dx++) {
                  for (let dz = 0; dz < bsz && !sup; dz++) {
                    if (ASTAR_SETTLE_OCC[bpx + dx + GX * (bpy - 1 + GY * (bpz + dz))] !== 0) sup = true;
                  }
                }
                if (sup) break;
                bpy--;
              }
              ASTAR_POS_POOL[nextOff + bId * 3 + 1] = bpy;
              for (let dx = 0; dx < bsx; dx++) {
                for (let dy = 0; dy < bsy; dy++) {
                  for (let dz = 0; dz < bsz; dz++) {
                    ASTAR_SETTLE_OCC[bpx + dx + GX * (bpy + dy + GY * (bpz + dz))] = bId + 1;
                  }
                }
              }
            }
          }

          const nextKey = canonicalKey(nextOff);
          const nextG = curG + 1;
          const prevBestG = bestGMap.get(nextKey);
          if (prevBestG === undefined || nextG < prevBestG) {
            const newIdx = stateCountRef.val;
            bestGMap.set(nextKey, nextG);
            ASTAR_PARENT_POOL[newIdx] = curState;
            ASTAR_G_COST[newIdx] = nextG;
            ASTAR_MOVE_BLK[newIdx] = i;
            ASTAR_MOVE_DIR[newIdx] = d;
            ASTAR_MOVE_STEP[newIdx] = step;
            stateCountRef.val++;

            if (
              ASTAR_POS_POOL[nextOff + coreIdx * 3] === ex &&
              ASTAR_POS_POOL[nextOff + coreIdx * 3 + 1] === ey &&
              ASTAR_POS_POOL[nextOff + coreIdx * 3 + 2] === ez
            ) {
              const path: Move[] = [];
              let trace = newIdx;
              while (ASTAR_PARENT_POOL[trace] !== -1) {
                path.push({
                  blockId: blocksState[ASTAR_MOVE_BLK[trace]].id,
                  dir: DIRS[ASTAR_MOVE_DIR[trace]],
                  steps: ASTAR_MOVE_STEP[trace]
                });
                trace = ASTAR_PARENT_POOL[trace];
              }
              return path.reverse();
            }

            if (onNewState) onNewState(newIdx, nextOff, nextG);
          }
        }
      }
    }
    return null;
  };

  // 阶段 1：严格无权 BFS
  // 阶段 2 会重置状态计数，BFS 无需为 A* 预留容量，直接用满池上限
  if (!astarOnly) {
    const bfsCap = stateCap;
    const bfsVisited = new Map<bigint, number>([[canonicalKey(0), 0]]);
    ASTAR_PARENT_POOL[0] = -1;
    ASTAR_G_COST[0] = 0;
    const bfsStateRef = { val: 1 };
    let head = 0;
    const bfsDeadline = noDeadline ? Number.POSITIVE_INFINITY : performance.now() + timeBudgetMs;

    while (head < bfsStateRef.val && bfsStateRef.val < bfsCap) {
      if (!noDeadline && (head & 255) === 0 && performance.now() > bfsDeadline) break;
      const foundPath = expandNeighbors(head++, bfsStateRef, bfsCap, bfsVisited, null);
      if (foundPath) {
        const res: SolveResult = { moves: foundPath, exact: true };
        if (levelId !== "tmp") {
          cachedSolKey = cacheTag;
          cachedSolResult = res;
        }
        return res;
      }
    }

    if (bfsOnly) {
      if (levelId !== "tmp") {
        cachedSolKey = cacheTag;
        cachedSolResult = null;
      }
      return null;
    }
  }

  // 阶段 2：时间熔断加权 A*
  const astarCap = stateCap;
  const bestGMap = new Map<bigint, number>([[canonicalKey(0), 0]]);
  ASTAR_PARENT_POOL[0] = -1;
  ASTAR_G_COST[0] = 0;
  const astarStateRef = { val: 1 };

  const calcHeuristic = (off: number): number => {
    const cx = ASTAR_POS_POOL[off + coreIdx * 3];
    const cy = ASTAR_POS_POOL[off + coreIdx * 3 + 1];
    const cz = ASTAR_POS_POOL[off + coreIdx * 3 + 2];
    const dist = Math.abs(cx - ex) + Math.abs(cy - ey) + Math.abs(cz - ez);
    let corridorBlockers = 0;
    const csx = sxArr[coreIdx];
    const csz = szArr[coreIdx];
    for (let i = 0; i < n; i++) {
      if (i === coreIdx) continue;
      const bx = ASTAR_POS_POOL[off + i * 3];
      const bz = ASTAR_POS_POOL[off + i * 3 + 2];
      if (bx < ex + csx && bx + sxArr[i] > ex && bz < ez + csz && bz + szArr[i] > ez) {
        corridorBlockers++;
      }
    }
    return dist * HEURISTIC_DIST_WEIGHT + corridorBlockers * HEURISTIC_BLOCKER_WEIGHT;
  };

  const heapIdx = new Int32Array(astarCap);
  const heapF = new Float32Array(astarCap);
  let heapLen = 0;
  const weightW = ASTAR_WEIGHT;

  const heapPush = (sIdx: number, fVal: number): void => {
    let pos = heapLen++;
    heapIdx[pos] = sIdx;
    heapF[pos] = fVal;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (heapF[parent] <= fVal) break;
      heapIdx[pos] = heapIdx[parent];
      heapF[pos] = heapF[parent];
      pos = parent;
    }
    heapIdx[pos] = sIdx;
    heapF[pos] = fVal;
  };

  const heapPop = (): number => {
    const topIdx = heapIdx[0];
    heapLen--;
    if (heapLen > 0) {
      const lastIdx = heapIdx[heapLen];
      const lastF = heapF[heapLen];
      let pos = 0;
      while (true) {
        let smallest = pos;
        const left = (pos << 1) + 1;
        const right = left + 1;
        if (left < heapLen && heapF[left] < lastF) smallest = left;
        if (right < heapLen && heapF[right] < (smallest === pos ? lastF : heapF[smallest])) smallest = right;
        if (smallest === pos) break;
        heapIdx[pos] = heapIdx[smallest];
        heapF[pos] = heapF[smallest];
        pos = smallest;
      }
      heapIdx[pos] = lastIdx;
      heapF[pos] = lastF;
    }
    return topIdx;
  };

  heapPush(0, weightW * calcHeuristic(0));
  const astarDeadline = noDeadline ? Number.POSITIVE_INFINITY : performance.now() + timeBudgetMs;
  let popCount = 0;

  while (heapLen > 0 && astarStateRef.val < astarCap) {
    if (!noDeadline && (++popCount & 255) === 0 && performance.now() > astarDeadline) break;
    const curState = heapPop();
    const curOff = curState * n * 3;
    const curG = ASTAR_G_COST[curState];

    const curKey = canonicalKey(curOff);
    if (curG > (bestGMap.get(curKey) ?? Number.POSITIVE_INFINITY)) continue;

    const foundPath = expandNeighbors(
      curState,
      astarStateRef,
      astarCap,
      bestGMap,
      (newIdx, nextOff, nextG) => {
        heapPush(newIdx, nextG + weightW * calcHeuristic(nextOff));
      }
    );

    if (foundPath) {
      const res: SolveResult = { moves: foundPath, exact: false };
      if (levelId !== "tmp") {
        cachedSolKey = cacheTag;
        cachedSolResult = res;
      }
      return res;
    }
  }

  if (levelId !== "tmp") {
    cachedSolKey = cacheTag;
    cachedSolResult = null;
  }
  return null;
}
