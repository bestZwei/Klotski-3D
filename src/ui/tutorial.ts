/**
 * 教学路径比对：从 legacy/game.js 抽出来的纯逻辑。
 *
 * 之前这段判断埋在 DOM 与全局状态里，没有任何测试；而它一旦出错，
 * 新手会在「提示第 2 步、按方向键却移动上一块」的情况下静默脱离教学。
 */

export interface TutorialStep {
  blockId: string;
  dir: readonly number[];
  steps: number;
}

export interface TutorialAction {
  blockId: string;
  dir: readonly number[];
  steps: number;
}

export type TutorialProgress =
  /** 当前关卡没有教学路径。 */
  | { kind: "missing" }
  /** 已走完全部教学步骤。 */
  | { kind: "complete" }
  /** 已执行的动作与路径前缀不一致，教学应退出。 */
  | { kind: "offtrack" }
  /** 仍在路径上，返回下一步。 */
  | { kind: "next"; index: number; step: TutorialStep };

/**
 * 逐条比对已执行动作与教学路径：
 * - 必须与路径**前缀**完全一致（块、方向、步数都相同）；
 * - 不允许「移动别的块」或「绕路回原位」被当成前进；
 * - 走完整条路径即 complete。
 */
export function matchTutorialProgress(
  trace: readonly TutorialAction[],
  path: readonly TutorialStep[] | null | undefined
): TutorialProgress {
  if (!path || path.length === 0) return { kind: "missing" };

  const index = trace.length;
  // 先校验已执行动作与路径前缀是否一致，再判断是否走完。
  // 反过来会在「动作数刚好等于路径长度、但内容不对」时直接判完成——绕路三步也算通关。
  const checked = Math.min(index, path.length);
  for (let i = 0; i < checked; i++) {
    const got = trace[i];
    const exp = path[i];
    if (!got || got.blockId !== exp.blockId || got.steps !== exp.steps) return { kind: "offtrack" };
    const d = got.dir;
    const e = exp.dir;
    if (!d || d.length < 3 || d[0] !== e[0] || d[1] !== e[1] || d[2] !== e[2]) {
      return { kind: "offtrack" };
    }
  }

  if (index >= path.length) return { kind: "complete" };

  return { kind: "next", index, step: path[index] };
}
