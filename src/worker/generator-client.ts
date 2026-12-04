import { generateRandomLevel } from "../core/generator";
import type { Difficulty, GameMode, Level } from "../core/types";
import type { GenerateRequest, GenerateResponse } from "./generator.protocol";

interface Pending {
  resolve: (level: Level | null) => void;
  reject: (err: unknown) => void;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function ensureWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === "undefined") return null;

  worker = new Worker(new URL("./generator.worker.ts", import.meta.url));
  worker.onmessage = (event: MessageEvent<GenerateResponse>) => {
    const msg = event.data;
    if (!msg || msg.type !== "generated") return;
    const slot = pending.get(msg.id);
    if (!slot) return;
    pending.delete(msg.id);
    slot.resolve(msg.level);
  };
  worker.onerror = (event) => {
    const err = new Error(event.message || "generator worker crashed");
    for (const slot of pending.values()) slot.reject(err);
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** 在 Worker 中生成随机关；无 Worker 环境退回同步生成。 */
export function generateAsync(
  mode: GameMode,
  difficulty: Difficulty,
  seed?: string
): Promise<Level | null> {
  const w = ensureWorker();
  if (!w) {
    return new Promise((resolve) => {
      setTimeout(() => resolve(generateRandomLevel(mode, difficulty, seed)), 0);
    });
  }

  const id = ++seq;
  const request: GenerateRequest = { type: "generate", id, mode, difficulty, seed };
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage(request);
  });
}

export function disposeGeneratorWorker(): void {
  worker?.terminate();
  worker = null;
  pending.clear();
}
