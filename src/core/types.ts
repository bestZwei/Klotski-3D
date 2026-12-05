/** 三维坐标，分别对应网格的 x / y / z 轴。 */
export type Vec3 = [number, number, number];

export type Difficulty = "easy" | "medium" | "hard";
export type GameMode = "classic" | "gravity";

export interface BlockDef {
  id: string;
  size: Vec3;
  pos: Vec3;
  /** 0xRRGGBB，纯逻辑层不关心渲染，但保留以便关卡数据直接复用。 */
  color: number;
  isCore?: boolean;
}

export interface ExitDef {
  pos: Vec3;
  size: Vec3;
  dir: Vec3;
}

export interface Level {
  id: string;
  num?: string;
  title?: string;
  seed?: string;
  difficulty?: Difficulty;
  tutorialType?: "c01" | "g01";
  isRandom?: boolean;
  grid: Vec3;
  exit: ExitDef;
  blocks: BlockDef[];
  precomputedPar: number;
  /** false 表示 par 只是上界；生成器现已只产出精确解。 */
  parIsExact?: boolean;
}

export interface Move {
  blockId: string;
  dir: Vec3;
  steps: number;
}

export interface SolveResult {
  moves: Move[];
  exact: boolean;
}

export interface SolveOptions {
  maxStates?: number;
  levelId?: string;
  isGravity?: boolean;
  timeBudgetMs?: number;
  /** true 时完全按 maxStates 截断，不做墙钟熔断（生成器用它保证确定性）。 */
  noDeadline?: boolean;
  /** true 时只跑精确 BFS，触顶即返回 null，不回退加权 A*（生成器校准用）。 */
  bfsOnly?: boolean;
  /** true 时跳过 BFS，直接跑加权 A*；用于深盘面快速拿可行解，结果 exact=false。 */
  astarOnly?: boolean;
}

export const MAX_SOLVER_BLOCKS = 24;
