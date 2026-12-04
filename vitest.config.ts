import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 120_000,
    // 求解器状态池较大，单进程顺序执行避免多 worker 重复分配内存
    pool: "forks",
    poolOptions: { forks: { singleFork: true } }
  }
});
