import type { BlockDef, ExitDef, SolveOptions, SolveResult, Vec3 } from "../core/types";

export interface SolveRequest {
  type: "solve";
  id: number;
  grid: Vec3;
  blocks: BlockDef[];
  exit: ExitDef;
  options?: SolveOptions;
}

export interface SolveResponse {
  type: "solved";
  id: number;
  result: SolveResult | null;
  elapsedMs: number;
  error?: string;
}

export type WorkerRequest = SolveRequest;
export type WorkerResponse = SolveResponse;
