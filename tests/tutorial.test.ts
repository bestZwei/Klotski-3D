import { describe, expect, it } from "vitest";
import { matchTutorialProgress, type TutorialAction, type TutorialStep } from "../src/ui/tutorial";
import { C01_PATH } from "../src/core/levels.generated";

const step = (blockId: string, dir: number[], steps: number): TutorialStep => ({ blockId, dir, steps });
const act = (blockId: string, dir: number[], steps: number): TutorialAction => ({ blockId, dir, steps });

const PATH: TutorialStep[] = [step("a", [0, 0, 1], 1), step("a", [-1, 0, 0], 2), step("core", [1, 0, 0], 1)];

describe("matchTutorialProgress", () => {
  it("空轨迹返回第一步", () => {
    const p = matchTutorialProgress([], PATH);
    expect(p).toEqual({ kind: "next", index: 0, step: PATH[0] });
  });

  it("正确前缀推进到下一步，并返回正确的块", () => {
    const p = matchTutorialProgress([act("a", [0, 0, 1], 1), act("a", [-1, 0, 0], 2)], PATH);
    expect(p.kind).toBe("next");
    if (p.kind === "next") {
      expect(p.index).toBe(2);
      expect(p.step.blockId).toBe("core");
    }
  });

  it("移动了错误的块 → offtrack", () => {
    expect(matchTutorialProgress([act("b", [0, 0, 1], 1)], PATH).kind).toBe("offtrack");
  });

  it("方向或步数不一致 → offtrack", () => {
    expect(matchTutorialProgress([act("a", [0, 0, -1], 1)], PATH).kind).toBe("offtrack");
    expect(matchTutorialProgress([act("a", [0, 0, 1], 2)], PATH).kind).toBe("offtrack");
  });

  it("中途绕路后回到正确位置也算脱轨（前缀必须完全一致）", () => {
    const trace = [act("a", [0, 0, 1], 1), act("a", [0, 0, -1], 1), act("a", [0, 0, 1], 1)];
    expect(matchTutorialProgress(trace, PATH).kind).toBe("offtrack");
  });

  it("走完整条路径 → complete", () => {
    expect(
      matchTutorialProgress(
        PATH.map((s) => act(s.blockId, [...s.dir], s.steps)),
        PATH
      ).kind
    ).toBe("complete");
  });

  it("没有教学路径 → missing", () => {
    expect(matchTutorialProgress([], null).kind).toBe("missing");
    expect(matchTutorialProgress([], []).kind).toBe("missing");
  });

  it("内置教学关：第 3 步应提示 core（选中态必须跟着它走）", () => {
    const firstTwo = C01_PATH.slice(0, 2).map((s) => act(s.blockId, [...s.dir], s.steps));
    const p = matchTutorialProgress(firstTwo, C01_PATH);
    expect(p.kind).toBe("next");
    if (p.kind === "next") expect(p.step.blockId).toBe("core");
  });
});
