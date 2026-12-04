// 一次性脚本：设置面板文案与字体修正；完成后删除本文件。
import fs from "node:fs";

const edits = [
  {
    path: "src/ui/i18n.js",
    pairs: [
      [`diffEasy: "简单",`, `diffEasy: "随机 · 简单",`],
      [`diffMedium: "中等",`, `diffMedium: "随机 · 中等",`],
      [`diffHard: "困难",`, `diffHard: "随机 · 困难",`],
      [`diffEasy: "Easy",`, `diffEasy: "Random · Easy",`],
      [`diffMedium: "Medium",`, `diffMedium: "Random · Medium",`],
      [`diffHard: "Hard",`, `diffHard: "Random · Hard",`],
      [
        'randLevelTitle: (isGrav, diff, seed) => `${isGrav ? "重力" : "经典"}随机 · ${diff} #${seed}`,',
        'randLevelTitle: (isGrav, diff, seed) => `${isGrav ? "重力" : "经典"}随机 · ${diff.replace("随机 · ", "")} #${seed}`,'
      ],
      [
        'randLevelTitle: (isGrav, diff, seed) => `${isGrav ? "Gravity" : "Classic"} random · ${diff} #${seed}`,',
        'randLevelTitle: (isGrav, diff, seed) => `${isGrav ? "Gravity" : "Classic"} random · ${diff.replace("Random · ", "")} #${seed}`,'
      ],
      [
        `    helpItems: [
      ["移动方块", "拖拽 / 点绿影"],
      ["重力模式", "仅水平 1 格"],
      ["旋转 / 缩放视角", "拖空白 / 滚轮"],
      ["撤销 / 重置 / 提示", "Z / R / H"],
      ["切换方块", "[ / ]"],
      ["透视 / 复位视角", "X / 空格"],
      ["单格微调（经典）", "Shift + 方向键"],
      ["分层过滤", "1 – 5"]
    ],`,
        `    helpItems: [
      ["移动方块", "拖拽，或点击绿色预览块"],
      ["重力模式", "每步水平移动 1 格"],
      ["旋转 / 缩放视角", "拖动空白处 / 滚轮"],
      ["撤销 / 重置 / 提示", "Z / R / H"],
      ["切换选中方块", "[ / ]"],
      ["透视 / 复位视角", "X / 空格"],
      ["单格微调（经典）", "Shift + 方向键"],
      ["分层过滤", "1 – 5"]
    ],`
      ],
      [
        `    helpItems: [
      ["Move a block", "Drag / Click ghost"],
      ["Gravity mode", "1 cell horizontal"],
      ["Orbit / Zoom", "Drag empty / Scroll"],
      ["Undo / Reset / Hint", "Z / R / H"],
      ["Cycle blocks", "[ / ]"],
      ["X-Ray / Reset view", "X / Space"],
      ["Fine adjust (classic)", "Shift + Arrow"],`,
        `    helpItems: [
      ["Move a block", "Drag, or click the green preview"],
      ["Gravity mode", "1 horizontal cell per move"],
      ["Orbit / Zoom", "Drag empty space / Scroll"],
      ["Undo / Reset / Hint", "Z / R / H"],
      ["Cycle selected block", "[ / ]"],
      ["X-Ray / Reset view", "X / Space"],
      ["Fine adjust (classic)", "Shift + Arrow"],`
      ],
      [
        `    xray: "透视模式",`,
        `    xray: "透视模式",
    xrayOn: "已开启",
    xrayOff: "已关闭",
    seedPlaceholder: "种子码（如 73Y89Y）",`
      ],
      [
        `    xray: "X-Ray",`,
        `    xray: "X-Ray",
    xrayOn: "On",
    xrayOff: "Off",
    seedPlaceholder: "Seed (e.g. 73Y89Y)",`
      ]
    ]
  },
  {
    path: "src/legacy/game.js",
    pairs: [
      [
        `        btnXray.textContent = dict.xray;`,
        `        btnXray.textContent = xrayMode ? dict.xrayOn : dict.xrayOff;`
      ],
      [
        `        const seedInp = document.getElementById("seed-input");`,
        `        const seedInp = document.getElementById("seed-input");
        seedInp.placeholder = dict.seedPlaceholder;`
      ]
    ]
  },
  {
    path: "index.html",
    pairs: [
      [`placeholder="6位种子"`, `placeholder="种子码（如 73Y89Y）"`],
      [
        `letter-spacing: 0.12em;
      text-transform: uppercase;`,
        `letter-spacing: 0.05em;
      text-transform: uppercase;`
      ],
      [
        `.kbd-tag {
      flex-shrink: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 10.5px;`,
        `.kbd-tag {
      flex-shrink: 0;
      font-size: 11px;`
      ],
      [
        `text-align: center;
      letter-spacing: 0.6px;
      text-transform: uppercase;`,
        `text-align: center;
      text-transform: uppercase;`
      ]
    ]
  },
  {
    path: "Klotski-3D.html",
    pairs: [
      [`placeholder="6位种子"`, `placeholder="种子码（如 73Y89Y）"`],
      [`diffEasy: "简单",`, `diffEasy: "随机 · 简单",`],
      [`diffMedium: "中等",`, `diffMedium: "随机 · 中等",`],
      [`diffHard: "困难",`, `diffHard: "随机 · 困难",`],
      [`diffEasy: "Easy",`, `diffEasy: "Random · Easy",`],
      [`diffMedium: "Medium",`, `diffMedium: "Random · Medium",`],
      [`diffHard: "Hard",`, `diffHard: "Random · Hard",`]
    ]
  }
];

for (const { path: rel, pairs } of edits) {
  const p = new URL(`../${rel}`, import.meta.url);
  let text = fs.readFileSync(p, "utf8").replaceAll("\r\n", "\n");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${rel}: pattern not found: ${from.slice(0, 60)}...`);
    text = text.replace(from, to);
  }
  fs.writeFileSync(p, text);
  console.log(`${rel}: ${pairs.length} replacements`);
}
