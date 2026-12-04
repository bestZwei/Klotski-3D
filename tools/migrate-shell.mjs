import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// 项目根目录（tools/ 的上一级），不依赖运行时 cwd
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const src = path.join(ROOT, "Klotski-3D.html");
const html = fs.readFileSync(src, "utf8");

const scriptOpen = html.indexOf("<script>\n", html.indexOf("OrbitControls.js"));
const scriptClose = html.indexOf("</script>", scriptOpen);
if (scriptOpen < 0 || scriptClose < 0) throw new Error("inline game script not found");

const legacy = html.slice(scriptOpen + "<script>\n".length, scriptClose);

const header = `// 由 tools/migrate-shell.mjs 从 Klotski-3D.html 抽取的过渡期 UI 模块。
// 目标：先让 Vite 接管入口与依赖，再逐步把求解/生成/渲染拆到 src 下的模块。
import * as ThreeModule from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const THREE = { ...ThreeModule, OrbitControls };

`;

fs.mkdirSync(path.join(ROOT, "src/legacy"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "src/legacy/game.js"), header + legacy);

const shell = html
  .replace(
    /  <script src="https:\/\/cdnjs\.cloudflare\.com[^"]*"><\/script>\s*/,
    ""
  )
  .replace(
    /  <script src="https:\/\/cdn\.jsdelivr\.net[^"]*"><\/script>\s*/,
    ""
  )
  .replace(
    /  <script>[\s\S]*?<\/script>\s*<\/body>/,
    '  <script type="module" src="/src/main.ts"></script>\n</body>'
  );

fs.writeFileSync(path.join(ROOT, "index.html"), shell);
console.log(`legacy lines=${legacy.split("\n").length} shell bytes=${shell.length}`);
