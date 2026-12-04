// 过渡期入口：先让 Vite 接管依赖与构建，UI 仍由 legacy 模块驱动。
// 后续步骤会把渲染、输入、UI 从 legacy 中逐块迁到 src/render 与 src/ui。
import "./legacy/game.js";
