import { solve } from "../core/solver";
import type { SolveRequest, SolveResponse } from "./protocol";

interface WorkerScope {
  onmessage: ((event: MessageEvent<SolveRequest>) => void) | null;
  postMessage: (message: SolveResponse) => void;
}

const ctx = self as unknown as WorkerScope;

ctx.onmessage = (event: MessageEvent<SolveRequest>) => {
  const req = event.data;
  if (!req || req.type !== "solve") return;
  const started = performance.now();
  let result: SolveResponse["result"] = null;
  let error: string | undefined;
  try {
    result = solve(req.grid, req.blocks, req.exit, req.options);
  } catch (err) {
    error = String(err);
    console.error("[solver.worker] solve failed", err);
  }
  ctx.postMessage({
    type: "solved",
    id: req.id,
    result,
    elapsedMs: Math.round(performance.now() - started),
    error
  });
};
