import { defineConfig } from "vite";

export default defineConfig({
  // Worker 必须走 ESM：dev 下 Vite 直接提供带 import 的模块文件，
  // classic worker（iife）会把这些 import 当普通脚本解析，报
  // "Cannot use import statement outside a module"；生产构建同样产出 ESM chunk。
  worker: {
    format: "es"
  },
  build: {
    target: "es2020",
    // 生产产物不发布 sourcemap（2MB+ 的 map 会显著拖慢构建与发布）；需要排查线上问题时可临时开启
    sourcemap: false
  }
});
