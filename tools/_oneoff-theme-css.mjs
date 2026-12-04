// 一次性脚本：设置面板样式改造（表面色变量化、深色主题、分区节奏）后删除本文件。
import fs from "node:fs";

const p = new URL("../index.html", import.meta.url);
let css = fs.readFileSync(p, "utf8").replaceAll("\r\n", "\n");
const apply = (from, to) => {
  if (!css.includes(from)) throw new Error(`pattern not found: ${from.slice(0, 60)}...`);
  css = css.replace(from, to);
};

// ---------- 1. :root 新增表面色变量 + 深色主题 ----------
apply(
  `      --safe-left: env(safe-area-inset-left, 0px);
      --safe-right: env(safe-area-inset-right, 0px);
    }`,
  `      --safe-left: env(safe-area-inset-left, 0px);
      --safe-right: env(safe-area-inset-right, 0px);
      /* 可控表面色：深色主题只覆盖这些变量与背景渐变 */
      --surface: #ffffff;
      --surface-soft: rgba(255, 255, 255, 0.66);
      --surface-select: rgba(255, 255, 255, 0.78);
      --surface-warm: #fffcf6;
      --on-accent: #ffffff;
      --inset-highlight: rgba(255, 255, 255, 0.9);
      --track: rgba(120, 108, 94, 0.24);
    }

    /* 深色主题：棋盘为透明 canvas，纯 CSS 换肤即可生效 */
    [data-theme="dark"] {
      --bg-alabaster: #16130f;
      --bg-warm-stone: #221d18;
      --panel-bg: rgba(28, 24, 20, 0.92);
      --panel-bg-solid: #201c18;
      --panel-border: rgba(216, 200, 178, 0.16);
      --text-ink: #ece4d8;
      --text-sub: #a3968a;
      --terracotta: #e8917a;
      --terracotta-deep: #f2ab97;
      --sage: #6cb595;
      --amber: #eda04a;
      --surface: #2a241f;
      --surface-soft: rgba(42, 36, 31, 0.66);
      --surface-select: rgba(42, 36, 31, 0.78);
      --surface-warm: #2e2823;
      --on-accent: #201a15;
      --inset-highlight: rgba(255, 255, 255, 0.05);
      --track: rgba(216, 200, 178, 0.22);
    }

    [data-theme="dark"] body {
      background-image:
        radial-gradient(rgba(216, 200, 178, 0.1) 1px, transparent 1px),
        radial-gradient(circle at 50% 42%, #262019 0%, #16130f 58%, #100d0a 100%);
    }`
);

