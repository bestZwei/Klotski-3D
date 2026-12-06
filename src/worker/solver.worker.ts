import { solveDetailed } from "../core/solver";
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
  let status: SolveResponse["status"];
  let error: string | undefined;
  try {
    const solved = solveDetailed(req.grid, req.blocks, req.exit, req.options);
    result = solved.result;
    status = solved.status;
  } catch (err) {
    error = String(err);
    console.error("[solver.worker] solve failed", err);
  }
  ctx.postMessage({
    type: "solved",
    id: req.id,
    result,
    status,
    elapsedMs: Math.round(performance.now() - started),
    error
  });
};
