import type { Difficulty, GameMode, Level } from "../core/types";

export interface GenerateRequest {
  type: "generate";
  id: number;
  mode: GameMode;
  difficulty: Difficulty;
  seed?: string;
}

export interface GenerateResponse {
  type: "generated";
  id: number;
  level: Level | null;
  elapsedMs: number;
  error?: string;
}
