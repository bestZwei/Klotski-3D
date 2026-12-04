import { defineConfig } from "vite";

export default defineConfig({
  // Worker 产物使用 IIFE，classic worker 兼容性最好（无 module worker 加载差异）
  worker: {
    format: "iife"
  },
  build: {
    target: "es2020",
    // 生产产物不发布 sourcemap（2MB+ 的 map 会显著拖慢构建与发布）；需要排查线上问题时可临时开启
    sourcemap: false
  }
});
