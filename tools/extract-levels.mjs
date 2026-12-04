import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

// 项目根目录（tools/ 的上一级），不依赖运行时 cwd
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const html = fs.readFileSync(path.join(ROOT, "Klotski-3D.html"), "utf8");
const main = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map((m) => m[1]).pop();

function extractBlock(decl, openChar, closeChar) {
  const start = main.indexOf(decl);
  if (start < 0) throw new Error(`not found: ${decl}`);
  const open = main.indexOf(openChar, start);
  let depth = 0;
  for (let i = open; i < main.length; i++) {
    if (main[i] === openChar) depth++;
    else if (main[i] === closeChar) {
      depth--;
      if (depth === 0) return main.slice(open, i + 1);
    }
  }
  throw new Error(`unbalanced: ${decl}`);
}

const paletteSrc = extractBlock("const PALETTE = {", "{", "}");
const PALETTE = vm.runInNewContext(`(${paletteSrc})`);

const classic = vm.runInNewContext(`(${extractBlock("const CLASSIC_LEVELS = [", "[", "]")})`, { PALETTE });
const gravity = vm.runInNewContext(`(${extractBlock("const GRAVITY_LEVELS = [", "[", "]")})`, { PALETTE });
const c01 = vm.runInNewContext(`(${extractBlock("const C01_PATH = [", "[", "]")})`);
const g01 = vm.runInNewContext(`(${extractBlock("const G01_PATH = [", "[", "]")})`);

const header = `// 由 tools/extract-levels.mjs 从 Klotski-3D.html 自动生成，请勿手改。
import type { BlockDef, Level, Move, Vec3 } from "./types";

`;

const body = [
  `export const PALETTE = ${JSON.stringify(PALETTE, null, 2)} as const;`,
  "",
  `export const CLASSIC_LEVELS = ${JSON.stringify(classic, null, 2)} as unknown as Level[];`,
  "",
  `export const GRAVITY_LEVELS = ${JSON.stringify(gravity, null, 2)} as unknown as Level[];`,
  "",
  `export const C01_PATH = ${JSON.stringify(c01, null, 2)} as unknown as Array<{ blockId: string; from: Vec3; dir: Vec3; steps: number }>;`,
  "",
  `export const G01_PATH = ${JSON.stringify(g01, null, 2)} as unknown as Array<{ blockId: string; from: Vec3; dir: Vec3; steps: number }>;`,
  "",
  `export type TutorialPath = Array<{ blockId: string; from: Vec3; dir: Vec3; steps: number }>;`,
  "",
  `export type { BlockDef, Level, Move };`,
  ""
].join("\n");

fs.writeFileSync(path.join(ROOT, "src/core/levels.generated.ts"), header + body);
console.log(
  `levels: classic=${classic.length} gravity=${gravity.length} c01=${c01.length} g01=${g01.length}`
);
