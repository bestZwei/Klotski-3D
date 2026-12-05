import { generateRandomLevel } from "../core/generator";
import type { GenerateRequest, GenerateResponse } from "./generator.protocol";

interface WorkerScope {
  onmessage: ((event: MessageEvent<GenerateRequest>) => void) | null;
  postMessage: (message: GenerateResponse) => void;
}

const ctx = self as unknown as WorkerScope;

ctx.onmessage = (event: MessageEvent<GenerateRequest>) => {
  const req = event.data;
  if (!req || req.type !== "generate") return;
  const started = performance.now();
  let level: GenerateResponse["level"] = null;
  let error: string | undefined;
  try {
    level = generateRandomLevel(req.mode, req.difficulty, req.seed);
  } catch (err) {
    error = String(err);
    console.error("[generator.worker] generate failed", err);
  }
  ctx.postMessage({
    type: "generated",
    id: req.id,
    level,
    elapsedMs: Math.round(performance.now() - started),
    error
  });
};