// ---------- 2. 硬编码浅色 → 变量 ----------
apply(
  `box-shadow: 0 10px 28px rgba(45, 36, 28, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9);`,
  `box-shadow: 0 10px 28px rgba(45, 36, 28, 0.08), inset 0 1px 0 var(--inset-highlight);`
);
apply(
  `.brand-icon {
      width: 24px;
      height: 24px;
      border-radius: 7px;
      background: var(--terracotta);
      color: #ffffff;`,
  `.brand-icon {
      width: 24px;
      height: 24px;
      border-radius: 7px;
      background: var(--terracotta);
      color: var(--on-accent);`
);
apply(
  `.mode-btn.active {
      background: #fffcf6;`,
  `.mode-btn.active {
      background: var(--surface-warm);`
);
apply(
  `color: var(--text-ink);
      background: rgba(255, 255, 255, 0.66);
      border: 1px solid rgba(120, 108, 94, 0.24);`,
  `color: var(--text-ink);
      background: var(--surface-soft);
      border: 1px solid rgba(120, 108, 94, 0.24);`
);
apply(
  `.ui-btn:hover:not(:disabled) {
      background: #ffffff;`,
  `.ui-btn:hover:not(:disabled) {
      background: var(--surface);`
);
apply(
  `.ui-btn.active {
      background: var(--text-ink);
      color: #fffcf6;`,
  `.ui-btn.active {
      background: var(--text-ink);
      color: var(--on-accent);`
);
apply(
  `.ui-btn.terracotta:hover:not(:disabled) {
      background: var(--terracotta);
      color: #ffffff;`,
  `.ui-btn.terracotta:hover:not(:disabled) {
      background: var(--terracotta);
      color: var(--on-accent);`
);
apply(`background-color: rgba(255, 255, 255, 0.78);`, `background-color: var(--surface-select);`);
apply(
  `box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 1px 2px rgba(44, 39, 35, 0.04);`,
  `box-shadow: inset 0 1px 0 var(--inset-highlight), 0 1px 2px rgba(44, 39, 35, 0.04);`
);
apply(
  `.ui-select:hover:not(:disabled) {
      background-color: #ffffff;`,
  `.ui-select:hover:not(:disabled) {
      background-color: var(--surface);`
);
apply(
  `box-shadow: inset 0 1px 0 #ffffff, 0 3px 8px rgba(44, 39, 35, 0.08);`,
  `box-shadow: inset 0 1px 0 var(--inset-highlight), 0 3px 8px rgba(44, 39, 35, 0.08);`
);
apply(
  `.ui-select:focus-visible {
      background-color: #ffffff;`,
  `.ui-select:focus-visible {
      background-color: var(--surface);`
);
apply(
  `.ui-select option {
      background: #fffcf6;`,
  `.ui-select option {
      background: var(--surface-warm);`
);
apply(
  `color: var(--text-ink);
      background: rgba(255, 255, 255, 0.72);
      border: 1px solid rgba(120, 108, 94, 0.24);`,
  `color: var(--text-ink);
      background: var(--surface-select);
      border: 1px solid rgba(120, 108, 94, 0.24);`
);
apply(
  `.seed-input:focus {
      background: #ffffff;`,
  `.seed-input:focus {
      background: var(--surface);`
);
apply(
  `.kbd-tag {
      flex-shrink: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 5px;
      background: #ffffff;`,
  `.kbd-tag {
      flex-shrink: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 5px;
      background: var(--surface);`
);
apply(
  `background: var(--terracotta);
      border: 1px solid #fffcf6;`,
  `background: var(--terracotta);
      border: 1px solid var(--surface-warm);`
);
apply(
  `.toggle-btn.active {
      background: #fffcf6;`,
  `.toggle-btn.active {
      background: var(--surface-warm);`
);
apply(
  `background: var(--terracotta);
      border: 2px solid #fffcf6;
      box-shadow: 0 2px 5px rgba(44, 39, 35, 0.25);
      cursor: grab;
    }

    input[type="range"]::-moz-range-track`,
  `background: var(--terracotta);
      border: 2px solid var(--surface-warm);
      box-shadow: 0 2px 5px rgba(44, 39, 35, 0.25);
      cursor: grab;
    }

    input[type="range"]::-moz-range-track`
);
apply(
  `background: var(--terracotta);
      border: 2px solid #fffcf6;
      box-shadow: 0 2px 5px rgba(44, 39, 35, 0.25);
      cursor: grab;
    }

    /* 通关结算弹窗 */`,
  `background: var(--terracotta);
      border: 2px solid var(--surface-warm);
      box-shadow: 0 2px 5px rgba(44, 39, 35, 0.25);
      cursor: grab;
    }

    /* 通关结算弹窗 */`
);
apply(
  `border-radius: 11px;
      border: none;
      font-size: 13.5px;
      font-weight: 600;
      color: #ffffff;`,
  `border-radius: 11px;
      border: none;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--on-accent);`
);
// 滑杆轨道
apply(
  `border-radius: 99px;
      background: rgba(120, 108, 94, 0.24);
      outline: none;`,
  `border-radius: 99px;
      background: var(--track);
      outline: none;`
);
apply(
  `input[type="range"]::-moz-range-track {
      height: 5px;
      border-radius: 99px;
      background: rgba(120, 108, 94, 0.24);
    }`,
  `input[type="range"]::-moz-range-track {
      height: 5px;
      border-radius: 99px;
      background: var(--track);
    }`
);

// ---------- 3. 分区节奏 + 关于区样式 ----------
apply(
  `    #sec-level .settings-row .seed-input {`,
  `    /* 分区节奏：分隔线 + 统一间距 */
    .settings-section + .settings-section {
      margin-top: 15px;
      padding-top: 14px;
      border-top: 1px solid var(--panel-border);
    }

    .about-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      color: var(--text-sub);
    }
    .about-row a {
      color: var(--terracotta-deep);
      text-decoration: none;
      font-weight: 600;
    }
    .about-row a:hover { text-decoration: underline; }

    #sec-level .settings-row .seed-input {`
);

fs.writeFileSync(p, css);
console.log("theme CSS applied");
