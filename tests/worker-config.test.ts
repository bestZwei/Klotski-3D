import { describe, expect, it } from "vitest";
import viteConfig from "../vite.config.ts?raw";
import generatorClient from "../src/worker/generator-client.ts?raw";
import solverClient from "../src/worker/solver-client.ts?raw";

/**
 * 回归守卫：dev 下 Vite 直接提供带 import 的 worker 模块文件。
 * 若 worker.format 退回 classic（iife）或 Worker 构造漏掉 { type: "module" }，
 * classic worker 会把 ESM import 当普通脚本解析，报
 * "Cannot use import statement outside a module"，随机关和提示同时失效。
 * 生产构建会把 worker 真打包成 IIFE，所以这个问题只在 dev 暴露。
 */
describe("worker module format", () => {
  it("Vite 配置使用 ESM worker", () => {
    expect(viteConfig).toMatch(/worker:\s*\{[^}]*format:\s*"es"/s);
  });

  it.each([
    ["generator-client.ts", generatorClient],
    ["solver-client.ts", solverClient]
  ])("%s 以 module worker 加载", (_file, source) => {
    expect(source).toMatch(/new Worker\([\s\S]*?\{ type: "module" \}\)/);
  });
});
