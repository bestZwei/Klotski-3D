import { getLastSolveStatus, solve, type SolveStatus } from "../core/solver";
import type { BlockDef, ExitDef, SolveOptions, SolveResult, Vec3 } from "../core/types";
import type { SolveRequest, SolveResponse } from "./protocol";

export interface SolveOutcome {
  result: SolveResult | null;
  status: SolveStatus;
}

interface Pending {
  resolve: (outcome: SolveOutcome) => void;
  reject: (err: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

// 求解本身有 timeBudgetMs；此处只兜底 worker 崩溃/消息丢失。
const SOLVE_TIMEOUT_MS = 15000;

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function ensureWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === "undefined") return null;

  worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<SolveResponse>) => {
    const msg = event.data;
    if (!msg || msg.type !== "solved") return;
    const slot = pending.get(msg.id);
    if (!slot) return;
    pending.delete(msg.id);
    clearTimeout(slot.timer);
    if (msg.error) slot.reject(new Error(msg.error));
    else slot.resolve({ result: msg.result, status: msg.status ?? (msg.result ? "solved" : "budget") });
  };
  worker.onerror = (event) => {
    const err = new Error(event.message || "solver worker crashed");
    for (const slot of pending.values()) {
      clearTimeout(slot.timer);
      slot.reject(err);
    }
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** 在 Worker 中求解；环境不支持 Worker 时退回同步求解（会阻塞，仅作兜底）。 */
export function solveAsync(
  grid: Vec3,
  blocks: readonly BlockDef[],
  exit: ExitDef,
  options: SolveOptions = {}
): Promise<SolveResult | null> {
  return solveAsyncDetailed(grid, blocks, exit, options).then((o) => o.result);
}

/** 同 solveAsync，但带回结束原因，供提示区分「无解」与「没搜完」。 */
export function solveAsyncDetailed(
  grid: Vec3,
  blocks: readonly BlockDef[],
  exit: ExitDef,
  options: SolveOptions = {}
): Promise<SolveOutcome> {
  const w = ensureWorker();
  if (!w) {
    return new Promise((resolve) => {
      setTimeout(() => {
        const result = solve(grid, blocks, exit, options);
        resolve({ result, status: result ? "solved" : getLastSolveStatus() });
      }, 0);
    });
  }

  const id = ++seq;
  const request: SolveRequest = {
    type: "solve",
    id,
    grid,
    // 只传可结构化克隆的纯数据：legacy 方块上可能挂着 Three.js mesh
    blocks: blocks.map((b) => ({
      id: b.id,
      pos: [...b.pos] as Vec3,
      size: [...b.size] as Vec3,
      isCore: Boolean(b.isCore),
      color: b.color
    })),
    exit,
    options
  };

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`solver timed out after ${SOLVE_TIMEOUT_MS}ms`));
    }, SOLVE_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    w.postMessage(request);
  });
}

export function disposeSolverWorker(): void {
  worker?.terminate();
  worker = null;
  for (const slot of pending.values()) clearTimeout(slot.timer);
  pending.clear();
}
