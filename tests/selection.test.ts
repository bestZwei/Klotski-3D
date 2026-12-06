import { describe, expect, it } from "vitest";
import { nextRayBlockId } from "../src/ui/selection";

describe("nextRayBlockId", () => {
  it("没有命中时返回 null", () => {
    expect(nextRayBlockId([], null)).toBeNull();
    expect(nextRayBlockId([], "core")).toBeNull();
  });

  it("未选中命中列表中的块时，从最近的开始", () => {
    expect(nextRayBlockId(["shell", "middle", "core"], null)).toBe("shell");
    expect(nextRayBlockId(["shell", "middle", "core"], "other")).toBe("shell");
  });

  it("依次由外到内切换，到最里面绕回", () => {
    expect(nextRayBlockId(["shell", "middle", "core"], "shell")).toBe("middle");
    expect(nextRayBlockId(["shell", "middle", "core"], "middle")).toBe("core");
    expect(nextRayBlockId(["shell", "middle", "core"], "core")).toBe("shell");
  });

  it("只有一个命中时始终选中它", () => {
    expect(nextRayBlockId(["core"], null)).toBe("core");
    expect(nextRayBlockId(["core"], "core")).toBe("core");
  });
});
