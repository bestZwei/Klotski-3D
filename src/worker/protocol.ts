import type { SolveStatus } from "../core/solver";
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
  /** 无解（exhausted）还是没搜完（budget）；只有前者才值得建议玩家撤销。 */
  status?: SolveStatus;
  elapsedMs: number;
  error?: string;
}

export type WorkerRequest = SolveRequest;
export type WorkerResponse = SolveResponse;
