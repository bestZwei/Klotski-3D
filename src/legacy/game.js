// 由 tools/migrate-shell.mjs 从 Klotski-3D.html 抽取的过渡期 UI 模块。
// 目标：先让 Vite 接管入口与依赖，再逐步把求解/生成/渲染拆到 src 下的模块。
import * as ThreeModule from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { normalizeSeed } from "../core/generator";
import { solve as solveCore } from "../core/solver";
import { solveAsync } from "../worker/solver-client";
import { generateAsync } from "../worker/generator-client";

const THREE = { ...ThreeModule, OrbitControls };

    /**
     * ============================================================================
     * 1. 安全存储、难度白名单校验与中英双语国际化词典
     * ============================================================================
     */
    const STORAGE_KEY_PREFIX = "klotski3d_v7_";
    const memoryStorage = new Map();

    function safeGet(key, fallback = null) {
      try {
        const v = window.localStorage.getItem(key);
        return v !== null ? v : (memoryStorage.has(key) ? memoryStorage.get(key) : fallback);
      } catch (_) {
        return memoryStorage.has(key) ? memoryStorage.get(key) : fallback;
      }
    }

    function safeSet(key, value) {
      const str = String(value);
      memoryStorage.set(key, str);
      try {
        window.localStorage.setItem(key, str);
      } catch (_) {}
    }

    const I18N = {
      zh: {
        docTitle: "3D 华容道 · Low Poly 空间解谜",
        appTitle: "3D 华容道",
        langBtn: "EN",
        ariaLang: "切换为英文",
        ariaModeGroup: "游戏模式选择",
        ariaLevelSelect: "选择关卡",
        ariaDiffSelect: "选择随机关卡难度",
        ariaSeedInput: "输入6位种子码",
        ariaCopySeed: "复制当前种子码",
        ariaRandomBtn: "生成随机新局",
        ariaUndo: "撤销上一步",
        ariaHint: "获取最优下一步提示",
        ariaReset: "重置当前关卡",
        ariaSound: "切换音效开关",
        ariaHelp: "打开空间操控指南",
        ariaHelpDialog: "空间操控与快捷键指南",
        ariaCloseHelp: "关闭操作指南",
        ariaExplodeSlider: "调整建筑爆炸拆解比例",
        ariaExplodeReset: "复位建筑拆解视图",
        ariaXray: "切换X光透视模式",
        ariaSettings: "打开设置面板",
        settings: "设置",
        closeSettings: "关闭设置",
        secLevel: "关卡",
        secView: "视图",
        secPrefs: "偏好",
        secHelp: "帮助与快捷键",
        modeClassic: "经典模式",
        modeGravity: "重力模式",
        diffEasy: "简单",
        diffMedium: "中等",
        diffHard: "困难",
        seedPlaceholder: "6位种子",
        randomBtn: "随机新局",
        lblMoves: "步数",
        lblParExact: "最优",
        lblParApprox: "参考",
        lblBest: "记录",
        lblTime: "用时",
        undo: "撤销",
        hint: "提示",
        reset: "重置",
        sound: "音效",
        help: "帮助",
        pillClassic: "6 向自由",
        pillGravity: "水平 + 下落",
        defaultTipClassic: "拖动方块到落点，或点击绿色虚影；一次滑动计 1 步。把赤陶核心移出金色出口。",
        defaultTipGravity: "每步水平移动 1 格。抽走下方支撑，上方方块会自动下落。",
        defaultTipClassicShort: "拖到落点或点绿影，1 步到底；把核心移出出口",
        defaultTipGravityShort: "每步水平 1 格，抽走支撑即下落",
        helpTitle: "操作与快捷键",
        helpItems: [
          ["移动方块", "拖拽 / 点绿影"],
          ["重力模式", "仅水平 1 格"],
          ["旋转 / 缩放视角", "拖空白 / 滚轮"],
          ["撤销 / 重置 / 提示", "Z / R / H"],
          ["切换方块", "[ / ]"],
          ["透视 / 复位视角", "X / 空格"],
          ["单格微调（经典）", "Shift + 方向键"],
          ["分层过滤", "1 – 5"]
        ],
        lblView: "视角",
        viewIso: "等轴",
        viewFront: "正视",
        viewSide: "侧视",
        viewTop: "俯视",
        viewBottom: "仰视",
        lblExplode: "拆解",
        lblLayer: "分层",
        layerAll: "全部",
        xray: "透视模式",
        winTitle: "赤陶核心脱困！",
        winDesc: "赤陶核心已穿过金色出口。",
        winSeedLabel: "本局种子",
        copySeed: "复制种子",
        copiedSeed: "✓ 已复制",
        winMoves: "步数",
        winParExact: "最优",
        winParApprox: "参考",
        winTime: "用时",
        stepUnit: " 步",
        replay: "再来一局",
        nextLevel: "下一关",
        generating: "正在生成有解残局…",
        genSuccess: (isGrav, seed, ms, par, exact) =>
          `已生成有解${isGrav ? "重力" : "经典"}局 #${seed} · ${exact ? "最优" : "参考"} ${par} 步`,
        genFail: "生成失败，请重试或更换种子",
        loadedRandom: (isGrav, seed, par, exact) =>
          `已载入${isGrav ? "重力" : "经典"}随机局 #${seed} · ${exact ? "最优" : "参考"} ${par || "--"} 步`,
        warnGravVertical: "重力模式只能水平移动，先抽走下方支撑",
        warnBlocked: "该方块被完全卡住，先移开周围方块",
        gravDropCore: "重力下落：核心已下沉",
        gravDropOthers: (cnt) => `重力下落：${cnt} 个方块下沉`,
        hintFound: (steps, exact) =>
          `提示：${exact ? "最优还需" : "参考约需"} ${steps} 步，橙色为落点`,
        hintDeep: "搜索太深，先撤销几步再试",
        selectedBlock: (name) => `已选中 ${name} · 方向键移动`,
        copiedToast: (seed) => `已复制种子 #${seed}`,
        randLevelTitle: (isGrav, diff, seed) => `${isGrav ? "重力" : "经典"}随机 · ${diff} #${seed}`,
        tutStepMsg: (modeLabel, stepIdx, total, blockName, dirText, steps) =>
          `${modeLabel} ${stepIdx}/${total} · 把 [${blockName}] 向${dirText}移动 ${steps} 格`,
        tutStepMsgShort: (modeLabel, stepIdx, total, blockName, dirText, steps) =>
          `${stepIdx}/${total} · ${blockName} 向${dirText} ${steps} 格`,
        tutClassicTag: "经典教学",
        tutGravityTag: "重力教学",
        blockNames: {
          core: "赤陶核心",
          t1: "右侧立柱",
          t2: "左下小块",
          t3: "左上小块",
          g1: "底部托举块",
          g2: "右侧立柱",
          g3: "门前立柱"
        },
        dirMap: { "+x": "右", "-x": "左", "+z": "前", "-z": "后", "+y": "上", "-y": "下" },
        levels: {
          c_01: "新手教学：空间腾挪",
          c_02: "初窥门径",
          c_03: "纵深交错",
          c_04: "凌云宝塔",
          c_05: "侧翼突围",
          c_06: "立方核心",
          c_07: "横刀立体",
          g_01: "重力教学：抽走支撑",
          g_02: "阶梯：逐级沉降",
          g_03: "坍缩：双梁托举",
          g_04: "悬廊：双层重压",
          g_05: "迷城：连锁沉降"
        }
      },
      en: {
        docTitle: "3D Klotski · Low Poly Architectural Spatial Puzzle",
        appTitle: "3D Klotski",
        langBtn: "中文",
        ariaLang: "Switch to Chinese",
        ariaModeGroup: "Game Mode Selection",
        ariaLevelSelect: "Select Level",
        ariaDiffSelect: "Select Random Difficulty",
        ariaSeedInput: "Enter 6-character Seed",
        ariaCopySeed: "Copy Seed Code",
        ariaRandomBtn: "Generate Random Puzzle",
        ariaUndo: "Undo Last Move",
        ariaHint: "Show Optimal Next Move",
        ariaReset: "Reset Current Level",
        ariaSound: "Toggle Sound Effects",
        ariaHelp: "Open Controls Guide",
        ariaHelpDialog: "Spatial Controls & Shortcuts",
        ariaCloseHelp: "Close Help",
        ariaExplodeSlider: "Adjust Exploded View",
        ariaExplodeReset: "Reset Exploded View",
        ariaXray: "Toggle X-Ray Mode",
        ariaSettings: "Open settings",
        settings: "Settings",
        closeSettings: "Close settings",
        secLevel: "Level",
        secView: "View",
        secPrefs: "Preferences",
        secHelp: "Help & shortcuts",
        modeClassic: "Classic",
        modeGravity: "Gravity",
        diffEasy: "Easy",
        diffMedium: "Medium",
        diffHard: "Hard",
        seedPlaceholder: "6-SEED",
        randomBtn: "Random",
        lblMoves: "Moves",
        lblParExact: "Optimal",
        lblParApprox: "Ref.",
        lblBest: "Record",
        lblTime: "Time",
        undo: "Undo",
        hint: "Hint",
        reset: "Reset",
        sound: "Sound",
        help: "Help",
        pillClassic: "6-Dir Free",
        pillGravity: "Horizontal + Drop",
        defaultTipClassic: "Drag a block to its landing cell, or click a green ghost. One slide = 1 move. Get the Core out of the golden exit.",
        defaultTipGravity: "Move 1 cell horizontally per step. Pull out the support and blocks above will fall.",
        defaultTipClassicShort: "Drag/click ghost · 1 move · Core to exit",
        defaultTipGravityShort: "1 cell horizontal · pull support to drop",
        helpTitle: "Controls & Shortcuts",
        helpItems: [
          ["Move a block", "Drag / Click ghost"],
          ["Gravity mode", "1 cell horizontal"],
          ["Orbit / Zoom", "Drag empty / Scroll"],
          ["Undo / Reset / Hint", "Z / R / H"],
          ["Cycle blocks", "[ / ]"],
          ["X-Ray / Reset view", "X / Space"],
          ["Fine adjust (classic)", "Shift + Arrow"],
          ["Layer filter", "1 – 5"]
        ],
        lblView: "View",
        viewIso: "Iso",
        viewFront: "Front",
        viewSide: "Side",
        viewTop: "Top",
        viewBottom: "Bottom",
        lblExplode: "Explode",
        lblLayer: "Layer",
        layerAll: "All",
        xray: "X-Ray",
        winTitle: "Terracotta Core Escaped!",
        winDesc: "The Terracotta Core cleared the golden exit.",
        winSeedLabel: "Level Seed",
        copySeed: "Copy Seed",
        copiedSeed: "✓ Copied",
        winMoves: "Moves",
        winParExact: "Optimal",
        winParApprox: "Ref.",
        winTime: "Time",
        stepUnit: "",
        replay: "Replay",
        nextLevel: "Next Level",
        generating: "Generating a solvable puzzle…",
        genSuccess: (isGrav, seed, ms, par, exact) =>
          `Solvable ${isGrav ? "gravity" : "classic"} #${seed} · ${exact ? "optimal" : "ref."} ${par} moves`,
        genFail: "Generation failed. Retry or change the seed.",
        loadedRandom: (isGrav, seed, par, exact) =>
          `Random ${isGrav ? "gravity" : "classic"} #${seed} · ${exact ? "optimal" : "ref."} ${par || "--"} moves`,
        warnGravVertical: "Gravity mode is horizontal only. Pull out the support below first.",
        warnBlocked: "This block is fully blocked. Clear nearby blocks first.",
        gravDropCore: "Gravity: the Core dropped",
        gravDropOthers: (cnt) => `Gravity: ${cnt} block${cnt > 1 ? "s" : ""} dropped`,
        hintFound: (steps, exact) =>
          `Hint: ${exact ? "optimal" : "ref."} ${steps} ${steps > 1 ? "moves" : "move"} left · amber = landing`,
        hintDeep: "Search too deep. Undo a few moves and retry.",
        selectedBlock: (name) => `Selected ${name} · arrows to move`,
        copiedToast: (seed) => `Copied seed #${seed}`,
        randLevelTitle: (isGrav, diff, seed) => `${isGrav ? "Gravity" : "Classic"} random · ${diff} #${seed}`,
        tutStepMsg: (modeLabel, stepIdx, total, blockName, dirText, steps) =>
          `${modeLabel} ${stepIdx}/${total} · Move [${blockName}] ${dirText} ${steps} ${steps > 1 ? "cells" : "cell"}`,
        tutStepMsgShort: (modeLabel, stepIdx, total, blockName, dirText, steps) =>
          `${stepIdx}/${total} · ${blockName} ${dirText} ${steps} ${steps > 1 ? "cells" : "cell"}`,
        tutClassicTag: "Classic tutorial",
        tutGravityTag: "Gravity tutorial",
        blockNames: {
          core: "Terracotta Core",
          t1: "Right Pillar",
          t2: "Lower-Left Cube",
          t3: "Upper-Left Cube",
          g1: "Base Support",
          g2: "Right Pillar",
          g3: "Exit Blocker"
        },
        dirMap: { "+x": "right", "-x": "left", "+z": "forward", "-z": "back", "+y": "up", "-y": "down" },
        levels: {
          c_01: "Tutorial: Spatial Shift",
          c_02: "First Glimpse",
          c_03: "Depth Interlock",
          c_04: "Skyward Pagoda",
          c_05: "Flank Breakout",
          c_06: "Cubic Core",
          c_07: "3D Grandmaster",
          g_01: "Gravity Tutorial: Pull & Drop",
          g_02: "Terrace: Stepwise Fall",
          g_03: "Collapse: Twin Beams",
          g_04: "Gallery: Double Load",
          g_05: "Citadel: Chain Descent"
        }
      }
    };

    const detectedLang = (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
    let currentLang = safeGet(`${STORAGE_KEY_PREFIX}lang`, detectedLang);
    if (!I18N[currentLang]) currentLang = "zh";
    const t = () => I18N[currentLang];

    /**
     * ============================================================================
     * 1b. 自绘下拉菜单
     * 原生 <select> 的弹出列表由操作系统渲染，CSS 无法改圆角/配色/行高。
     * 这里保留原生 select 作为数据与 change 事件源，另建 button + listbox 承担视觉交互。
     * ============================================================================
     */
    const STYLED_SELECTS = [
      { id: "level-select", face: "level-face", menu: "level-menu" },
      { id: "difficulty-select", face: "difficulty-face", menu: "difficulty-menu" }
    ];
    let openStyledSelect = null;
    let settingsOpen = false;

    function closeStyledSelect() {
      if (!openStyledSelect) return;
      openStyledSelect.shell.classList.remove("open");
      openStyledSelect.face.setAttribute("aria-expanded", "false");
      openStyledSelect.menu.setAttribute("aria-hidden", "true");
      if (openStyledSelect.island) openStyledSelect.island.classList.remove("menu-open");
      openStyledSelect = null;
    }

    function refreshStyledSelect(id) {
      const cfg = STYLED_SELECTS.find(c => c.id === id);
      if (!cfg) return;
      const native = document.getElementById(id);
      const face = document.getElementById(cfg.face);
      const menu = document.getElementById(cfg.menu);
      if (!native || !face || !menu) return;

      const opts = native.options || [];
      menu.innerHTML = "";
      for (let i = 0; i < opts.length; i++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "select-option" + (i === native.selectedIndex ? " selected" : "");
        btn.setAttribute("role", "option");
        btn.setAttribute("aria-selected", i === native.selectedIndex ? "true" : "false");
        btn.textContent = opts[i].textContent;
        btn.addEventListener("click", () => {
          native.selectedIndex = i;
          native.dispatchEvent(new Event("change", { bubbles: true }));
          closeStyledSelect();
          face.focus();
        });
        menu.appendChild(btn);
      }

      const cur = opts[native.selectedIndex];
      face.textContent = cur ? cur.textContent : "";
      face.title = face.textContent;
      const aria = native.getAttribute("aria-label");
      if (aria) face.setAttribute("aria-label", aria);
    }

    function openStyledMenu(cfg, shell, face, menu) {
      closeStyledSelect();
      refreshStyledSelect(cfg.id);
      shell.classList.add("open");
      face.setAttribute("aria-expanded", "true");
      menu.setAttribute("aria-hidden", "false");
      const island = shell.closest ? shell.closest(".hud-island") : shell.parentElement;
      if (island) island.classList.add("menu-open");
      openStyledSelect = { shell, face, menu, id: cfg.id, island };
      const items = menu.querySelectorAll(".select-option");
      const first = items.length ? items[0] : null;
      if (first && first.focus) first.focus();
    }

    function initStyledSelects() {
      STYLED_SELECTS.forEach(cfg => {
        const native = document.getElementById(cfg.id);
        const face = document.getElementById(cfg.face);
        const menu = document.getElementById(cfg.menu);
        if (!native || !face || !menu) return;
        const shell = face.parentElement;
        native.tabIndex = -1;
        native.setAttribute("aria-hidden", "true");
        face.setAttribute("aria-haspopup", "listbox");
        face.setAttribute("aria-expanded", "false");

        face.addEventListener("click", (e) => {
          if (e && e.stopPropagation) e.stopPropagation();
          if (openStyledSelect && openStyledSelect.shell === shell) { closeStyledSelect(); return; }
          openStyledMenu(cfg, shell, face, menu);
        });

        face.addEventListener("keydown", (e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            if (!openStyledSelect) openStyledMenu(cfg, shell, face, menu);
          } else if (e.key === "Escape") {
            if (e.stopPropagation) e.stopPropagation();
            closeStyledSelect();
          }
        });

        menu.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            closeStyledSelect();
            face.focus();
            return;
          }
          const items = Array.prototype.slice.call(menu.querySelectorAll(".select-option"));
          const idx = items.indexOf(document.activeElement);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            const next = e.key === "ArrowDown"
              ? Math.min(items.length - 1, idx + 1)
              : Math.max(0, idx < 0 ? 0 : idx - 1);
            if (items[next]) items[next].focus();
          } else if ((e.key === "Enter" || e.key === " ") && idx >= 0) {
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            items[idx].click();
          }
        });

        native.addEventListener("change", () => refreshStyledSelect(cfg.id));
        refreshStyledSelect(cfg.id);
      });

      document.addEventListener("pointerdown", (e) => {
        if (!openStyledSelect) return;
        const shell = openStyledSelect.shell;
        if (!shell.contains || !shell.contains(e.target)) closeStyledSelect();
      });
      window.addEventListener("resize", closeStyledSelect);
    }
    initStyledSelects();

    /**
     * ============================================================================
     * 2. Web Audio 触感合成音效引擎
     * ============================================================================
     */
    class TactileAudio {
      constructor() {
        this.ctx = null;
        this.muted = safeGet(`${STORAGE_KEY_PREFIX}muted`, "false") === "true";
        this.lastLandMs = 0;
      }

      ensureCtx() {
        if (this.muted) return null;
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) this.ctx = new AC();
        }
        if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
        return this.ctx;
      }

      playSlide(step = 0) {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const notes = [523.25, 587.33, 659.25, 783.99, 880.0];
        const freq = notes[step % notes.length];
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.015, now + 0.12);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.12, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.19);
      }

      playLand() {
        const nowMs = performance.now();
        if (nowMs - this.lastLandMs < 65) return;
        this.lastLandMs = nowMs;
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(64, now + 0.13);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      }

      playBump() {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(72, now + 0.09);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.11);
      }

      playWin() {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          const now = ctx.currentTime + idx * 0.085;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.14, now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
          osc.connect(gain).connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.44);
        });
      }
    }
    const audio = new TactileAudio();

    /**
     * ============================================================================
     * 3. 建筑模型配色、12 关精确验证关卡库与静态教学引导路径表
     * ============================================================================
     */
    const PALETTE = {
      core:  0xe07a5f, // 赤陶金橙核心 (#e07a5f)
      sage:  0x6e8e7e, // 鼠尾草绿（立柱）
      slate: 0x5e7a8c, // 板岩青灰（横梁）
      ochre: 0xc69a63, // 暖赭石（扁板）
      clay:  0x9c8f82  // 陶土灰褐（单元块）
    };

    // 经典教学关 c_01 经精确 BFS 验证的 4 步最优静态路径表
    const C01_PATH = [
      { blockId: "t1",   from: [2, 0, 1], dir: [0, 0, 1],  steps: 1 },
      { blockId: "t1",   from: [2, 0, 2], dir: [-1, 0, 0], steps: 2 },
      { blockId: "core", from: [0, 0, 0], dir: [1, 0, 0],  steps: 1 },
      { blockId: "core", from: [1, 0, 0], dir: [0, 0, 1],  steps: 2 }
    ];

    // 重力教学关 g_01 严格验证 4 步静态路径表
    const G01_PATH = [
      { blockId: "g2",   from: [2, 0, 1], dir: [0, 0, -1], steps: 1 },
      { blockId: "core", from: [0, 1, 1], dir: [1, 0, 0],  steps: 1 },
      { blockId: "g3",   from: [1, 0, 2], dir: [-1, 0, 0], steps: 1 },
      { blockId: "core", from: [1, 0, 1], dir: [0, 0, 1],  steps: 1 }
    ];

    const CLASSIC_LEVELS = [
      {
        id: "c_01",
        num: "01",
        tutorialType: "c01",
        precomputedPar: 4,
        grid: [3, 2, 3],
        exit: { pos: [1, 0, 2], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 0, 0], color: PALETTE.core },
          { id: "t1",   isCore: false, size: [1, 2, 1], pos: [2, 0, 1], color: PALETTE.sage },
          { id: "t2",   isCore: false, size: [1, 1, 1], pos: [0, 0, 1], color: PALETTE.slate },
          { id: "t3",   isCore: false, size: [1, 1, 1], pos: [0, 1, 1], color: PALETTE.ochre }
        ]
      },
      {
        id: "c_02",
        num: "02",
        precomputedPar: 10,
        grid: [3, 3, 3],
        exit: { pos: [1, 0, 2], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 0, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b2",   isCore: false, size: [2, 1, 1], pos: [0, 2, 0], color: PALETTE.slate },
          { id: "b3",   isCore: false, size: [1, 1, 2], pos: [0, 0, 1], color: PALETTE.slate },
          { id: "b4",   isCore: false, size: [1, 1, 2], pos: [1, 1, 1], color: PALETTE.ochre },
          { id: "b5",   isCore: false, size: [1, 2, 1], pos: [2, 0, 1], color: PALETTE.sage },
          { id: "b6",   isCore: false, size: [2, 1, 1], pos: [1, 2, 2], color: PALETTE.slate },
          { id: "b7",   isCore: false, size: [1, 1, 1], pos: [2, 0, 2], color: PALETTE.clay }
        ]
      },
      {
        id: "c_03",
        num: "03",
        precomputedPar: 10,
        grid: [3, 3, 4],
        exit: { pos: [1, 0, 3], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [1, 0, 1], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [2, 1, 2], pos: [0, 0, 2], color: PALETTE.ochre },
          { id: "b2",   isCore: false, size: [1, 1, 2], pos: [2, 0, 2], color: PALETTE.slate },
          { id: "b3",   isCore: false, size: [2, 1, 2], pos: [1, 2, 0], color: PALETTE.ochre },
          { id: "b4",   isCore: false, size: [1, 2, 1], pos: [2, 1, 2], color: PALETTE.sage },
          { id: "b5",   isCore: false, size: [1, 2, 1], pos: [2, 1, 3], color: PALETTE.sage },
          { id: "b6",   isCore: false, size: [1, 2, 1], pos: [1, 0, 0], color: PALETTE.sage },
          { id: "b7",   isCore: false, size: [1, 2, 1], pos: [1, 1, 3], color: PALETTE.sage }
        ]
      },
      {
        id: "c_04",
        num: "04",
        precomputedPar: 8,
        grid: [3, 4, 3],
        exit: { pos: [1, 0, 2], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 2, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [1, 2, 1], pos: [2, 2, 0], color: PALETTE.sage },
          { id: "b2",   isCore: false, size: [2, 1, 1], pos: [0, 0, 0], color: PALETTE.ochre },
          { id: "b3",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b4",   isCore: false, size: [1, 1, 2], pos: [0, 2, 1], color: PALETTE.slate },
          { id: "b5",   isCore: false, size: [1, 2, 1], pos: [1, 0, 1], color: PALETTE.sage },
          { id: "b6",   isCore: false, size: [2, 1, 1], pos: [1, 2, 2], color: PALETTE.slate },
          { id: "b7",   isCore: false, size: [1, 1, 1], pos: [2, 0, 2], color: PALETTE.clay }
        ]
      },
      {
        id: "c_05",
        num: "05",
        precomputedPar: 10,
        grid: [4, 3, 3],
        exit: { pos: [2, 0, 1], size: [2, 2, 2], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 2], pos: [0, 0, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [2, 1, 2], pos: [0, 2, 0], color: PALETTE.ochre },
          { id: "b2",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b3",   isCore: false, size: [1, 1, 2], pos: [3, 0, 0], color: PALETTE.slate },
          { id: "b4",   isCore: false, size: [1, 2, 1], pos: [3, 1, 1], color: PALETTE.sage },
          { id: "b5",   isCore: false, size: [2, 1, 1], pos: [0, 0, 2], color: PALETTE.slate },
          { id: "b6",   isCore: false, size: [1, 2, 1], pos: [2, 0, 2], color: PALETTE.sage },
          { id: "b7",   isCore: false, size: [1, 1, 1], pos: [3, 0, 2], color: PALETTE.clay },
          { id: "b8",   isCore: false, size: [2, 1, 1], pos: [1, 2, 2], color: PALETTE.slate }
        ]
      },
      {
        id: "c_06",
        num: "06",
        precomputedPar: 7,
        grid: [4, 3, 3],
        exit: { pos: [2, 1, 1], size: [2, 2, 2], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 2], pos: [0, 0, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [2, 1, 1], pos: [0, 2, 0], color: PALETTE.slate },
          { id: "b2",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b3",   isCore: false, size: [2, 1, 2], pos: [2, 0, 1], color: PALETTE.ochre },
          { id: "b4",   isCore: false, size: [1, 2, 1], pos: [3, 1, 1], color: PALETTE.sage },
          { id: "b5",   isCore: false, size: [2, 1, 1], pos: [0, 0, 2], color: PALETTE.slate },
          { id: "b6",   isCore: false, size: [1, 1, 1], pos: [2, 2, 2], color: PALETTE.clay }
        ]
      },
      {
        id: "c_07",
        num: "07",
        precomputedPar: 13,
        grid: [4, 3, 4],
        exit: { pos: [1, 0, 2], size: [2, 2, 2], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 2], pos: [2, 1, 1], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [2, 1, 2], pos: [0, 2, 0], color: PALETTE.ochre },
          { id: "b2",   isCore: false, size: [2, 1, 2], pos: [1, 0, 0], color: PALETTE.ochre },
          { id: "b3",   isCore: false, size: [2, 1, 2], pos: [0, 2, 2], color: PALETTE.ochre },
          { id: "b4",   isCore: false, size: [1, 2, 1], pos: [0, 0, 2], color: PALETTE.sage },
          { id: "b5",   isCore: false, size: [1, 1, 2], pos: [1, 1, 0], color: PALETTE.slate },
          { id: "b6",   isCore: false, size: [2, 1, 1], pos: [2, 2, 0], color: PALETTE.slate },
          { id: "b7",   isCore: false, size: [1, 2, 1], pos: [1, 0, 3], color: PALETTE.sage },
          { id: "b8",   isCore: false, size: [2, 1, 2], pos: [2, 0, 2], color: PALETTE.ochre },
          { id: "b9",   isCore: false, size: [1, 2, 1], pos: [0, 0, 3], color: PALETTE.sage },
          { id: "b10",  isCore: false, size: [1, 2, 1], pos: [3, 1, 3], color: PALETTE.sage }
        ]
      }
    ];

    const GRAVITY_LEVELS = [
      {
        id: "g_01",
        num: "01",
        tutorialType: "g01",
        precomputedPar: 4,
        grid: [3, 3, 3],
        exit: { pos: [1, 0, 2], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 1, 1], color: PALETTE.core },
          { id: "g1",   isCore: false, size: [1, 1, 1], pos: [0, 0, 1], color: PALETTE.ochre },
          { id: "g2",   isCore: false, size: [1, 2, 1], pos: [2, 0, 1], color: PALETTE.sage },
          { id: "g3",   isCore: false, size: [1, 2, 1], pos: [1, 0, 2], color: PALETTE.slate }
        ]
      },
      {
        id: "g_02",
        num: "02",
        precomputedPar: 5,
        grid: [3, 3, 4],
        exit: { pos: [1, 0, 3], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 1, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [1, 1, 2], pos: [0, 0, 0], color: PALETTE.slate },
          { id: "b2",   isCore: false, size: [1, 1, 2], pos: [1, 0, 0], color: PALETTE.slate },
          { id: "b3",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b4",   isCore: false, size: [2, 1, 1], pos: [0, 0, 2], color: PALETTE.ochre },
          { id: "b5",   isCore: false, size: [1, 1, 1], pos: [1, 1, 2], color: PALETTE.clay }
        ]
      },
      {
        id: "g_03",
        num: "03",
        precomputedPar: 5,
        grid: [4, 3, 3],
        exit: { pos: [2, 0, 2], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 1, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [2, 1, 1], pos: [0, 0, 0], color: PALETTE.slate },
          { id: "b2",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b3",   isCore: false, size: [2, 1, 1], pos: [0, 0, 1], color: PALETTE.ochre },
          { id: "b4",   isCore: false, size: [1, 1, 1], pos: [1, 1, 1], color: PALETTE.clay },
          { id: "b5",   isCore: false, size: [1, 2, 1], pos: [2, 0, 1], color: PALETTE.sage }
        ]
      },
      {
        id: "g_04",
        num: "04",
        precomputedPar: 4,
        grid: [4, 4, 3],
        exit: { pos: [2, 0, 2], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 2, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [2, 1, 1], pos: [0, 1, 0], color: PALETTE.ochre },
          { id: "b2",   isCore: false, size: [2, 1, 1], pos: [0, 0, 0], color: PALETTE.slate },
          { id: "b3",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b4",   isCore: false, size: [1, 1, 2], pos: [3, 0, 0], color: PALETTE.slate }
        ]
      },
      {
        id: "g_05",
        num: "05",
        precomputedPar: 6,
        grid: [4, 3, 4],
        exit: { pos: [2, 0, 3], size: [2, 2, 1], dir: [0, 0, 1] },
        blocks: [
          { id: "core", isCore: true,  size: [2, 2, 1], pos: [0, 1, 0], color: PALETTE.core },
          { id: "b1",   isCore: false, size: [1, 1, 2], pos: [0, 0, 0], color: PALETTE.slate },
          { id: "b2",   isCore: false, size: [1, 1, 2], pos: [1, 0, 0], color: PALETTE.slate },
          { id: "b3",   isCore: false, size: [1, 2, 1], pos: [2, 0, 0], color: PALETTE.sage },
          { id: "b4",   isCore: false, size: [1, 1, 2], pos: [3, 0, 0], color: PALETTE.ochre },
          { id: "b5",   isCore: false, size: [2, 1, 1], pos: [0, 0, 2], color: PALETTE.slate },
          { id: "b6",   isCore: false, size: [1, 1, 1], pos: [0, 1, 2], color: PALETTE.clay },
          { id: "b7",   isCore: false, size: [1, 2, 1], pos: [2, 0, 1], color: PALETTE.sage }
        ]
      }
    ];

    /**
     * ============================================================================
     * 4. 纯解析 26 面实心倒角立方体 BufferGeometry（24顶点 + 44外法线校验三角面）与纹理生成
     * ============================================================================
     */
    function createSolidChamferedBoxGeometry(w, h, d, bevel = 0.055) {
      const hx = Math.max(0.05, w * 0.5);
      const hy = Math.max(0.05, h * 0.5);
      const hz = Math.max(0.05, d * 0.5);
      const b = Math.min(bevel, hx * 0.35, hy * 0.35, hz * 0.35);

      const ix = hx - b;
      const iy = hy - b;
      const iz = hz - b;

      const verts = [];
      for (let oct = 0; oct < 8; oct++) {
        const sx = (oct & 1) ? 1 : -1;
        const sy = (oct & 2) ? 1 : -1;
        const sz = (oct & 4) ? 1 : -1;
        verts.push([sx * hx, sy * iy, sz * iz]);
        verts.push([sx * ix, sy * hy, sz * iz]);
        verts.push([sx * ix, sy * iy, sz * hz]);
      }

      const vIdx = (sx, sy, sz, axis) => {
        const oct = (sx > 0 ? 1 : 0) | (sy > 0 ? 2 : 0) | (sz > 0 ? 4 : 0);
        return oct * 3 + axis;
      };

      const positions = [];
      const uvs = [];
      const pushOutwardTri = (i0, i1, i2) => {
        const p0 = verts[i0], p1 = verts[i1], p2 = verts[i2];
        const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
        const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const cx = (p0[0] + p1[0] + p2[0]) / 3;
        const cy = (p0[1] + p1[1] + p2[1]) / 3;
        const cz = (p0[2] + p1[2] + p2[2]) / 3;

        const tri = (nx * cx + ny * cy + nz * cz >= 0) ? [p0, p1, p2] : [p0, p2, p1];
        for (const pt of tri) {
          positions.push(pt[0], pt[1], pt[2]);
          uvs.push((pt[0] + pt[2]) * 0.5 + 0.5, (pt[1] + pt[2]) * 0.5 + 0.5);
        }
      };

      const pushOutwardQuad = (a, bIdx, c, dIdx) => {
        pushOutwardTri(a, bIdx, c);
        pushOutwardTri(a, c, dIdx);
      };

      for (const s of [-1, 1]) {
        pushOutwardQuad(vIdx(s, -1, -1, 0), vIdx(s, 1, -1, 0), vIdx(s, 1, 1, 0), vIdx(s, -1, 1, 0));
        pushOutwardQuad(vIdx(-1, s, -1, 1), vIdx(1, s, -1, 1), vIdx(1, s, 1, 1), vIdx(-1, s, 1, 1));
        pushOutwardQuad(vIdx(-1, -1, s, 2), vIdx(1, -1, s, 2), vIdx(1, 1, s, 2), vIdx(-1, 1, s, 2));
      }

      for (const s1 of [-1, 1]) {
        for (const s2 of [-1, 1]) {
          pushOutwardQuad(vIdx(s1, s2, -1, 0), vIdx(s1, s2, 1, 0), vIdx(s1, s2, 1, 1), vIdx(s1, s2, -1, 1));
          pushOutwardQuad(vIdx(s1, -1, s2, 0), vIdx(s1, 1, s2, 0), vIdx(s1, 1, s2, 2), vIdx(s1, -1, s2, 2));
          pushOutwardQuad(vIdx(-1, s1, s2, 1), vIdx(1, s1, s2, 1), vIdx(1, s1, s2, 2), vIdx(-1, s1, s2, 2));
        }
      }

      for (let oct = 0; oct < 8; oct++) {
        pushOutwardTri(oct * 3 + 0, oct * 3 + 1, oct * 3 + 2);
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      geom.computeVertexNormals();
      geom.computeBoundingSphere();
      return geom;
    }

    function createArchitecturalGrainTexture() {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 650; i++) {
        const x = Math.random() * 128;
        const y = Math.random() * 128;
        const a = 0.025 + Math.random() * 0.035;
        ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(80,70,60,${a})`;
        ctx.fillRect(x, y, 2, 2);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      return tex;
    }

    function createVolumeCornerBrackets(w, h, d, colorHex, opacity = 0.72, ratio = 0.24) {
      const len = Math.min(w, h, d) * ratio;
      const hx = w / 2, hy = h / 2, hz = d / 2;
      const pts = [];
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const x = sx * hx, y = sy * hy, z = sz * hz;
            pts.push(x, y, z, x - sx * len, y, z);
            pts.push(x, y, z, x, y - sy * len, z);
            pts.push(x, y, z, x, y, z - sz * len);
          }
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity, depthWrite: false });
      return new THREE.LineSegments(geom, mat);
    }

    function clearGroupSafely(group) {
      while (group.children.length > 0) {
        const obj = group.children[0];
        group.remove(obj);
        obj.traverse((child) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) {
            if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
            else child.material.dispose();
          }
        });
      }
    }

    /**
     * ============================================================================
     * 5. 位压缩求解器（12-bit/块 BigInt 键 + 阶段1精确BFS + 阶段2时间熔断加权A*）
     * ============================================================================
     */
    // 随机关可能填满 3×3×4 网格（20 块），求解器必须能覆盖，否则会退化成「打乱步数」
    const MAX_ASTAR_BLOCKS = 24;
    const MAX_ASTAR_STATES = 185000;
    const ASTAR_POS_POOL = new Uint8Array(MAX_ASTAR_STATES * MAX_ASTAR_BLOCKS * 3);
    const ASTAR_PARENT_POOL = new Int32Array(MAX_ASTAR_STATES);
    const ASTAR_G_COST = new Uint16Array(MAX_ASTAR_STATES);
    const ASTAR_MOVE_BLK = new Uint8Array(MAX_ASTAR_STATES);
    const ASTAR_MOVE_DIR = new Uint8Array(MAX_ASTAR_STATES);
    const ASTAR_MOVE_STEP = new Uint8Array(MAX_ASTAR_STATES);
    const ASTAR_OCC_GRID = new Uint8Array(64);
    const ASTAR_SETTLE_OCC = new Uint8Array(64);
    const ASTAR_SORT_ORDER = new Uint8Array(MAX_ASTAR_BLOCKS);

    let cachedSolKey = "";
    let cachedSolResult = null;

    function packPositionsToBigInt(poolOffset, n) {
      let key = 0n;
      for (let i = 0; i < n; i++) {
        const base = poolOffset + i * 3;
        const packed12 =
          (ASTAR_POS_POOL[base] & 15) |
          ((ASTAR_POS_POOL[base + 1] & 15) << 4) |
          ((ASTAR_POS_POOL[base + 2] & 15) << 8);
        key |= BigInt(packed12) << BigInt(i * 12);
      }
      return key;
    }

    function solveBitPackedBFS(gridSize, blocksState, exitDef, maxStates = 140000, levelId = "tmp", isGravity = false, timeBudgetMs = 200) {
      const n = blocksState.length;
      if (n === 0 || n > MAX_ASTAR_BLOCKS) return null;

      const coreIdx = blocksState.findIndex(b => b.isCore);
      if (coreIdx < 0) return null;

      for (let i = 0; i < n; i++) {
        ASTAR_POS_POOL[i * 3] = blocksState[i].pos[0];
        ASTAR_POS_POOL[i * 3 + 1] = blocksState[i].pos[1];
        ASTAR_POS_POOL[i * 3 + 2] = blocksState[i].pos[2];
      }

      const startKey = packPositionsToBigInt(0, n);
      const cacheTag = `${isGravity ? "G" : "C"}_${levelId}_${startKey.toString(36)}`;
      if (levelId !== "tmp" && cacheTag === cachedSolKey) {
        return cachedSolResult;
      }

      const [GX, GY, GZ] = gridSize;
      const DIRS = isGravity
        ? [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]
        : [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const maxSlideSteps = isGravity ? 1 : Math.max(GX, GY, GZ) - 1;

      const sxArr = new Uint8Array(n);
      const syArr = new Uint8Array(n);
      const szArr = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        sxArr[i] = blocksState[i].size[0];
        syArr[i] = blocksState[i].size[1];
        szArr[i] = blocksState[i].size[2];
      }

      const ex = exitDef.pos[0], ey = exitDef.pos[1], ez = exitDef.pos[2];
      if (ASTAR_POS_POOL[coreIdx * 3] === ex && ASTAR_POS_POOL[coreIdx * 3 + 1] === ey && ASTAR_POS_POOL[coreIdx * 3 + 2] === ez) {
        const emptyRes = { moves: [], exact: true };
        if (levelId !== "tmp") { cachedSolKey = cacheTag; cachedSolResult = emptyRes; }
        return emptyRes;
      }

      const expandNeighbors = (curState, stateCountRef, cap, bestGMap, onNewState) => {
        const curOff = curState * n * 3;
        const curG = ASTAR_G_COST[curState];

        ASTAR_OCC_GRID.fill(0);
        for (let i = 0; i < n; i++) {
          const px = ASTAR_POS_POOL[curOff + i * 3];
          const py = ASTAR_POS_POOL[curOff + i * 3 + 1];
          const pz = ASTAR_POS_POOL[curOff + i * 3 + 2];
          const sx = sxArr[i], sy = syArr[i], sz = szArr[i];
          for (let dx = 0; dx < sx; dx++) {
            for (let dy = 0; dy < sy; dy++) {
              for (let dz = 0; dz < sz; dz++) {
                ASTAR_OCC_GRID[(px + dx) + GX * ((py + dy) + GY * (pz + dz))] = i + 1;
              }
            }
          }
        }

        for (let i = 0; i < n && stateCountRef.val < cap; i++) {
          const px = ASTAR_POS_POOL[curOff + i * 3];
          const py = ASTAR_POS_POOL[curOff + i * 3 + 1];
          const pz = ASTAR_POS_POOL[curOff + i * 3 + 2];
          const sx = sxArr[i], sy = syArr[i], sz = szArr[i];

          for (let d = 0; d < DIRS.length && stateCountRef.val < cap; d++) {
            const dir = DIRS[d];
            for (let step = 1; step <= maxSlideSteps; step++) {
              const nx = px + dir[0] * step;
              const ny = py + dir[1] * step;
              const nz = pz + dir[2] * step;
              if (nx < 0 || ny < 0 || nz < 0 || nx + sx > GX || ny + sy > GY || nz + sz > GZ) break;

              let blocked = false;
              for (let dx = 0; dx < sx && !blocked; dx++) {
                for (let dy = 0; dy < sy && !blocked; dy++) {
                  for (let dz = 0; dz < sz && !blocked; dz++) {
                    const idAt = ASTAR_OCC_GRID[(nx + dx) + GX * ((ny + dy) + GY * (nz + dz))];
                    if (idAt !== 0 && idAt !== i + 1) blocked = true;
                  }
                }
              }
              if (blocked) break;

              const nextOff = stateCountRef.val * n * 3;
              for (let k = 0; k < n * 3; k++) {
                ASTAR_POS_POOL[nextOff + k] = ASTAR_POS_POOL[curOff + k];
              }
              ASTAR_POS_POOL[nextOff + i * 3] = nx;
              ASTAR_POS_POOL[nextOff + i * 3 + 1] = ny;
              ASTAR_POS_POOL[nextOff + i * 3 + 2] = nz;

              if (isGravity) {
                for (let idx = 0; idx < n; idx++) ASTAR_SORT_ORDER[idx] = idx;
                for (let a = 1; a < n; a++) {
                  const keyB = ASTAR_SORT_ORDER[a];
                  const keyY = ASTAR_POS_POOL[nextOff + keyB * 3 + 1];
                  let b = a - 1;
                  while (b >= 0 && ASTAR_POS_POOL[nextOff + ASTAR_SORT_ORDER[b] * 3 + 1] > keyY) {
                    ASTAR_SORT_ORDER[b + 1] = ASTAR_SORT_ORDER[b];
                    b--;
                  }
                  ASTAR_SORT_ORDER[b + 1] = keyB;
                }
                ASTAR_SETTLE_OCC.fill(0);
                for (let sIdx = 0; sIdx < n; sIdx++) {
                  const bId = ASTAR_SORT_ORDER[sIdx];
                  const bpx = ASTAR_POS_POOL[nextOff + bId * 3];
                  let bpy = ASTAR_POS_POOL[nextOff + bId * 3 + 1];
                  const bpz = ASTAR_POS_POOL[nextOff + bId * 3 + 2];
                  const bsx = sxArr[bId], bsy = syArr[bId], bsz = szArr[bId];
                  while (bpy > 0) {
                    let sup = false;
                    for (let dx = 0; dx < bsx && !sup; dx++) {
                      for (let dz = 0; dz < bsz && !sup; dz++) {
                        if (ASTAR_SETTLE_OCC[(bpx + dx) + GX * ((bpy - 1) + GY * (bpz + dz))] !== 0) sup = true;
                      }
                    }
                    if (sup) break;
                    bpy--;
                  }
                  ASTAR_POS_POOL[nextOff + bId * 3 + 1] = bpy;
                  for (let dx = 0; dx < bsx; dx++) {
                    for (let dy = 0; dy < bsy; dy++) {
                      for (let dz = 0; dz < bsz; dz++) {
                        ASTAR_SETTLE_OCC[(bpx + dx) + GX * ((bpy + dy) + GY * (bpz + dz))] = bId + 1;
                      }
                    }
                  }
                }
              }

              const nextKey = packPositionsToBigInt(nextOff, n);
              const nextG = curG + 1;
              const prevBestG = bestGMap.get(nextKey);
              if (prevBestG === undefined || nextG < prevBestG) {
                const newIdx = stateCountRef.val;
                bestGMap.set(nextKey, nextG);
                ASTAR_PARENT_POOL[newIdx] = curState;
                ASTAR_G_COST[newIdx] = nextG;
                ASTAR_MOVE_BLK[newIdx] = i;
                ASTAR_MOVE_DIR[newIdx] = d;
                ASTAR_MOVE_STEP[newIdx] = step;
                stateCountRef.val++;

                if (ASTAR_POS_POOL[nextOff + coreIdx * 3] === ex &&
                    ASTAR_POS_POOL[nextOff + coreIdx * 3 + 1] === ey &&
                    ASTAR_POS_POOL[nextOff + coreIdx * 3 + 2] === ez) {
                  const path = [];
                  let trace = newIdx;
                  while (ASTAR_PARENT_POOL[trace] !== -1) {
                    path.push({
                      blockId: blocksState[ASTAR_MOVE_BLK[trace]].id,
                      dir: DIRS[ASTAR_MOVE_DIR[trace]],
                      steps: ASTAR_MOVE_STEP[trace]
                    });
                    trace = ASTAR_PARENT_POOL[trace];
                  }
                  return path.reverse();
                }

                if (onNewState) onNewState(newIdx, nextOff, nextG);
              }
            }
          }
        }
        return null;
      };

      // 阶段 1：严格无权 BFS（等权边首次命中必为全局精确最优解）
      const bfsCap = Math.min(maxStates, 120000);
      const bfsVisited = new Map([[startKey, 0]]);
      ASTAR_PARENT_POOL[0] = -1;
      ASTAR_G_COST[0] = 0;
      const bfsStateRef = { val: 1 };
      let head = 0;
      const bfsDeadline = performance.now() + timeBudgetMs;

      while (head < bfsStateRef.val && bfsStateRef.val < bfsCap) {
        if ((head & 255) === 0 && performance.now() > bfsDeadline) break;
        const foundPath = expandNeighbors(head++, bfsStateRef, bfsCap, bfsVisited, null);
        if (foundPath) {
          const res = { moves: foundPath, exact: true };
          if (levelId !== "tmp") { cachedSolKey = cacheTag; cachedSolResult = res; }
          return res;
        }
      }

      // 阶段 2：若超深随机盘面触及 BFS 预算，回退到带时间预算与旧堆条目失效剪枝的加权 A*
      const astarCap = Math.min(maxStates, MAX_ASTAR_STATES);
      const bestGMap = new Map([[startKey, 0]]);
      ASTAR_PARENT_POOL[0] = -1;
      ASTAR_G_COST[0] = 0;
      const astarStateRef = { val: 1 };

      const calcHeuristic = (off) => {
        const cx = ASTAR_POS_POOL[off + coreIdx * 3];
        const cy = ASTAR_POS_POOL[off + coreIdx * 3 + 1];
        const cz = ASTAR_POS_POOL[off + coreIdx * 3 + 2];
        const dist = Math.abs(cx - ex) + Math.abs(cy - ey) + Math.abs(cz - ez);
        let corridorBlockers = 0;
        const csx = sxArr[coreIdx], csz = szArr[coreIdx];
        for (let i = 0; i < n; i++) {
          if (i === coreIdx) continue;
          const bx = ASTAR_POS_POOL[off + i * 3];
          const bz = ASTAR_POS_POOL[off + i * 3 + 2];
          if (bx < ex + csx && bx + sxArr[i] > ex && bz < ez + csz && bz + szArr[i] > ez) {
            corridorBlockers++;
          }
        }
        return dist * 1.4 + corridorBlockers * 0.6;
      };

      const heapIdx = new Int32Array(astarCap);
      const heapF = new Float32Array(astarCap);
      let heapLen = 0;
      const weightW = 1.65;

      const heapPush = (sIdx, fVal) => {
        let pos = heapLen++;
        heapIdx[pos] = sIdx;
        heapF[pos] = fVal;
        while (pos > 0) {
          const parent = (pos - 1) >> 1;
          if (heapF[parent] <= fVal) break;
          heapIdx[pos] = heapIdx[parent];
          heapF[pos] = heapF[parent];
          pos = parent;
        }
        heapIdx[pos] = sIdx;
        heapF[pos] = fVal;
      };

      const heapPop = () => {
        const topIdx = heapIdx[0];
        heapLen--;
        if (heapLen > 0) {
          const lastIdx = heapIdx[heapLen];
          const lastF = heapF[heapLen];
          let pos = 0;
          while (true) {
            let smallest = pos;
            const left = (pos << 1) + 1;
            const right = left + 1;
            if (left < heapLen && heapF[left] < lastF) smallest = left;
            if (right < heapLen && heapF[right] < (smallest === pos ? lastF : heapF[smallest])) smallest = right;
            if (smallest === pos) break;
            heapIdx[pos] = heapIdx[smallest];
            heapF[pos] = heapF[smallest];
            pos = smallest;
          }
          heapIdx[pos] = lastIdx;
          heapF[pos] = lastF;
        }
        return topIdx;
      };

      heapPush(0, weightW * calcHeuristic(0));
      const astarDeadline = performance.now() + timeBudgetMs;
      let popCount = 0;

      while (heapLen > 0 && astarStateRef.val < astarCap) {
        if ((++popCount & 255) === 0 && performance.now() > astarDeadline) break;
        const curState = heapPop();
        const curOff = curState * n * 3;
        const curG = ASTAR_G_COST[curState];

        // 跳过已被更短路径更新的过期堆条目
        const curKey = packPositionsToBigInt(curOff, n);
        if (curG > bestGMap.get(curKey)) continue;

        const foundPath = expandNeighbors(curState, astarStateRef, astarCap, bestGMap, (newIdx, nextOff, nextG) => {
          heapPush(newIdx, nextG + weightW * calcHeuristic(nextOff));
        });

        if (foundPath) {
          const res = { moves: foundPath, exact: false };
          if (levelId !== "tmp") { cachedSolKey = cacheTag; cachedSolResult = res; }
          return res;
        }
      }

      if (levelId !== "tmp") { cachedSolKey = cacheTag; cachedSolResult = null; }
      return null;
    }

    function settleBlocksGravity(blocksList) {
      const drops = new Map();
      const sorted = [...blocksList].sort((a, b) => a.pos[1] - b.pos[1]);
      for (const b of sorted) {
        let dropSteps = 0;
        while (b.pos[1] > 0) {
          const belowY = b.pos[1] - 1;
          let supported = false;
          for (const other of blocksList) {
            if (other.id === b.id) continue;
            if (other.pos[1] + other.size[1] - 1 !== belowY) continue;
            const overlapX = b.pos[0] < other.pos[0] + other.size[0] && b.pos[0] + b.size[0] > other.pos[0];
            const overlapZ = b.pos[2] < other.pos[2] + other.size[2] && b.pos[2] + b.size[2] > other.pos[2];
            if (overlapX && overlapZ) { supported = true; break; }
          }
          if (supported) break;
          b.pos[1] -= 1;
          dropSteps++;
        }
        if (dropSteps > 0) drops.set(b.id, dropSteps);
      }
      return drops;
    }

    // 开发期完整性哨兵：网格坐标下任何两块 AABB 相交都说明物理/生成逻辑出错。
    // 只在状态真正变化时报警一次，避免动画逐帧刷屏。
    let lastOverlapKey = "";
    function assertNoBlockOverlap(tag, list) {
      const arr = list || [];
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const a = arr[i], b = arr[j];
          const overlapX = a.pos[0] < b.pos[0] + b.size[0] && b.pos[0] < a.pos[0] + a.size[0];
          const overlapY = a.pos[1] < b.pos[1] + b.size[1] && b.pos[1] < a.pos[1] + a.size[1];
          const overlapZ = a.pos[2] < b.pos[2] + b.size[2] && b.pos[2] < a.pos[2] + a.size[2];
          if (overlapX && overlapY && overlapZ) {
            const key = `${tag}|${a.id}|${b.id}|${a.pos.join(",")}|${b.pos.join(",")}`;
            if (key !== lastOverlapKey) {
              lastOverlapKey = key;
              console.warn("[Klotski3D] 方块重叠:", tag, a.id, a.pos, b.id, b.pos);
            }
            return;
          }
        }
      }
    }

    /**
     * ============================================================================
     * 6. 100% 零失败异步双模式随机关卡生成器（L型连通口袋雕刻 + 状态去重反向漫步 + 压缩回退解）
     * ============================================================================
     */
    const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));

    function generateSeedCode(len = 6) {
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let out = "";
      for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
      return out;
    }

    function hashSeed(str) {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    }

    function mulberry32(seedInt) {
      let a = seedInt >>> 0;
      return function() {
        let t = (a += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function packBlocksListToBigInt(blocksList) {
      let key = 0n;
      for (let i = 0; i < blocksList.length; i++) {
        const p = blocksList[i].pos;
        const packed12 = (p[0] & 15) | ((p[1] & 15) << 4) | ((p[2] & 15) << 8);
        key |= BigInt(packed12) << BigInt(i * 12);
      }
      return key;
    }

    // 经典模式专用生成器：保证 100% 生成可解且富有空间腾挪深度的随机残局
    async function generateClassicRandomLevelAsync(difficulty, cleanSeed) {
      const diffLabelMap = { easy: t().diffEasy, medium: t().diffMedium, hard: t().diffHard };
      const params = {
        easy:   { grids: [[3, 3, 3]], pocketDepth: 2, walkSteps: 28, minPar: 4, maxTry: 16 },
        medium: { grids: [[3, 3, 4], [4, 3, 3]], pocketDepth: 2, walkSteps: 44, minPar: 6, maxTry: 20 },
        hard:   { grids: [[3, 3, 4], [4, 3, 3]], pocketDepth: 2, walkSteps: 64, minPar: 8, maxTry: 24 }
      }[difficulty];

      let bestCandidate = null;
      let bestScore = -1;

      for (let attempt = 0; attempt < params.maxTry; attempt++) {
        if (attempt > 0 && attempt % 3 === 0) await yieldToBrowser();

        const rng = mulberry32(hashSeed(`classic:${difficulty}:${cleanSeed}#${attempt}`));
        const grid = [...params.grids[Math.floor(rng() * params.grids.length)]];
        const [GX, GY, GZ] = grid;

        // 1. 选定出口位置与 coreSize（保证至少有垂直滑行轴可供 core 撤离出口）
        const exitAxis = rng() < 0.72 ? "z" : "x";
        let coreSize, exitPos, exitDir;
        if (exitAxis === "z") {
          coreSize = [2, 2, 1];
          const ex = rng() < 0.5 ? 0 : GX - 2;
          const ey = rng() < 0.5 ? 0 : GY - 2;
          exitPos = [ex, ey, GZ - 1];
          exitDir = [0, 0, 1];
        } else {
          coreSize = [1, 2, 2];
          const ey = rng() < 0.5 ? 0 : GY - 2;
          const ez = rng() < 0.5 ? 0 : GZ - 2;
          exitPos = [GX - 1, ey, ez];
          exitDir = [1, 0, 0];
        }

        const exitDef = { pos: exitPos, size: coreSize, dir: exitDir };
        const occ = new Int8Array(GX * GY * GZ);
        const idxOf = (x, y, z) => x + GX * (y + GY * z);

        // 将 core 放置在出口处（反向漫步起点）
        const blocksList = [
          { id: "core", isCore: true, size: [...coreSize], pos: [...exitPos], color: PALETTE.core }
        ];
        for (let dx = 0; dx < coreSize[0]; dx++) {
          for (let dy = 0; dy < coreSize[1]; dy++) {
            for (let dz = 0; dz < coreSize[2]; dz++) {
              occ[idxOf(exitPos[0] + dx, exitPos[1] + dy, exitPos[2] + dz)] = 1;
            }
          }
        }

        // 2. 雕刻连通的 L 型自由口袋：
        // 沿与 exitDir 垂直的主滑行轴开辟至少 1 层完整空腔，使 core 首步必然能滑离 exitPos，
        // 同时让障碍滑块可横向切入 exitPos 制造多层阻挡
        const perpDirs = [];
        for (const [ax, ay, az] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const nx = exitPos[0] + ax, ny = exitPos[1] + ay, nz = exitPos[2] + az;
          if (nx >= 0 && ny >= 0 && nz >= 0 && nx + coreSize[0] <= GX && ny + coreSize[1] <= GY && nz + coreSize[2] <= GZ) {
            perpDirs.push([ax, ay, az]);
          }
        }
        const primaryAwayDir = perpDirs[Math.floor(rng() * perpDirs.length)];
        const awayCorePos = [
          exitPos[0] + primaryAwayDir[0],
          exitPos[1] + primaryAwayDir[1],
          exitPos[2] + primaryAwayDir[2]
        ];

        // 标记 awayCorePos 所占体素为预留空腔 (-1)
        for (let dx = 0; dx < coreSize[0]; dx++) {
          for (let dy = 0; dy < coreSize[1]; dy++) {
            for (let dz = 0; dz < coreSize[2]; dz++) {
              const cx = awayCorePos[0] + dx, cy = awayCorePos[1] + dy, cz = awayCorePos[2] + dz;
              if (occ[idxOf(cx, cy, cz)] === 0) occ[idxOf(cx, cy, cz)] = -1;
            }
          }
        }

        // 再沿正交方向延伸 2~3 个连通自由格，形成立体 L 型腾挪走廊
        const frontier = [];
        for (let x = 0; x < GX; x++) {
          for (let y = 0; y < GY; y++) {
            for (let z = 0; z < GZ; z++) {
              if (occ[idxOf(x, y, z)] === -1) {
                for (const [dx, dy, dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
                  const nx = x + dx, ny = y + dy, nz = z + dz;
                  if (nx >= 0 && ny >= 0 && nz >= 0 && nx < GX && ny < GY && nz < GZ && occ[idxOf(nx, ny, nz)] === 0) {
                    frontier.push([nx, ny, nz]);
                  }
                }
              }
            }
          }
        }
        for (let i = frontier.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [frontier[i], frontier[j]] = [frontier[j], frontier[i]];
        }
        const extraPocketCells = Math.min(frontier.length, difficulty === "easy" ? 3 : 2);
        for (let k = 0; k < extraPocketCells; k++) {
          const [fx, fy, fz] = frontier[k];
          occ[idxOf(fx, fy, fz)] = -1;
        }

        // 3. 在剩余未标记格子中填充 6~10 枚独立可移动建筑滑块（最多 1 枚 4 格扁板，其余为 1~2 格柱/梁/单元块）
        const remainCells = [];
        for (let x = 0; x < GX; x++) {
          for (let y = 0; y < GY; y++) {
            for (let z = 0; z < GZ; z++) {
              if (occ[idxOf(x, y, z)] === 0) remainCells.push([x, y, z]);
            }
          }
        }
        for (let i = remainCells.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [remainCells[i], remainCells[j]] = [remainCells[j], remainCells[i]];
        }

        let seq = 1;
        let plateUsed = false;
        const smallShapes = [[1, 2, 1], [2, 1, 1], [1, 1, 2], [1, 1, 1]];
        const plateShapes = [[2, 1, 2], [2, 2, 1], [1, 2, 2]];

        for (const [cx, cy, cz] of remainCells) {
          if (occ[idxOf(cx, cy, cz)] !== 0) continue;
          let chosenShp = [1, 1, 1];
          const shapePool = (!plateUsed && difficulty !== "easy" && rng() < 0.35)
            ? [...plateShapes, ...smallShapes]
            : smallShapes;
          const shuffled = [...shapePool].sort(() => rng() - 0.5);

          for (const shp of shuffled) {
            if (cx + shp[0] > GX || cy + shp[1] > GY || cz + shp[2] > GZ) continue;
            let ok = true;
            for (let dx = 0; dx < shp[0] && ok; dx++) {
              for (let dy = 0; dy < shp[1] && ok; dy++) {
                for (let dz = 0; dz < shp[2] && ok; dz++) {
                  if (occ[idxOf(cx + dx, cy + dy, cz + dz)] !== 0) ok = false;
                }
              }
            }
            if (ok) { chosenShp = shp; break; }
          }

          const vol = chosenShp[0] * chosenShp[1] * chosenShp[2];
          if (vol === 4) plateUsed = true;

          for (let dx = 0; dx < chosenShp[0]; dx++) {
            for (let dy = 0; dy < chosenShp[1]; dy++) {
              for (let dz = 0; dz < chosenShp[2]; dz++) {
                occ[idxOf(cx + dx, cy + dy, cz + dz)] = 1;
              }
            }
          }
          blocksList.push({
            id: `r${seq++}`,
            isCore: false,
            size: [...chosenShp],
            pos: [cx, cy, cz],
            color: vol === 1 ? PALETTE.clay : (vol === 4 ? PALETTE.ochre : (chosenShp[1] === 2 ? PALETTE.sage : PALETTE.slate))
          });
        }

        // 4. 状态去重反向随机漫步（优先把 core 推离出口、把障碍滑入出口区域）
        const ALL_DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
        const visitedKeys = new Set([packBlocksListToBigInt(blocksList)]);
        const scrambleMoves = [];
        let bestSnapshot = null;
        let bestSnapRank = -1;

        for (let step = 0; step < params.walkSteps; step++) {
          const candidates = [];
          for (let i = 0; i < blocksList.length; i++) {
            const b = blocksList[i];
            for (const dir of ALL_DIRS) {
              const nx = b.pos[0] + dir[0], ny = b.pos[1] + dir[1], nz = b.pos[2] + dir[2];
              if (nx < 0 || ny < 0 || nz < 0 || nx + b.size[0] > GX || ny + b.size[1] > GY || nz + b.size[2] > GZ) continue;
              let blocked = false;
              for (let j = 0; j < blocksList.length; j++) {
                if (i === j) continue;
                const o = blocksList[j];
                if (nx < o.pos[0] + o.size[0] && nx + b.size[0] > o.pos[0] &&
                    ny < o.pos[1] + o.size[1] && ny + b.size[1] > o.pos[1] &&
                    nz < o.pos[2] + o.size[2] && nz + b.size[2] > o.pos[2]) {
                  blocked = true;
                  break;
                }
              }
              if (blocked) continue;

              const oldPos = b.pos;
              b.pos = [nx, ny, nz];
              const nextKey = packBlocksListToBigInt(blocksList);
              b.pos = oldPos;

              if (visitedKeys.has(nextKey)) continue;

              let weight = 1.0;
              if (i === 0) {
                const oldD = Math.abs(b.pos[0] - exitPos[0]) + Math.abs(b.pos[1] - exitPos[1]) + Math.abs(b.pos[2] - exitPos[2]);
                const newD = Math.abs(nx - exitPos[0]) + Math.abs(ny - exitPos[1]) + Math.abs(nz - exitPos[2]);
                if (newD > oldD) weight *= 3.5;
              } else {
                const entersExit =
                  nx < exitPos[0] + coreSize[0] && nx + b.size[0] > exitPos[0] &&
                  ny < exitPos[1] + coreSize[1] && ny + b.size[1] > exitPos[1] &&
                  nz < exitPos[2] + coreSize[2] && nz + b.size[2] > exitPos[2];
                if (entersExit) weight *= 2.5;
              }
              candidates.push({ i, dir, nextKey, weight });
            }
          }

          if (candidates.length === 0) break;

          let sumW = 0;
          for (const c of candidates) sumW += c.weight;
          let r = rng() * sumW;
          let chosen = candidates[candidates.length - 1];
          for (const c of candidates) {
            r -= c.weight;
            if (r <= 0) { chosen = c; break; }
          }

          const blk = blocksList[chosen.i];
          blk.pos[0] += chosen.dir[0];
          blk.pos[1] += chosen.dir[1];
          blk.pos[2] += chosen.dir[2];
          visitedKeys.add(chosen.nextKey);
          scrambleMoves.push({ blockId: blk.id, dir: chosen.dir, steps: 1 });

          const c0 = blocksList[0];
          const coreDist = Math.abs(c0.pos[0] - exitPos[0]) + Math.abs(c0.pos[1] - exitPos[1]) + Math.abs(c0.pos[2] - exitPos[2]);
          if (coreDist > 0) {
            let exitBlockers = 0;
            for (let k = 1; k < blocksList.length; k++) {
              const o = blocksList[k];
              if (o.pos[0] < exitPos[0] + coreSize[0] && o.pos[0] + o.size[0] > exitPos[0] &&
                  o.pos[1] < exitPos[1] + coreSize[1] && o.pos[1] + o.size[1] > exitPos[1] &&
                  o.pos[2] < exitPos[2] + coreSize[2] && o.pos[2] + o.size[2] > exitPos[2]) {
                exitBlockers++;
              }
            }
            const rank = coreDist * 4 + exitBlockers * 3 + scrambleMoves.length * 0.25;
            if (rank > bestSnapRank) {
              bestSnapRank = rank;
              bestSnapshot = {
                blocks: blocksList.map(b => ({ ...b, pos: [...b.pos], size: [...b.size] }))
              };
            }
          }
        }

        if (!bestSnapshot) continue;

        // 5. 求解器校准：只接受精确解。逆向打乱序列长度不等于难度（可能虚高数倍），
        //    绝不能当作 par；求解失败就放弃这个候选，继续尝试下一个盘面。
        const sol = solveBitPackedBFS(grid, bestSnapshot.blocks, exitDef, 180000, "tmp", false, 180);
        if (!sol || !sol.exact || sol.moves.length < 1) continue;
        const finalMoves = sol.moves;
        const isExact = true;

        if (finalMoves.length >= 1) {
          const lvlObj = {
            id: `rand_classic_${difficulty}_${cleanSeed}`,
            isRandom: true,
            num: "🎲",
            seed: cleanSeed,
            difficulty,
            title: t().randLevelTitle(false, diffLabelMap[difficulty], cleanSeed),
            grid,
            exit: exitDef,
            blocks: bestSnapshot.blocks,
            precomputedPar: finalMoves.length,
            parIsExact: isExact
          };
          if (finalMoves.length >= params.minPar) return lvlObj;
          if (finalMoves.length > bestScore) {
            bestScore = finalMoves.length;
            bestCandidate = lvlObj;
          }
        }
      }

      return bestCandidate;
    }

    // 重力模式专用生成器：构建多层垂直支撑塌落结构并保证 100% 可解
    async function generateGravityRandomLevelAsync(difficulty, cleanSeed) {
      const diffLabelMap = { easy: t().diffEasy, medium: t().diffMedium, hard: t().diffHard };
      const params = {
        easy:   { grids: [[3, 3, 3]], extra: 3, walkSteps: 28, minPar: 4, maxTry: 12, bfsCap: 80000 },
        medium: { grids: [[3, 3, 4], [4, 3, 3]], extra: 4, walkSteps: 40, minPar: 6, maxTry: 14, bfsCap: 120000 },
        hard:   { grids: [[4, 3, 3], [4, 3, 4]], extra: 5, walkSteps: 54, minPar: 8, maxTry: 16, bfsCap: 150000 }
      }[difficulty];

      let bestLevel = null;
      let bestPar = -1;

      for (let attempt = 0; attempt < params.maxTry; attempt++) {
        if (attempt > 0 && attempt % 3 === 0) await yieldToBrowser();

        const rng = mulberry32(hashSeed(`gravity:${difficulty}:${cleanSeed}#${attempt}`));
        const grid = [...params.grids[Math.floor(rng() * params.grids.length)]];
        const [GX, GY, GZ] = grid;

        const exitAxis = rng() < 0.7 ? "z" : "x";
        let coreSize, exitPos, exitDir;
        if (exitAxis === "z") {
          coreSize = [2, 2, 1];
          const ex = Math.floor(rng() * (GX - coreSize[0] + 1));
          exitPos = [ex, 0, GZ - coreSize[2]];
          exitDir = [0, 0, 1];
        } else {
          coreSize = [1, 2, 2];
          const ez = Math.floor(rng() * (GZ - coreSize[2] + 1));
          exitPos = [GX - coreSize[0], 0, ez];
          exitDir = [1, 0, 0];
        }

        const exitDef = { pos: exitPos, size: coreSize, dir: exitDir };
        const occ = new Int8Array(GX * GY * GZ);
        const idxOf = (x, y, z) => x + GX * (y + GY * z);

        const blocksList = [];
        let seq = 1;

        const liftY = (difficulty === "hard" && GY >= 4 && rng() < 0.45) ? 2 : 1;
        const startX = Math.max(0, Math.min(GX - coreSize[0], exitPos[0] + (rng() < 0.5 ? -1 : 1)));
        const startZ = Math.max(0, Math.min(GZ - coreSize[2], exitPos[2] - 1));
        const corePos = [startX, liftY, startZ];

        blocksList.push({ id: "core", isCore: true, size: [...coreSize], pos: corePos, color: PALETTE.core });
        for (let dx = 0; dx < coreSize[0]; dx++) {
          for (let dy = 0; dy < coreSize[1]; dy++) {
            for (let dz = 0; dz < coreSize[2]; dz++) {
              occ[idxOf(corePos[0] + dx, corePos[1] + dy, corePos[2] + dz)] = 1;
            }
          }
        }

        for (let y = 0; y < liftY; y++) {
          const supColor = y === 0 ? PALETTE.slate : PALETTE.ochre;
          blocksList.push({
            id: `g${seq++}`,
            isCore: false,
            // 支撑块必须只占 1 层：沿用 coreSize 的高度会与 liftY 处的核心重叠
            size: [coreSize[0], 1, coreSize[2]],
            pos: [corePos[0], y, corePos[2]],
            color: supColor
          });
          for (let dx = 0; dx < coreSize[0]; dx++) {
            for (let dz = 0; dz < coreSize[2]; dz++) {
              occ[idxOf(corePos[0] + dx, y, corePos[2] + dz)] = 1;
            }
          }
        }

        const shapes = [[1, 2, 1], [1, 1, 2], [2, 1, 1], [1, 1, 1]];
        let placed = 0;
        for (let t = 0; t < 28 && placed < params.extra; t++) {
          const shp = shapes[Math.floor(rng() * shapes.length)];
          const px = Math.floor(rng() * (GX - shp[0] + 1));
          const pz = Math.floor(rng() * (GZ - shp[2] + 1));
          let fits = true;
          for (let dx = 0; dx < shp[0] && fits; dx++) {
            for (let dy = 0; dy < shp[1] && fits; dy++) {
              for (let dz = 0; dz < shp[2] && fits; dz++) {
                if (occ[idxOf(px + dx, dy, pz + dz)] !== 0) fits = false;
              }
            }
          }
          if (!fits) continue;
          let floorFree = 0;
          for (let x = 0; x < GX; x++) for (let z = 0; z < GZ; z++) if (occ[idxOf(x, 0, z)] === 0) floorFree++;
          if (floorFree - shp[0] * shp[2] < 4) continue;

          for (let dx = 0; dx < shp[0]; dx++) {
            for (let dy = 0; dy < shp[1]; dy++) {
              for (let dz = 0; dz < shp[2]; dz++) {
                occ[idxOf(px + dx, dy, pz + dz)] = 1;
              }
            }
          }
          const vol = shp[0] * shp[1] * shp[2];
          blocksList.push({
            id: `g${seq++}`,
            isCore: false,
            size: [...shp],
            pos: [px, 0, pz],
            color: vol === 1 ? PALETTE.clay : (shp[1] === 2 ? PALETTE.sage : PALETTE.slate)
          });
          placed++;
        }

        const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
        const seenStates = new Set([packBlocksListToBigInt(blocksList)]);
        const topSnapshots = [];

        const scoreSnapshot = (blks) => {
          const core = blks[0];
          const dist = Math.abs(core.pos[0] - exitPos[0]) + Math.abs(core.pos[1] - exitPos[1]) + Math.abs(core.pos[2] - exitPos[2]);
          let corridorBlockers = 0;
          for (let i = 1; i < blks.length; i++) {
            const b = blks[i];
            if (b.pos[0] < exitPos[0] + coreSize[0] && b.pos[0] + b.size[0] > exitPos[0] &&
                b.pos[2] < exitPos[2] + coreSize[2] && b.pos[2] + b.size[2] > exitPos[2]) {
              corridorBlockers++;
            }
          }
          return dist * 3.0 + core.pos[1] * 4.5 + corridorBlockers * 2.2;
        };

        for (let step = 0; step < params.walkSteps; step++) {
          const candidates = [];
          for (let i = 0; i < blocksList.length; i++) {
            const b = blocksList[i];
            for (const dir of DIRS) {
              const nx = b.pos[0] + dir[0], ny = b.pos[1], nz = b.pos[2] + dir[2];
              if (nx < 0 || nz < 0 || nx + b.size[0] > GX || nz + b.size[2] > GZ) continue;
              let blocked = false;
              for (let j = 0; j < blocksList.length; j++) {
                if (i === j) continue;
                const o = blocksList[j];
                if (nx < o.pos[0] + o.size[0] && nx + b.size[0] > o.pos[0] &&
                    ny < o.pos[1] + o.size[1] && ny + b.size[1] > o.pos[1] &&
                    nz < o.pos[2] + o.size[2] && nz + b.size[2] > o.pos[2]) {
                  blocked = true;
                  break;
                }
              }
              if (blocked) continue;

              if (ny > 0) {
                let supported = false;
                for (let j = 0; j < blocksList.length; j++) {
                  if (i === j) continue;
                  const o = blocksList[j];
                  if (o.pos[1] + o.size[1] === ny &&
                      nx < o.pos[0] + o.size[0] && nx + b.size[0] > o.pos[0] &&
                      nz < o.pos[2] + o.size[2] && nz + b.size[2] > o.pos[2]) {
                    supported = true;
                    break;
                  }
                }
                if (!supported) continue;
              }
              let orphanAbove = false;
              const topY = b.pos[1] + b.size[1];
              for (let j = 0; j < blocksList.length; j++) {
                if (i === j) continue;
                const up = blocksList[j];
                if (up.pos[1] !== topY) continue;
                let stillSup = false;
                if (nx < up.pos[0] + up.size[0] && nx + b.size[0] > up.pos[0] &&
                    nz < up.pos[2] + up.size[2] && nz + b.size[2] > up.pos[2]) {
                  stillSup = true;
                }
                for (let k = 0; k < blocksList.length && !stillSup; k++) {
                  if (k === i || k === j) continue;
                  const sup = blocksList[k];
                  if (sup.pos[1] + sup.size[1] === topY &&
                      sup.pos[0] < up.pos[0] + up.size[0] && sup.pos[0] + sup.size[0] > up.pos[0] &&
                      sup.pos[2] < up.pos[2] + up.size[2] && sup.pos[2] + sup.size[2] > up.pos[2]) {
                    stillSup = true;
                  }
                }
                if (!stillSup) { orphanAbove = true; break; }
              }
              if (orphanAbove) continue;

              const oldPos = b.pos;
              b.pos = [nx, ny, nz];
              const nextKey = packBlocksListToBigInt(blocksList);
              b.pos = oldPos;

              const isNovel = !seenStates.has(nextKey);
              let weight = isNovel ? 2.5 : 0.4;
              if (i === 0) {
                const oldD = Math.abs(b.pos[0] - exitPos[0]) + Math.abs(b.pos[1] - exitPos[1]) + Math.abs(b.pos[2] - exitPos[2]);
                const newD = Math.abs(nx - exitPos[0]) + Math.abs(ny - exitPos[1]) + Math.abs(nz - exitPos[2]);
                if (newD > oldD) weight += 2.2;
              }
              candidates.push({ i, dir, nextKey, weight });
            }
          }

          if (candidates.length === 0) break;
          let sumW = 0;
          for (const c of candidates) sumW += c.weight;
          let r = rng() * sumW;
          let chosen = candidates[candidates.length - 1];
          for (const c of candidates) {
            r -= c.weight;
            if (r <= 0) { chosen = c; break; }
          }

          blocksList[chosen.i].pos[0] += chosen.dir[0];
          blocksList[chosen.i].pos[2] += chosen.dir[2];
          // 与运行时一致：每次水平移动后立即结算重力沉降，避免生成悬空初始盘面
          settleBlocksGravity(blocksList);
          seenStates.add(packBlocksListToBigInt(blocksList));

          const c0 = blocksList[0];
          if (!(c0.pos[0] === exitPos[0] && c0.pos[1] === exitPos[1] && c0.pos[2] === exitPos[2])) {
            const sc = scoreSnapshot(blocksList) + rng() * 1.5;
            topSnapshots.push({
              score: sc,
              blocks: blocksList.map(blk => ({ ...blk, pos: [...blk.pos], size: [...blk.size] }))
            });
            topSnapshots.sort((a, b) => b.score - a.score);
            if (topSnapshots.length > 3) topSnapshots.length = 3;
          }
        }

        // 先检查生成的初始多米诺结构本身（防止 walkSteps 0 步时遗漏可解盘面）
        topSnapshots.push({
          score: 0,
          blocks: blocksList.map(blk => ({ ...blk, pos: [...blk.pos], size: [...blk.size] }))
        });

        for (const snap of topSnapshots) {
          const sol = solveBitPackedBFS(grid, snap.blocks, exitDef, params.bfsCap, "tmp", true, 65);
          if (sol && sol.moves.length >= 2) {
            const lvlObj = {
              id: `rand_gravity_${difficulty}_${cleanSeed}`,
              isRandom: true,
              num: "🎲",
              seed: cleanSeed,
              difficulty,
              title: t().randLevelTitle(true, diffLabelMap[difficulty], cleanSeed),
              grid,
              exit: exitDef,
              blocks: snap.blocks,
              precomputedPar: sol.moves.length,
              parIsExact: sol.exact
            };
            if (sol.moves.length >= params.minPar) return lvlObj;
            if (sol.moves.length > bestPar) {
              bestPar = sol.moves.length;
              bestLevel = lvlObj;
            }
          }
        }
      }

      return bestLevel;
    }

    // 生成已迁移到 src/core/generator + generator.worker；
    // 这里只补 UI 需要的本地化标题，调用方保持不变。
    async function generateRandomLevelAsync(mode, difficulty, rawSeed) {
      const cleanSeed = normalizeSeed(rawSeed);
      const lvl = await generateAsync(mode, difficulty, cleanSeed);
      if (!lvl) return null;
      const diffLabelMap = { easy: t().diffEasy, medium: t().diffMedium, hard: t().diffHard };
      lvl.title = t().randLevelTitle(mode === "gravity", diffLabelMap[difficulty], cleanSeed);
      return lvl;
    }

    /**
     * ============================================================================
     * 7. Three.js 场景初始化与外链加载失败降级防护
     * ============================================================================
     */
    document.getElementById("btn-reload-page").addEventListener("click", () => window.location.reload());

    if (typeof THREE === "undefined" || typeof THREE.OrbitControls === "undefined") {
      const fb = document.getElementById("fallback-banner");
      fb.classList.add("visible");
      if (currentLang === "en") {
        document.getElementById("fb-title").textContent = "3D Engine Failed to Load";
        document.getElementById("fb-desc").textContent = "Unable to load Three.js or WebGL is unavailable. Please check your internet connection and reload.";
      }
    } else {
      const container = document.getElementById("canvas-container");
      const scene = new THREE.Scene();

      const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
      camera.position.set(7.2, 6.2, 8.4);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.outputEncoding = THREE.sRGBEncoding;
      container.appendChild(renderer.domElement);

      renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());
      renderer.domElement.addEventListener("webglcontextlost", (e) => e.preventDefault(), false);
      renderer.domElement.addEventListener("webglcontextrestored", () => {
        renderer.shadowMap.needsUpdate = true;
        blocks.forEach(b => {
          if (b.mesh && b.mesh.material) b.mesh.material.needsUpdate = true;
        });
        refreshVisualGuides();
      }, false);

      const grainTexture = createArchitecturalGrainTexture();

      const boardGroup = new THREE.Group();
      const blockGroup = new THREE.Group();
      const ghostGroup = new THREE.Group();
      const projGroup = new THREE.Group();
      const particleGroup = new THREE.Group();
      scene.add(boardGroup, projGroup, blockGroup, ghostGroup, particleGroup);

      const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0xcfc4b4, 0.74);
      scene.add(hemiLight);

      const dirLight = new THREE.DirectionalLight(0xfff6e8, 0.86);
      dirLight.position.set(7.5, 13.5, 9.0);
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(2048, 2048);
      dirLight.shadow.camera.near = 1;
      dirLight.shadow.camera.far = 36;
      const sBound = 12;
      dirLight.shadow.camera.left = -sBound;
      dirLight.shadow.camera.right = sBound;
      dirLight.shadow.camera.top = sBound;
      dirLight.shadow.camera.bottom = -sBound;
      dirLight.shadow.bias = -0.0005;
      scene.add(dirLight);

      const fillLight = new THREE.DirectionalLight(0xd8e3f0, 0.28);
      fillLight.position.set(-8, -4, -6);
      scene.add(fillLight);

      const controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.07;
      controls.enablePan = false;
      controls.minDistance = 4.5;
      controls.maxDistance = 21;

      // 按需渲染：场景静止时跳过 render，降低移动端发热与耗电
      let needsRender = true;
      controls.addEventListener("change", () => { needsRender = true; });

      /**
       * ============================================================================
       * 8. 核心游戏状态、静态教学路径匹配与建筑棋盘构建
       * ============================================================================
       */
      const VALID_DIFFS = ["easy", "medium", "hard"];
      const rawSavedDiff = safeGet(`${STORAGE_KEY_PREFIX}difficulty`, "medium");
      let currentDifficulty = VALID_DIFFS.includes(rawSavedDiff) ? rawSavedDiff : "medium";

      let gameMode = "classic";
      let activeLevel = CLASSIC_LEVELS[0];
      let currentLevelIdx = 0;
      let gridSize = [3, 3, 3];
      let exitDef = null;
      let blocks = [];
      let history = [];
      let moveCount = 0;
      let isWinning = false;
      let isGenerating = false;
      let celebrationParticles = [];

      let elapsedSeconds = 0;
      let timerRunning = false;

      let tutorialActive = false;
      let tutorialTrace = [];
      let selectedId = null;
      let hoveredId = null;
      let hoveredGhostAction = null;
      let hintMove = null;
      let targetExplodeFactor = 0;
      let visualExplodeFactor = 0;
      let activeLayer = -1;
      let xrayMode = safeGet(`${STORAGE_KEY_PREFIX}xray`, "false") === "true";
      let targetCameraPos = null;
      let targetControlsTarget = null;
      let boardExplodeRefs = null;
      let toastTimeout = null;
      let lastCamDirtyKey = "";

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const activePointers = new Set();
      let dragState = null;

      const isGravityMode = () => gameMode === "gravity";
      const getLevelPool = () => (isGravityMode() ? GRAVITY_LEVELS : CLASSIC_LEVELS);
      // 窄屏状态条只有单行，默认提示改用短版（完整文案仍在 title 中）
      const isNarrowUI = () => window.innerWidth <= 640;
      const defaultTipText = () => {
        const d = t();
        return isNarrowUI()
          ? (isGravityMode() ? d.defaultTipGravityShort : d.defaultTipClassicShort)
          : (isGravityMode() ? d.defaultTipGravity : d.defaultTipClassic);
      };

      function getResponsiveCameraScale() {
        const aspect = window.innerWidth / Math.max(1, window.innerHeight);
        return aspect < 0.85 ? Math.min(1.42, 0.96 / Math.max(0.52, aspect)) : 1.0;
      }

      function formatTime(sec) {
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      }

      setInterval(() => {
        if (timerRunning && !isWinning) {
          elapsedSeconds++;
          document.getElementById("stat-timer").textContent = formatTime(elapsedSeconds);
        }
      }, 1000);

      function getBlockDisplayName(blockId) {
        const dict = t();
        return dict.blockNames[blockId] || blockId.toUpperCase();
      }

      function dirToText(dir) {
        const key = `${dir[0] > 0 ? "+x" : dir[0] < 0 ? "-x" : dir[2] > 0 ? "+z" : dir[2] < 0 ? "-z" : dir[1] > 0 ? "+y" : "-y"}`;
        return t().dirMap[key] || key;
      }

      // 退出教学时恢复默认状态提示，避免状态胶囊永远停在最后一条教学文案上
      function exitStaticTutorial(restoreTip = true) {
        tutorialActive = false;
        hintMove = null;
        if (!restoreTip || isWinning) return;
        const dict = t();
        showToast(defaultTipText(), 0);
      }

      // 静态教学路径比对：逐条比对已执行动作，避免"移动别的块/绕路回原位"被误判为按路径前进
      function evaluateStaticTutorial(autoHighlight = true) {
        if (!tutorialActive || isWinning) return false;
        const pathTable = activeLevel.tutorialType === "c01"
          ? C01_PATH
          : (activeLevel.tutorialType === "g01" ? G01_PATH : null);
        if (!pathTable) {
          exitStaticTutorial(false);
          return false;
        }

        const stepIdx = tutorialTrace.length;
        if (stepIdx >= pathTable.length) {
          exitStaticTutorial(false);
          return false;
        }

        // 已执行的每一步都必须与教学路径前缀完全一致
        const onTrack = tutorialTrace.every((m, i) => {
          const exp = pathTable[i];
          return m.blockId === exp.blockId &&
            m.dir[0] === exp.dir[0] && m.dir[1] === exp.dir[1] && m.dir[2] === exp.dir[2] &&
            m.steps === exp.steps;
        });
        if (!onTrack) {
          exitStaticTutorial(true);
          return false;
        }

        const expected = pathTable[stepIdx];
        const stepAction = { blockId: expected.blockId, dir: expected.dir, steps: expected.steps };
        if (autoHighlight) {
          hintMove = stepAction;
          if (!selectedId) selectedId = expected.blockId;
        }
        const dict = t();
        const modeTag = activeLevel.tutorialType === "c01" ? dict.tutClassicTag : dict.tutGravityTag;
        const msg = (isNarrowUI() ? dict.tutStepMsgShort : dict.tutStepMsg)(
          modeTag,
          stepIdx + 1,
          pathTable.length,
          getBlockDisplayName(expected.blockId),
          dirToText(expected.dir),
          expected.steps
        );
        showToast(msg, 0, "tutorial");
        return true;
      }

      function showToast(msg, duration = 2600, tone = "default") {
        const toastEl = document.getElementById("status-toast");
        const pill = document.getElementById("mode-pill");
        const textEl = document.getElementById("status-text");
        const dict = t();

        if (isGravityMode()) {
          pill.textContent = dict.pillGravity;
          pill.className = "mode-pill gravity";
        } else {
          pill.textContent = dict.pillClassic;
          pill.className = "mode-pill";
        }

        toastEl.classList.remove("warn", "tutorial");
        if (tone === "warn") toastEl.classList.add("warn");
        else if (tone === "tutorial") toastEl.classList.add("tutorial");

        textEl.textContent = msg;
        // 移动端状态条被压缩为单行，完整文案保留在 title 中
        textEl.title = msg;
        if (toastTimeout) clearTimeout(toastTimeout);
        if (duration > 0) {
          toastTimeout = setTimeout(() => {
            if (isGenerating || isWinning) return;
            if (tutorialActive && evaluateStaticTutorial(false)) return;
            toastEl.classList.remove("warn", "tutorial");
            textEl.textContent = defaultTipText();
            textEl.title = textEl.textContent;
          }, duration);
        }
      }

      function gridToWorld(pos, size) {
        return new THREE.Vector3(
          pos[0] + size[0] / 2 - gridSize[0] / 2,
          pos[1] + size[1] / 2,
          pos[2] + size[2] / 2 - gridSize[2] / 2
        );
      }

      function getExplodeOffset(pos, size, factor = visualExplodeFactor) {
        const base = gridToWorld(pos, size);
        return new THREE.Vector3(
          base.x * (factor * 0.42),
          pos[1] * (factor * 0.46),
          base.z * (factor * 0.42)
        );
      }

      function getExplodedWorldPos(pos, size, factor = visualExplodeFactor) {
        return gridToWorld(pos, size).add(getExplodeOffset(pos, size, factor));
      }

      function updateBoardExplodeTransform(factor = visualExplodeFactor) {
        if (!boardExplodeRefs) return;
        const [GX, GY, GZ] = gridSize;
        const scaleXZ = 1 + factor * 0.42;
        const expandedH = GY + (GY - 1) * (factor * 0.46);
        const scaleY = expandedH / GY;

        const { wireframe, floorGridLines, floorRim, baseGroup, exitTileBorder, exitTileTint, exitBrackets, archGroup } = boardExplodeRefs;
        if (wireframe) {
          wireframe.scale.set(scaleXZ, scaleY, scaleXZ);
          wireframe.position.set(0, expandedH / 2, 0);
        }
        if (floorGridLines) floorGridLines.scale.set(scaleXZ, 1, scaleXZ);
        if (floorRim) floorRim.scale.set(scaleXZ, 1, scaleXZ);
        if (baseGroup) baseGroup.scale.set(scaleXZ, 1, scaleXZ);

        if (exitDef) {
          const eCenterBase = gridToWorld(exitDef.pos, exitDef.size);
          const eCenterExp = getExplodedWorldPos(exitDef.pos, exitDef.size, factor);
          if (exitTileBorder) exitTileBorder.position.set(eCenterBase.x * scaleXZ, 0.003, eCenterBase.z * scaleXZ);
          if (exitTileTint) exitTileTint.position.set(eCenterBase.x * scaleXZ, 0.0025, eCenterBase.z * scaleXZ);
          if (exitBrackets) exitBrackets.position.copy(eCenterExp);
          if (archGroup) {
            const dirVec = new THREE.Vector3(...exitDef.dir).normalize();
            archGroup.position.set(
              dirVec.x !== 0 ? (dirVec.x * (GX / 2) * scaleXZ) : eCenterExp.x,
              eCenterExp.y,
              dirVec.z !== 0 ? (dirVec.z * (GZ / 2) * scaleXZ) : eCenterExp.z
            );
          }
        }
      }

      function setExplodeFactor(val, immediate = false) {
        targetExplodeFactor = Math.max(0, Math.min(1, val));
        if (immediate) {
          visualExplodeFactor = targetExplodeFactor;
          updateBoardExplodeTransform(visualExplodeFactor);
        }
        document.getElementById("explode-slider").value = String(targetExplodeFactor);
        document.getElementById("btn-explode-reset").disabled = targetExplodeFactor <= 0.001;
        refreshVisualGuides();
      }

      function rebuildLayerSlicerButtons() {
        const containerEl = document.getElementById("layer-slicer");
        const dict = t();
        const maxLayers = gridSize[1];
        containerEl.innerHTML = `<span class="dock-label">${dict.lblLayer}</span>`;

        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.dataset.layer = "-1";
        allBtn.className = `ui-btn dock-btn${activeLayer === -1 ? " active" : ""}`;
        allBtn.textContent = dict.layerAll;
        containerEl.appendChild(allBtn);

        for (let y = 0; y < maxLayers; y++) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.layer = String(y);
          btn.className = `ui-btn dock-btn${activeLayer === y ? " active" : ""}`;
          btn.textContent = `Y=${y}`;
          containerEl.appendChild(btn);
        }

        containerEl.querySelectorAll("button").forEach(btn => {
          btn.addEventListener("click", () => {
            containerEl.querySelectorAll("button").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            activeLayer = Number(btn.dataset.layer);
            refreshVisualGuides();
            updateSettingsBadge();
          });
        });
      }

      function buildArchitectureBoard() {
        const [GX, GY, GZ] = gridSize;
        const refs = {
          wireframe: null,
          floorGridLines: null,
          floorRim: null,
          baseGroup: null,
          exitTileBorder: null,
          exitTileTint: null,
          exitBrackets: null,
          archGroup: null
        };

        const shadowSpan = Math.max(GX, GZ) + 20;
        const shadowReceiver = new THREE.Mesh(
          new THREE.PlaneGeometry(shadowSpan, shadowSpan),
          new THREE.ShadowMaterial({ opacity: 0.085 })
        );
        shadowReceiver.rotation.x = -Math.PI / 2;
        shadowReceiver.position.set(0, isGravityMode() ? -0.242 : -0.02, 0);
        shadowReceiver.receiveShadow = true;
        boardGroup.add(shadowReceiver);

        if (isGravityMode()) {
          const baseGroup = new THREE.Group();
          const baseW = GX + 0.52;
          const baseD = GZ + 0.52;
          const baseGeom = createSolidChamferedBoxGeometry(baseW, 0.22, baseD, 0.045);
          const baseMat = new THREE.MeshStandardMaterial({
            color: 0xe2d9cd,
            map: grainTexture,
            roughness: 0.85,
            flatShading: true,
            transparent: false,
            opacity: 1.0,
            depthWrite: true
          });
          const baseMesh = new THREE.Mesh(baseGeom, baseMat);
          baseMesh.position.set(0, -0.12, 0);
          baseMesh.receiveShadow = true;
          baseMesh.frustumCulled = false;
          baseGroup.add(baseMesh);
          boardGroup.add(baseGroup);
          refs.baseGroup = baseGroup;
        }

        const floorRim = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(GX, GZ)),
          new THREE.LineBasicMaterial({ color: 0x6e6358, transparent: true, opacity: 0.52, depthWrite: false })
        );
        floorRim.rotation.x = -Math.PI / 2;
        floorRim.position.set(0, 0.002, 0);
        boardGroup.add(floorRim);
        refs.floorRim = floorRim;

        const gridPts = [];
        for (let x = 0; x <= GX; x++) {
          const wx = x - GX / 2;
          gridPts.push(wx, 0.0015, -GZ / 2, wx, 0.0015, GZ / 2);
        }
        for (let z = 0; z <= GZ; z++) {
          const wz = z - GZ / 2;
          gridPts.push(-GX / 2, 0.0015, wz, GX / 2, 0.0015, wz);
        }
        const floorGridGeom = new THREE.BufferGeometry();
        floorGridGeom.setAttribute("position", new THREE.Float32BufferAttribute(gridPts, 3));
        const floorGridLines = new THREE.LineSegments(
          floorGridGeom,
          new THREE.LineBasicMaterial({ color: 0x7a6f63, transparent: true, opacity: 0.22, depthWrite: false })
        );
        boardGroup.add(floorGridLines);
        refs.floorGridLines = floorGridLines;

        const boxGeom = new THREE.BoxGeometry(GX, GY, GZ);
        const wireframe = new THREE.LineSegments(
          new THREE.EdgesGeometry(boxGeom),
          new THREE.LineBasicMaterial({ color: 0x756a5e, transparent: true, opacity: 0.42, depthWrite: false })
        );
        wireframe.position.set(0, GY / 2, 0);
        boardGroup.add(wireframe);
        refs.wireframe = wireframe;
        boxGeom.dispose();

        const eCenter = gridToWorld(exitDef.pos, exitDef.size);
        const tileW = exitDef.size[0] - 0.06;
        const tileD = exitDef.size[2] - 0.06;

        const tileTint = new THREE.Mesh(
          new THREE.PlaneGeometry(tileW, tileD),
          new THREE.MeshBasicMaterial({ color: 0xd99b26, transparent: true, opacity: 0.18, depthWrite: false })
        );
        tileTint.rotation.x = -Math.PI / 2;
        tileTint.position.set(eCenter.x, 0.0025, eCenter.z);
        boardGroup.add(tileTint);
        refs.exitTileTint = tileTint;

        const tileBorder = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(tileW, tileD)),
          new THREE.LineBasicMaterial({ color: 0xc87d1a, transparent: true, opacity: 0.72, depthWrite: false })
        );
        tileBorder.rotation.x = -Math.PI / 2;
        tileBorder.position.set(eCenter.x, 0.003, eCenter.z);
        boardGroup.add(tileBorder);
        refs.exitTileBorder = tileBorder;

        const brackets = createVolumeCornerBrackets(
          exitDef.size[0] - 0.04,
          exitDef.size[1] - 0.04,
          exitDef.size[2] - 0.04,
          0xc87d1a,
          0.74
        );
        brackets.position.copy(eCenter);
        boardGroup.add(brackets);
        refs.exitBrackets = brackets;

        const dirVec = new THREE.Vector3(...exitDef.dir).normalize();
        const gateCenter = eCenter.clone().add(new THREE.Vector3(
          dirVec.x * (exitDef.size[0] / 2),
          dirVec.y * (exitDef.size[1] / 2),
          dirVec.z * (exitDef.size[2] / 2)
        ));
        const openW = dirVec.x !== 0 ? exitDef.size[2] : exitDef.size[0];
        const openH = exitDef.size[1];

        const archGroup = new THREE.Group();
        archGroup.position.copy(gateCenter);
        archGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirVec);

        const frameT = 0.06;
        const frameD = 0.072;
        const frameZ = frameD / 2 + 0.02;
        const frameMat = new THREE.MeshStandardMaterial({
          color: 0xd99b26,
          emissive: 0x5c3b06,
          roughness: 0.32,
          metalness: 0.25,
          flatShading: true,
          transparent: false,
          opacity: 1.0,
          depthWrite: true
        });

        const leftBar = new THREE.Mesh(new THREE.BoxGeometry(frameT, openH + frameT, frameD), frameMat);
        leftBar.position.set(-openW / 2 - frameT / 2, frameT / 2, frameZ);
        const rightBar = new THREE.Mesh(new THREE.BoxGeometry(frameT, openH + frameT, frameD), frameMat);
        rightBar.position.set(openW / 2 + frameT / 2, frameT / 2, frameZ);
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(openW + frameT * 2, frameT, frameD), frameMat);
        topBar.position.set(0, openH / 2 + frameT / 2, frameZ);
        const sillBar = new THREE.Mesh(new THREE.BoxGeometry(openW + frameT * 2, 0.038, frameD + 0.02), frameMat);
        sillBar.position.set(0, -openH / 2 + 0.019, frameZ);

        const arrowGeom = new THREE.ConeGeometry(0.14, 0.26, 3);
        arrowGeom.rotateX(Math.PI / 2);
        const arrowMesh = new THREE.Mesh(
          arrowGeom,
          new THREE.MeshBasicMaterial({ color: 0xd99b26, transparent: true, opacity: 0.85, depthWrite: false })
        );
        arrowMesh.position.set(0, -openH / 2 + 0.03, frameZ + 0.28);

        archGroup.add(leftBar, rightBar, topBar, sillBar, arrowMesh);
        boardGroup.add(archGroup);
        refs.archGroup = archGroup;
        boardExplodeRefs = refs;
      }

      function populateLevelDropdown() {
        const select = document.getElementById("level-select");
        const dict = t();
        select.innerHTML = "";
        const pool = getLevelPool();
        pool.forEach((lvl, idx) => {
          const opt = document.createElement("option");
          opt.value = String(idx);
          const saved = safeGet(`${STORAGE_KEY_PREFIX}${gameMode}_best_${lvl.id}`);
          const localizedName = dict.levels[lvl.id] || lvl.id;
          opt.textContent = `${lvl.num} · ${localizedName}${saved ? ` (★${saved})` : ""}`;
          select.appendChild(opt);
        });
        if (activeLevel.isRandom) {
          const randOpt = document.createElement("option");
          randOpt.value = "random";
          const diffLabel = { easy: dict.diffEasy, medium: dict.diffMedium, hard: dict.diffHard }[activeLevel.difficulty] || "";
          randOpt.textContent = dict.randLevelTitle(isGravityMode(), diffLabel, activeLevel.seed);
          select.appendChild(randOpt);
          select.value = "random";
        } else {
          select.value = String(currentLevelIdx);
        }
        const opts = select.options || [];
        const cur = opts[select.selectedIndex];
        select.title = cur ? cur.textContent : "";
        refreshStyledSelect("level-select");
        updateSettingsBadge();
      }

      function updateStatsUI() {
        const dict = t();
        const isExact = activeLevel.parIsExact !== false;
        document.getElementById("lbl-par").textContent = isExact ? dict.lblParExact : dict.lblParApprox;
        document.getElementById("win-lbl-par").textContent = isExact ? dict.winParExact : dict.winParApprox;

        document.getElementById("stat-moves").textContent = String(moveCount);
        document.getElementById("stat-par").textContent = activeLevel.precomputedPar ? String(activeLevel.precomputedPar) : "--";
        const best = safeGet(`${STORAGE_KEY_PREFIX}${gameMode}_best_${activeLevel.id}`);
        document.getElementById("stat-best").textContent = best || "--";
        document.getElementById("btn-undo").disabled = history.length === 0;
      }

      function applyCameraPreset(view) {
        document.querySelectorAll("#camera-presets button").forEach(b => {
          b.classList.toggle("active", b.dataset.view === view);
        });
        const cy = gridSize[1] / 2;
        const maxDim = Math.max(gridSize[0], gridSize[1], gridSize[2]);
        const sc = Math.max(0.88, maxDim / 3.2) * getResponsiveCameraScale();
        const presets = {
          iso:    new THREE.Vector3(7.1 * sc, 6.2 * sc, 8.3 * sc),
          front:  new THREE.Vector3(0, cy + 0.6, 10.2 * sc),
          side:   new THREE.Vector3(10.2 * sc, cy + 0.6, 0),
          top:    new THREE.Vector3(0.01, 11.2 * sc, 0.6),
          bottom: new THREE.Vector3(5.6 * sc, -4.8 * sc, 6.4 * sc)
        };
        targetCameraPos = presets[view] || presets.iso;
        targetControlsTarget = new THREE.Vector3(0, cy, 0);
      }

      function applyLanguageUI() {
        const dict = t();
        document.documentElement.lang = currentLang === "zh" ? "zh-CN" : "en";
        document.title = dict.docTitle;
        document.getElementById("app-title-text").textContent = dict.appTitle;

        const btnLang = document.getElementById("btn-lang");
        btnLang.textContent = dict.langBtn;
        btnLang.setAttribute("aria-label", dict.ariaLang);

        document.getElementById("mode-switch").setAttribute("aria-label", dict.ariaModeGroup);
        document.getElementById("btn-mode-classic").textContent = dict.modeClassic;
        document.getElementById("btn-mode-gravity").textContent = dict.modeGravity;

        document.getElementById("level-select").setAttribute("aria-label", dict.ariaLevelSelect);
        const diffSel = document.getElementById("difficulty-select");
        diffSel.setAttribute("aria-label", dict.ariaDiffSelect);
        diffSel.options[0].textContent = dict.diffEasy;
        diffSel.options[1].textContent = dict.diffMedium;
        diffSel.options[2].textContent = dict.diffHard;
        diffSel.value = currentDifficulty;
        refreshStyledSelect("difficulty-select");
        refreshStyledSelect("level-select");

        const seedInp = document.getElementById("seed-input");
        seedInp.placeholder = dict.seedPlaceholder;
        seedInp.setAttribute("aria-label", dict.ariaSeedInput);
        document.getElementById("btn-copy-seed").setAttribute("aria-label", dict.ariaCopySeed);

        const btnRand = document.getElementById("btn-random");
        btnRand.setAttribute("aria-label", dict.ariaRandomBtn);
        document.getElementById("txt-random").textContent = dict.randomBtn;

        document.getElementById("lbl-moves").textContent = dict.lblMoves;
        document.getElementById("lbl-best").textContent = dict.lblBest;
        document.getElementById("lbl-time").textContent = dict.lblTime;

        document.getElementById("btn-undo").setAttribute("aria-label", dict.ariaUndo);
        document.getElementById("txt-undo").textContent = dict.undo;
        document.getElementById("btn-hint").setAttribute("aria-label", dict.ariaHint);
        document.getElementById("txt-hint").textContent = dict.hint;
        document.getElementById("btn-reset").setAttribute("aria-label", dict.ariaReset);
        document.getElementById("txt-reset").textContent = dict.reset;
        document.getElementById("btn-sound").setAttribute("aria-label", dict.ariaSound);

        document.getElementById("settings-title").textContent = dict.settings;
        document.getElementById("btn-settings").setAttribute("aria-label", dict.ariaSettings);
        document.getElementById("btn-close-settings").setAttribute("aria-label", dict.closeSettings);
        document.getElementById("sec-level-title").textContent = dict.secLevel;
        document.getElementById("sec-view-title").textContent = dict.secView;
        document.getElementById("sec-prefs-title").textContent = dict.secPrefs;
        document.getElementById("lbl-layer").textContent = dict.lblLayer;
        document.getElementById("help-title").textContent = dict.helpTitle;
        const helpList = document.getElementById("help-list");
        helpList.innerHTML = dict.helpItems.map(([label, kbd]) =>
          `<li><span>${label}</span><span class="kbd-tag">${kbd}</span></li>`
        ).join("");

        document.getElementById("lbl-view").textContent = dict.lblView;
        const viewBtns = document.querySelectorAll("#camera-presets button");
        viewBtns[0].textContent = dict.viewIso;
        viewBtns[1].textContent = dict.viewFront;
        viewBtns[2].textContent = dict.viewSide;
        viewBtns[3].textContent = dict.viewTop;
        viewBtns[4].textContent = dict.viewBottom;

        document.getElementById("lbl-explode").textContent = dict.lblExplode;
        document.getElementById("explode-slider").setAttribute("aria-label", dict.ariaExplodeSlider);
        document.getElementById("btn-explode-reset").setAttribute("aria-label", dict.ariaExplodeReset);

        const btnXray = document.getElementById("btn-xray");
        btnXray.textContent = dict.xray;
        btnXray.setAttribute("aria-label", dict.ariaXray);

        document.getElementById("win-title").textContent = dict.winTitle;
        document.getElementById("win-desc").textContent = dict.winDesc;
        document.getElementById("win-seed-label").textContent = dict.winSeedLabel;
        document.getElementById("btn-win-copy-seed").textContent = dict.copySeed;
        document.getElementById("win-lbl-moves").textContent = dict.winMoves;
        document.getElementById("win-lbl-time").textContent = dict.winTime;
        document.getElementById("btn-replay").textContent = dict.replay;
        document.getElementById("btn-next-level").textContent = dict.nextLevel;

        rebuildLayerSlicerButtons();
        populateLevelDropdown();
        updateStatsUI();

        if (tutorialActive && !isWinning && evaluateStaticTutorial(false)) return;
        showToast(defaultTipText(), 0);
      }

      function loadLevelData(lvl, builtInIdx = -1) {
        activeLevel = lvl;
        currentLevelIdx = builtInIdx;
        gridSize = [...lvl.grid];
        exitDef = JSON.parse(JSON.stringify(lvl.exit));
        history = [];
        moveCount = 0;
        isWinning = false;
        tutorialActive = Boolean(lvl.tutorialType);
        tutorialTrace = [];
        selectedId = null;
        hoveredId = null;
        hoveredGhostAction = null;
        hintMove = null;
        activeLayer = -1;
        dragState = null;
        celebrationParticles = [];

        elapsedSeconds = 0;
        timerRunning = false;
        document.getElementById("stat-timer").textContent = "00:00";
        document.getElementById("win-modal").classList.remove("open");

        const seedInput = document.getElementById("seed-input");
        const copyBtn = document.getElementById("btn-copy-seed");
        if (lvl.isRandom) {
          seedInput.value = lvl.seed;
          copyBtn.style.display = "inline-flex";
        } else {
          seedInput.value = "";
          copyBtn.style.display = "none";
        }

        clearGroupSafely(boardGroup);
        clearGroupSafely(blockGroup);
        clearGroupSafely(ghostGroup);
        clearGroupSafely(projGroup);
        clearGroupSafely(particleGroup);

        buildArchitectureBoard();
        rebuildLayerSlicerButtons();
        setExplodeFactor(0, true);

        blocks = lvl.blocks.map(def => {
          const gap = 0.04;
          const geom = createSolidChamferedBoxGeometry(
            def.size[0] - gap,
            def.size[1] - gap,
            def.size[2] - gap,
            0.055
          );
          const mat = new THREE.MeshStandardMaterial({
            color: def.color,
            map: grainTexture,
            roughness: def.isCore ? 0.38 : 0.62,
            metalness: def.isCore ? 0.06 : 0.02,
            flatShading: true,
            transparent: false,
            opacity: 1.0,
            depthWrite: true
          });
          const mesh = new THREE.Mesh(geom, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.userData.blockId = def.id;

          const wireLine = new THREE.LineSegments(
            new THREE.EdgesGeometry(geom, 28),
            new THREE.LineBasicMaterial({
              color: def.isCore ? 0x7c3320 : 0x3b3530,
              transparent: true,
              opacity: 0.24,
              depthWrite: false
            })
          );
          wireLine.userData.isEdgeWire = true;
          mesh.add(wireLine);

          mesh.position.copy(gridToWorld(def.pos, def.size));
          blockGroup.add(mesh);

          return {
            ...def,
            pos: [...def.pos],
            mesh,
            dragOffset: new THREE.Vector3(),
            bumpOffset: new THREE.Vector3(),
            exitSlideOffset: new THREE.Vector3(),
            fallOffsetY: 0,
            fallVelY: 0,
            fallDelay: 0,
            hoverLift: 0
          };
        });

        assertNoBlockOverlap(`load:${lvl.id}`, blocks);
        renderer.shadowMap.needsUpdate = true;
        controls.enabled = true;
        controls.maxPolarAngle = isGravityMode() ? Math.PI * 0.50 : Math.PI * 0.90;

        const cy = gridSize[1] / 2;
        const maxDim = Math.max(gridSize[0], gridSize[1], gridSize[2]);
        const sc = Math.max(0.88, maxDim / 3.2) * getResponsiveCameraScale();
        camera.position.set(7.1 * sc, 6.2 * sc, 8.3 * sc);
        controls.target.set(0, cy, 0);
        targetCameraPos = null;
        targetControlsTarget = null;
        document.querySelectorAll("#camera-presets button").forEach(b => {
          b.classList.toggle("active", b.dataset.view === "iso");
        });
        controls.update();

        if (!lvl.precomputedPar || (lvl.isRandom && lvl.parIsExact === false)) {
          // 旧版本随机关可能把打乱步数写成 par；载入时用更大预算重算，能精确则纠正
          const sol = solveCore(gridSize, blocks, exitDef, {
            maxStates: 180000,
            levelId: lvl.id,
            isGravity: isGravityMode(),
            timeBudgetMs: 400
          });
          if (sol) {
            lvl.precomputedPar = sol.moves.length;
            lvl.parIsExact = sol.exact;
          }
        } else if (lvl.parIsExact === undefined) {
          lvl.parIsExact = true;
        }

        populateLevelDropdown();
        updateStatsUI();

        if (tutorialActive) {
          evaluateStaticTutorial(true);
        } else if (lvl.isRandom) {
          showToast(t().loadedRandom(isGravityMode(), lvl.seed, lvl.precomputedPar, lvl.parIsExact !== false), 2800);
        } else {
          showToast(defaultTipText(), 2600);
        }

        refreshVisualGuides();
      }

      function loadBuiltInLevel(idx) {
        const pool = getLevelPool();
        loadLevelData(pool[idx] || pool[0], idx);
      }

      async function triggerRandomLevel(customSeed = "") {
        if (isGenerating) return;
        isGenerating = true;
        const btnRand = document.getElementById("btn-random");
        btnRand.disabled = true;
        showToast(t().generating, 0);

        await yieldToBrowser();
        const t0 = performance.now();
        const lvl = await generateRandomLevelAsync(gameMode, currentDifficulty, customSeed);
        const dtMs = Math.max(1, Math.round(performance.now() - t0));

        isGenerating = false;
        btnRand.disabled = false;

        if (!lvl) {
          showToast(t().genFail, 3200, "warn");
          return;
        }

        loadLevelData(lvl, -1);
        showToast(t().genSuccess(isGravityMode(), lvl.seed, dtMs, lvl.precomputedPar, lvl.parIsExact !== false), 3000);
      }

      /**
       * ============================================================================
       * 9. 移动判定（经典多格连滑 vs 重力单格严格对齐）与 3D 投影视觉辅助
       * ============================================================================
       */
      const ALL_SIX_DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const HORIZ_FOUR_DIRS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

      function canMoveOffset(block, dir, steps = 1) {
        if (isGravityMode()) {
          if (dir[1] !== 0 || steps !== 1) return false;
        }
        const [GX, GY, GZ] = gridSize;
        for (let s = 1; s <= steps; s++) {
          const nx = block.pos[0] + dir[0] * s;
          const ny = block.pos[1] + dir[1] * s;
          const nz = block.pos[2] + dir[2] * s;
          if (nx < 0 || ny < 0 || nz < 0 || nx + block.size[0] > GX || ny + block.size[1] > GY || nz + block.size[2] > GZ) return false;
          for (const other of blocks) {
            if (other.id === block.id) continue;
            if (nx < other.pos[0] + other.size[0] && nx + block.size[0] > other.pos[0] &&
                ny < other.pos[1] + other.size[1] && ny + block.size[1] > other.pos[1] &&
                nz < other.pos[2] + other.size[2] && nz + block.size[2] > other.pos[2]) return false;
          }
        }
        return true;
      }

      function getValidDirections(block) {
        const dirs = isGravityMode() ? HORIZ_FOUR_DIRS : ALL_SIX_DIRS;
        return dirs.filter(d => canMoveOffset(block, d, 1));
      }

      function simulateGravityPreview(movingBlockId, dir) {
        const sim = blocks.map(b => ({
          id: b.id,
          size: [...b.size],
          pos: b.id === movingBlockId ? [b.pos[0] + dir[0], b.pos[1], b.pos[2] + dir[2]] : [...b.pos]
        }));
        const drops = settleBlocksGravity(sim);
        return { sim, drops };
      }

      function executeMove(block, dir, steps = 1) {
        if (isWinning || isGenerating) return null;
        const effectiveSteps = isGravityMode() ? 1 : steps;
        if (!canMoveOffset(block, dir, effectiveSteps)) {
          audio.playBump();
          block.bumpOffset.set(dir[0] * 0.15, dir[1] * 0.15, dir[2] * 0.15);
          return null;
        }

        if (!timerRunning) timerRunning = true;
        history.push(blocks.map(b => ({ id: b.id, pos: [...b.pos] })));
        moveCount++;
        if (activeLevel.tutorialType) tutorialTrace.push({ blockId: block.id, dir: [...dir], steps: effectiveSteps });
        block.pos[0] += dir[0] * effectiveSteps;
        block.pos[1] += dir[1] * effectiveSteps;
        block.pos[2] += dir[2] * effectiveSteps;
        hintMove = null;
        hoveredGhostAction = null;
        audio.playSlide(moveCount);

        let maxFallCells = 0;
        let drops = null;
        if (isGravityMode()) {
          drops = settleBlocksGravity(blocks);
          drops.forEach((dropCells, bId) => {
            const fallen = blocks.find(b => b.id === bId);
            if (fallen && dropCells > 0) {
              fallen.fallOffsetY += dropCells;
              fallen.fallVelY = 0;
              fallen.fallDelay = 0.11;
              if (dropCells > maxFallCells) maxFallCells = dropCells;
            }
          });
          if (drops.size > 0 && !tutorialActive) {
            showToast(drops.has("core") ? t().gravDropCore : t().gravDropOthers(drops.size), 2000);
          }
        }

        assertNoBlockOverlap(`move:${block.id}:${activeLevel.id}`, blocks);
        updateStatsUI();

        const coreBlk = blocks.find(b => b.isCore);
        if (coreBlk && coreBlk.pos[0] === exitDef.pos[0] && coreBlk.pos[1] === exitDef.pos[1] && coreBlk.pos[2] === exitDef.pos[2]) {
          isWinning = true;
          timerRunning = false;
          tutorialActive = false;
          selectedId = null;
          hoveredId = null;
          hintMove = null;
          if (dragState) {
            dragState.block.dragOffset.set(0, 0, 0);
            dragState = null;
            controls.enabled = true;
          }
          setExplodeFactor(0);
          refreshVisualGuides();

          const winDelay = maxFallCells > 0 ? Math.round(160 + Math.sqrt(maxFallCells) * 300) : 0;
          setTimeout(() => {
            const slideDist = (exitDef.dir[0] !== 0 ? exitDef.size[0] : exitDef.size[2]) * 0.5 + 0.85;
            coreBlk.exitSlideOffset.set(exitDef.dir[0] * slideDist, exitDef.dir[1] * slideDist, exitDef.dir[2] * slideDist);
            const origin = gridToWorld(coreBlk.pos, coreBlk.size).add(coreBlk.exitSlideOffset);
            spawnCelebrationParticles(origin);
          }, winDelay);

          const storageKey = `${STORAGE_KEY_PREFIX}${gameMode}_best_${activeLevel.id}`;
          const prevBest = safeGet(storageKey);
          if (!prevBest || moveCount < Number(prevBest)) {
            safeSet(storageKey, String(moveCount));
            populateLevelDropdown();
            updateStatsUI();
          }

          setTimeout(() => {
            audio.playWin();
            const dict = t();
            const par = Number(activeLevel.precomputedPar);
            const fallbackBase = Math.max(5, Math.round((gridSize[0] * gridSize[1] * gridSize[2]) * 0.25));
            const refPar = par > 0 ? par : fallbackBase;
            const twoStarCap = Math.ceil(refPar * 1.35) + 1;

            let stars = "★★★";
            if (moveCount > twoStarCap) stars = "★";
            else if (moveCount > refPar) stars = "★★";

            document.getElementById("win-stars").textContent = stars;
            document.getElementById("win-moves").textContent = `${moveCount}${dict.stepUnit}`;
            document.getElementById("win-par").textContent = par > 0 ? `${par}${dict.stepUnit}` : "--";
            document.getElementById("win-time").textContent = formatTime(elapsedSeconds);

            const seedRow = document.getElementById("win-seed-row");
            if (activeLevel.isRandom && activeLevel.seed) {
              seedRow.classList.add("visible");
              document.getElementById("win-seed-code").textContent = activeLevel.seed;
              document.getElementById("btn-win-copy-seed").textContent = dict.copySeed;
            } else {
              seedRow.classList.remove("visible");
            }

            document.getElementById("win-modal").classList.add("open");
            document.getElementById("btn-next-level").focus();
          }, 460 + winDelay);

          return { moved: true, hadDrops: Boolean(drops && drops.size > 0) };
        }

        if (tutorialActive) {
          evaluateStaticTutorial(true);
        }
        refreshVisualGuides();
        return { moved: true, hadDrops: Boolean(drops && drops.size > 0) };
      }

      function spawnCelebrationParticles(origin) {
        clearGroupSafely(particleGroup);
        celebrationParticles = [];
        const colors = [0xe07a5f, 0xd99b26, 0x6e8e7e, 0xfaf0dc];
        for (let i = 0; i < 26; i++) {
          const mesh = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.08, 0),
            new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.4, flatShading: true, transparent: true, opacity: 1 })
          );
          mesh.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 1.1, Math.random() * 0.8, (Math.random() - 0.5) * 1.1));
          particleGroup.add(mesh);
          celebrationParticles.push({
            mesh,
            vel: new THREE.Vector3((Math.random() - 0.5) * 2.2, 1.8 + Math.random() * 2.0, (Math.random() - 0.5) * 2.2),
            rot: new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7),
            life: 1.0
          });
        }
      }

      function drawGravityDropGhost(size, fromPos, toPos, emphasized = false) {
        const fromW = getExplodedWorldPos(fromPos, size);
        const toW = getExplodedWorldPos(toPos, size);
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([fromW, toW]),
          new THREE.LineDashedMaterial({ color: 0xd97724, dashSize: 0.08, gapSize: 0.05, transparent: true, opacity: emphasized ? 0.9 : 0.55, depthWrite: false })
        );
        line.computeLineDistances();
        ghostGroup.add(line);

        const geom = createSolidChamferedBoxGeometry(size[0] - 0.08, size[1] - 0.08, size[2] - 0.08, 0.045);
        const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: 0xd97724, transparent: true, opacity: emphasized ? 0.22 : 0.10, depthWrite: false }));
        mesh.position.copy(toW);
        ghostGroup.add(mesh);

        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geom, 28),
          new THREE.LineBasicMaterial({ color: 0xd97724, transparent: true, opacity: emphasized ? 0.92 : 0.62, depthWrite: false })
        );
        edges.position.copy(toW);
        ghostGroup.add(edges);
      }

      function drawSpatialProjections(focusBlock) {
        const [GX, GY, GZ] = gridSize;
        const scaleXZ = 1 + visualExplodeFactor * 0.42;
        const expandedH = GY + (GY - 1) * (visualExplodeFactor * 0.46);
        const wCenter = getExplodedWorldPos(focusBlock.pos, focusBlock.size);
        const wX = focusBlock.size[0] - 0.06;
        const wY = focusBlock.size[1] - 0.06;
        const wZ = focusBlock.size[2] - 0.06;
        const colorHex = focusBlock.isCore ? 0xe07a5f : 0x5e7a8c;

        const addPlaneOutline = (pw, ph, pos, rotEuler) => {
          const pEdge = new THREE.LineSegments(
            new THREE.EdgesGeometry(new THREE.PlaneGeometry(pw, ph)),
            new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.34, depthWrite: false })
          );
          pEdge.position.copy(pos);
          if (rotEuler) pEdge.rotation.copy(rotEuler);
          projGroup.add(pEdge);
        };

        addPlaneOutline(wX, wZ, new THREE.Vector3(wCenter.x, 0.004, wCenter.z), new THREE.Euler(-Math.PI / 2, 0, 0));

        if (!isGravityMode()) {
          const backZ = -(GZ / 2) * scaleXZ + 0.004;
          const leftX = -(GX / 2) * scaleXZ + 0.004;
          if (wCenter.y <= expandedH) {
            addPlaneOutline(wX, wY, new THREE.Vector3(wCenter.x, wCenter.y, backZ), null);
            addPlaneOutline(wZ, wY, new THREE.Vector3(leftX, wCenter.y, wCenter.z), new THREE.Euler(0, Math.PI / 2, 0));
          }
        }
      }

      function refreshVisualGuides() {
        needsRender = true;
        clearGroupSafely(ghostGroup);
        clearGroupSafely(projGroup);

        const focusId = dragState ? dragState.block.id : (hoveredId || selectedId || (hintMove && hintMove.blockId));
        const focusBlock = blocks.find(b => b.id === focusId);

        blocks.forEach(b => {
          const inLayer = activeLayer === -1 || (activeLayer >= b.pos[1] && activeLayer < b.pos[1] + b.size[1]);
          let targetOpacity = 1.0;
          if (!inLayer) {
            targetOpacity = 0.08;
          } else if (xrayMode && focusId && b.id !== focusId) {
            targetOpacity = 0.22;
          } else if (xrayMode && !focusId) {
            targetOpacity = 0.42;
          }

          const isSemi = targetOpacity < 0.99;
          const mat = b.mesh.material;
          if (mat.transparent !== isSemi) {
            mat.transparent = isSemi;
            mat.needsUpdate = true;
          }
          mat.opacity = isSemi ? targetOpacity : 1.0;
          mat.depthWrite = !isSemi;

          b.mesh.traverse(child => {
            if (child.userData && child.userData.isEdgeWire) {
              child.material.opacity = isSemi ? 0.36 : 0.22;
            }
          });

          b.hoverLift = (b.id === focusId && !isWinning) ? 0.024 : 0;
          mat.emissive.setHex(
            hintMove && hintMove.blockId === b.id ? 0x3d2310 :
            (b.id === focusId ? 0x1a1511 : 0x000000)
          );
        });

        if (!focusBlock || isWinning) return;

        drawSpatialProjections(focusBlock);

        const startCenter = getExplodedWorldPos(focusBlock.pos, focusBlock.size);
        const validDirs = getValidDirections(focusBlock);
        const stepCap = isGravityMode() ? 1 : Math.max(gridSize[0], gridSize[1], gridSize[2]) - 1;

        validDirs.forEach(dir => {
          let maxSteps = 1;
          while (maxSteps < stepCap && canMoveOffset(focusBlock, dir, maxSteps + 1)) maxSteps++;

          // 重力模式预先模拟沉降：绿色/橙色幽灵直接画最终落点，避免与即将落下的块视觉重叠
          const gravityPreview = isGravityMode() ? simulateGravityPreview(focusBlock.id, dir) : null;

          for (let step = 1; step <= maxSteps; step++) {
            const isHint = hintMove && hintMove.blockId === focusBlock.id &&
              hintMove.dir[0] === dir[0] && hintMove.dir[1] === dir[1] && hintMove.dir[2] === dir[2] &&
              (hintMove.steps || 1) === step;
            const isGhostHover = hoveredGhostAction && hoveredGhostAction.blockId === focusBlock.id &&
              hoveredGhostAction.dir[0] === dir[0] && hoveredGhostAction.dir[1] === dir[1] &&
              hoveredGhostAction.dir[2] === dir[2] && hoveredGhostAction.steps >= step;

            const activeHL = isHint || isGhostHover;
            const targetPos = [
              focusBlock.pos[0] + dir[0] * step,
              focusBlock.pos[1] + dir[1] * step,
              focusBlock.pos[2] + dir[2] * step
            ];
            let displayPos = targetPos;
            if (gravityPreview && gravityPreview.drops.has(focusBlock.id)) {
              const settledSelf = gravityPreview.sim.find(s => s.id === focusBlock.id);
              if (settledSelf) displayPos = settledSelf.pos;
            }
            const wCenter = getExplodedWorldPos(displayPos, focusBlock.size);

            if (step === maxSteps) {
              const dashLine = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([startCenter, wCenter]),
                new THREE.LineDashedMaterial({
                  color: isHint ? 0xd35400 : 0x2f7a5b,
                  dashSize: 0.08,
                  gapSize: 0.06,
                  transparent: true,
                  opacity: activeHL ? 0.85 : 0.44,
                  depthWrite: false
                })
              );
              dashLine.computeLineDistances();
              ghostGroup.add(dashLine);
            }

            const ghostGeom = createSolidChamferedBoxGeometry(
              focusBlock.size[0] - 0.08,
              focusBlock.size[1] - 0.08,
              focusBlock.size[2] - 0.08,
              0.045
            );
            const ghostMesh = new THREE.Mesh(
              ghostGeom,
              new THREE.MeshBasicMaterial({
                color: isHint ? 0xe67e22 : (isGravityMode() ? 0xd97724 : 0x3b8264),
                transparent: true,
                opacity: activeHL ? 0.30 : (step === 1 ? 0.14 : 0.07),
                depthWrite: false
              })
            );
            ghostMesh.position.copy(wCenter);
            ghostMesh.userData.ghostAction = { blockId: focusBlock.id, dir, steps: step };
            ghostGroup.add(ghostMesh);

            const edgeLines = new THREE.LineSegments(
              new THREE.EdgesGeometry(ghostGeom, 28),
              new THREE.LineBasicMaterial({
              color: isHint ? 0xd35400 : (isGravityMode() ? 0xd97724 : 0x2f7a5b),
              transparent: true,
              opacity: activeHL ? 0.90 : (step === 1 ? 0.68 : 0.38),
                depthWrite: false
              })
            );
            edgeLines.position.copy(wCenter);
            ghostGroup.add(edgeLines);

            // 焦点块自身的落点已用琥珀色幽灵直接标出，这里只补充其他被连带块的下落预告
            if (gravityPreview && activeHL) {
              gravityPreview.drops.forEach((dropCells, affId) => {
                if (affId === focusBlock.id || dropCells <= 0) return;
                const orig = blocks.find(b => b.id === affId);
                const settled = gravityPreview.sim.find(s => s.id === affId);
                if (orig && settled) drawGravityDropGhost(orig.size, orig.pos, settled.pos, true);
              });
            }
          }
        });
      }

      /**
       * ============================================================================
       * 10. 指针拖拽（脏标记优化 + 连续拖拽支持）与键盘快捷键
       * ============================================================================
       */
      function updatePointer(e) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      }

      function worldToScreen(vec3) {
        const p = vec3.clone().project(camera);
        return new THREE.Vector2((p.x + 1) * window.innerWidth / 2, (-p.y + 1) * window.innerHeight / 2);
      }

      function getHitBlock() {
        raycaster.setFromCamera(pointer, camera);
        const meshes = blocks.filter(b => b.mesh.material.opacity > 0.15).map(b => b.mesh);
        const hits = raycaster.intersectObjects(meshes, false);
        return hits.length ? blocks.find(b => b.id === hits[0].object.userData.blockId) : null;
      }

      function getHitGhost() {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(ghostGroup.children, false);
        let best = null;
        for (const h of hits) {
          const act = h.object.userData.ghostAction;
          if (act && (!best || act.steps > best.steps)) best = act;
        }
        return best;
      }

      controls.addEventListener("change", () => {
        const camDirtyKey = `${Math.sign(camera.position.x)}_${Math.sign(camera.position.y)}_${Math.sign(camera.position.z)}`;
        if (camDirtyKey !== lastCamDirtyKey) {
          lastCamDirtyKey = camDirtyKey;
          if (selectedId || hoveredId || hintMove) refreshVisualGuides();
        }
      });

      renderer.domElement.addEventListener("pointerdown", (e) => {
        activePointers.add(e.pointerId);
        if (activePointers.size > 1) {
          if (dragState) {
            dragState.block.dragOffset.set(0, 0, 0);
            dragState = null;
            controls.enabled = true;
          }
          return;
        }
        if (e.button !== 0 || isWinning) return;
        e.preventDefault();
        closeSettingsPanel();
        updatePointer(e);

        const ghostAct = getHitGhost();
        if (ghostAct) {
          if (targetExplodeFactor > 0.01) setExplodeFactor(0);
          const blk = blocks.find(b => b.id === ghostAct.blockId);
          if (blk) {
            executeMove(blk, ghostAct.dir, ghostAct.steps || 1);
            selectedId = blk.id;
            refreshVisualGuides();
          }
          return;
        }

        const hit = getHitBlock();
        if (hit) {
          if (targetExplodeFactor > 0.01) setExplodeFactor(0);
          controls.enabled = false;
          if (renderer.domElement.setPointerCapture) {
            try { renderer.domElement.setPointerCapture(e.pointerId); } catch (_) {}
          }
          selectedId = hit.id;
          dragState = {
            block: hit,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            moved: false,
            lockedAxis: null,
            activeDir: null,
            gridProgress: 0,
            targetSteps: 0,
            lastDirKey: null,
            lastBucket: -1
          };
          refreshVisualGuides();
        } else {
          selectedId = null;
          refreshVisualGuides();
        }
      });

      window.addEventListener("pointermove", (e) => {
        if (isWinning) return;
        updatePointer(e);

        if (dragState && e.pointerId === dragState.pointerId) {
          const dx = e.clientX - dragState.startX;
          const dy = e.clientY - dragState.startY;
          const dist = Math.hypot(dx, dy);
          if (dist < 6 && !dragState.moved) return;
          dragState.moved = true;

          const originWorld = gridToWorld(dragState.block.pos, dragState.block.size);
          const p0Screen = worldToScreen(originWorld);
          const axes = dragState.lockedAxis
            ? [dragState.lockedAxis, [-dragState.lockedAxis[0], -dragState.lockedAxis[1], -dragState.lockedAxis[2]]]
            : ALL_SIX_DIRS;

          let bestDir = null;
          let bestDot = 0.28;
          let bestPxLen = 80;
          const dragVec = new THREE.Vector2(dx, dy).normalize();

          axes.forEach(dir => {
            const p1Screen = worldToScreen(originWorld.clone().add(new THREE.Vector3(...dir)));
            const sVec = p1Screen.sub(p0Screen);
            const len = sVec.length();
            if (len < 1e-3) return;
            const dot = dragVec.dot(sVec.clone().divideScalar(len));
            if (dot > bestDot) {
              bestDot = dot;
              bestDir = dir;
              bestPxLen = len;
            }
          });

          if (isGravityMode() && bestDir && bestDir[1] !== 0) {
            bestDir = null;
            if (!dragState.warnedVert) {
              dragState.warnedVert = true;
              showToast(t().warnGravVertical, 2200, "warn");
            }
          }
          if (!dragState.lockedAxis && bestDir && dist >= 12) {
            dragState.lockedAxis = [Math.abs(bestDir[0]), Math.abs(bestDir[1]), Math.abs(bestDir[2])];
          }

          dragState.activeDir = bestDir;
          dragState.block.dragOffset.set(0, 0, 0);

          if (bestDir) {
            const valid = canMoveOffset(dragState.block, bestDir, 1);
            const ratio = (dist * bestDot) / Math.max(bestPxLen, 24);
            if (valid) {
              dragState.gridProgress = ratio;
              const stepCap = isGravityMode() ? 1 : Math.max(gridSize[0], gridSize[1], gridSize[2]) - 1;
              let maxSteps = 1;
              while (maxSteps < stepCap && canMoveOffset(dragState.block, bestDir, maxSteps + 1)) maxSteps++;
              // 一次拖拽 = 一次移动：经典按拖动距离吸附到第 N 格落点，重力固定 1 格。
              const targetSteps = isGravityMode()
                ? 1
                : Math.min(maxSteps, Math.max(1, Math.round(ratio)));
              dragState.targetSteps = targetSteps;
              hoveredGhostAction = { blockId: dragState.block.id, dir: bestDir, steps: targetSteps };
              // 视觉预览最多偏移 1 格，避免长距离拖动时实体预览压住其他块；目标落点由幽灵高亮表示。
              const preview = Math.min(ratio, 1);
              dragState.block.dragOffset.set(bestDir[0] * preview, bestDir[1] * preview, bestDir[2] * preview);
            } else {
              dragState.gridProgress = 0;
              dragState.targetSteps = 0;
              hoveredGhostAction = null;
              const bump = Math.min(ratio * 0.35, 0.15);
              dragState.block.dragOffset.set(bestDir[0] * bump, bestDir[1] * bump, bestDir[2] * bump);
            }
          }

          const dirKey = bestDir ? bestDir.join(",") : "none";
          const bucket = dragState.targetSteps || 0;
          if (dirKey !== dragState.lastDirKey || bucket !== dragState.lastBucket) {
            dragState.lastDirKey = dirKey;
            dragState.lastBucket = bucket;
            refreshVisualGuides();
          }
          return;
        }

        if (!controls.enabled) return;
        const ghost = getHitGhost();
        if (ghost) {
          renderer.domElement.style.cursor = "pointer";
          const changed = !hoveredGhostAction ||
            hoveredGhostAction.blockId !== ghost.blockId ||
            hoveredGhostAction.steps !== ghost.steps ||
            hoveredGhostAction.dir.join(",") !== ghost.dir.join(",");
          hoveredGhostAction = ghost;
          if (changed) refreshVisualGuides();
          return;
        } else if (hoveredGhostAction) {
          hoveredGhostAction = null;
          refreshVisualGuides();
        }

        const hover = getHitBlock();
        renderer.domElement.style.cursor = hover ? "grab" : "default";
        const newHov = hover ? hover.id : null;
        if (newHov !== hoveredId) {
          hoveredId = newHov;
          refreshVisualGuides();
        }
      });

      function onPointerUp(e) {
        activePointers.delete(e.pointerId);
        if (renderer.domElement.hasPointerCapture && renderer.domElement.hasPointerCapture(e.pointerId)) {
          try { renderer.domElement.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const { block, moved, activeDir, targetSteps } = dragState;
        block.dragOffset.set(0, 0, 0);
        dragState = null;
        controls.enabled = true;
        hoveredGhostAction = null;

        if (moved && activeDir && targetSteps > 0) {
          executeMove(block, activeDir, targetSteps);
        } else if (!moved) {
          const dirs = getValidDirections(block);
          if (dirs.length === 1) {
            const dir = dirs[0];
            let steps = 1;
            if (!isGravityMode()) {
              const cap = Math.max(gridSize[0], gridSize[1], gridSize[2]) - 1;
              while (steps < cap && canMoveOffset(block, dir, steps + 1)) steps++;
            }
            executeMove(block, dir, steps);
          } else if (dirs.length === 0) {
            audio.playBump();
            block.bumpOffset.set(0, 0.08, 0);
            showToast(t().warnBlocked, 2000, "warn");
          }
        }
        refreshVisualGuides();
      }

      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);

      // 纯键盘操作：循环选中当前可移动的方块，避免必须先用鼠标点一下
      function cycleSelectedBlock(stepDir) {
        const dirs = isGravityMode() ? HORIZ_FOUR_DIRS : ALL_SIX_DIRS;
        const movable = blocks.filter(b => dirs.some(d => canMoveOffset(b, d, 1)));
        if (!movable.length) return;
        const cur = movable.findIndex(b => b.id === selectedId);
        const next = movable[(cur + stepDir + movable.length) % movable.length];
        selectedId = next.id;
        hoveredId = null;
        hintMove = null;
        refreshVisualGuides();
        showToast(t().selectedBlock(getBlockDisplayName(next.id)), 1800);
      }

      window.addEventListener("keydown", (e) => {
        if (document.activeElement && document.activeElement.id === "seed-input") return;
        // 自绘下拉展开时屏蔽游戏快捷键，避免按 R/Z/X 误触重置等功能
        if (openStyledSelect) {
          if (e.key === "Escape") closeStyledSelect();
          return;
        }
        // 设置面板打开时交给面板自己处理键盘
        if (settingsOpen) return;
        const key = e.key.toLowerCase();

        if (isWinning) {
          if (e.key === "Enter") { e.preventDefault(); document.getElementById("btn-next-level").click(); }
          else if (key === "r") { e.preventDefault(); document.getElementById("btn-replay").click(); }
          else if (e.key === "Escape") { document.getElementById("win-modal").classList.remove("open"); }
          return;
        }

        if (key === "z") { document.getElementById("btn-undo").click(); return; }
        if (key === "r") { document.getElementById("btn-reset").click(); return; }
        if (key === "h") { document.getElementById("btn-hint").click(); return; }
        if (key === "x") { document.getElementById("btn-xray").click(); return; }
        if (key === "[" || key === "]") {
          e.preventDefault();
          cycleSelectedBlock(key === "]" ? 1 : -1);
          return;
        }
        if (e.code === "Space") { e.preventDefault(); applyCameraPreset("iso"); return; }
        if (key === "?" || key === "/") {
          openSettingsPanel("sec-help");
          return;
        }
        if (["1", "2", "3", "4", "5"].includes(key)) {
          const layerIdx = Number(key) - 1;
          if (layerIdx >= gridSize[1]) return;
          const targetLayer = activeLayer === layerIdx ? -1 : layerIdx;
          activeLayer = targetLayer;
          document.querySelectorAll("#layer-slicer button").forEach(b => {
            b.classList.toggle("active", Number(b.dataset.layer) === targetLayer);
          });
          refreshVisualGuides();
          updateSettingsBadge();
          return;
        }

        if (isGravityMode() && (key === "q" || key === "e")) {
          e.preventDefault();
          showToast(t().warnGravVertical, 2200, "warn");
          return;
        }

        const blk = blocks.find(b => b.id === selectedId);
        if (!blk) return;
        const dirMap = {
          arrowup: [0, 0, -1], w: [0, 0, -1],
          arrowdown: [0, 0, 1], s: [0, 0, 1],
          arrowleft: [-1, 0, 0], a: [-1, 0, 0],
          arrowright: [1, 0, 0], d: [1, 0, 0],
          e: [0, 1, 0], q: [0, -1, 0]
        };
        if (dirMap[key]) {
          e.preventDefault();
          if (targetExplodeFactor > 0.01) setExplodeFactor(0);
          const dir = dirMap[key];
          let steps = 1;
          // 经典模式方向键默认连滑到最远合法格（与点击幽灵一致）；
          // 按住 Shift 则单格微调。重力模式固定 1 格。
          if (!isGravityMode() && !e.shiftKey) {
            const cap = Math.max(gridSize[0], gridSize[1], gridSize[2]) - 1;
            while (steps < cap && canMoveOffset(blk, dir, steps + 1)) steps++;
          }
          executeMove(blk, dir, steps);
        }
      });

      /**
       * ============================================================================
       * 11. UI 事件绑定、偏好恢复与 ResizeObserver 布局同步
       * ============================================================================
       */
      const settingsPanel = document.getElementById("settings-panel");
      const settingsBackdrop = document.getElementById("settings-backdrop");
      const btnSettings = document.getElementById("btn-settings");
      const settingsBadge = document.getElementById("settings-badge");
      let settingsReturnFocus = null;

      function updateSettingsBadge() {
        const active = xrayMode || activeLayer !== -1 || targetExplodeFactor > 0.001 || !!activeLevel.isRandom;
        settingsBadge.hidden = !active;
      }

      function openSettingsPanel(sectionId) {
        if (settingsOpen) return;
        settingsReturnFocus = document.activeElement;
        settingsOpen = true;
        settingsPanel.classList.remove("hidden");
        settingsBackdrop.classList.remove("hidden");
        btnSettings.setAttribute("aria-expanded", "true");
        updateSettingsBadge();
        if (sectionId) {
          const target = document.getElementById(sectionId);
          const body = document.getElementById("settings-body");
          if (target && body) body.scrollTop = Math.max(0, target.offsetTop - 8);
        }
        document.getElementById("btn-close-settings").focus();
      }

      function closeSettingsPanel() {
        if (!settingsOpen) return;
        settingsOpen = false;
        settingsPanel.classList.add("hidden");
        settingsBackdrop.classList.add("hidden");
        btnSettings.setAttribute("aria-expanded", "false");
        const back = settingsReturnFocus && settingsReturnFocus !== document.body && settingsReturnFocus.focus
          ? settingsReturnFocus : btnSettings;
        back.focus();
        settingsReturnFocus = null;
      }

      btnSettings.addEventListener("click", () => {
        if (settingsOpen) closeSettingsPanel();
        else openSettingsPanel();
      });
      document.getElementById("btn-close-settings").addEventListener("click", closeSettingsPanel);
      settingsBackdrop.addEventListener("click", closeSettingsPanel);

      settingsPanel.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeSettingsPanel();
          return;
        }
        if (e.key !== "Tab") return;
        const focusables = Array.prototype.slice.call(
          settingsPanel.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled])")
        ).filter(el => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      });

      document.getElementById("btn-lang").addEventListener("click", () => {
        currentLang = currentLang === "zh" ? "en" : "zh";
        safeSet(`${STORAGE_KEY_PREFIX}lang`, currentLang);
        applyLanguageUI();
        updateSettingsBadge();
      });

      document.querySelectorAll("#mode-switch .mode-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const nextMode = btn.dataset.mode;
          if (nextMode === gameMode || isGenerating) return;
          gameMode = nextMode;
          document.querySelectorAll("#mode-switch .mode-btn").forEach(b => {
            const isAct = b.dataset.mode === gameMode;
            b.classList.toggle("active", isAct);
            b.classList.toggle("gravity-active", isAct && gameMode === "gravity");
          });
          loadBuiltInLevel(0);
        });
      });

      document.getElementById("level-select").addEventListener("change", (e) => {
        if (e.target.value === "random") return;
        loadBuiltInLevel(Number(e.target.value));
      });

      document.getElementById("difficulty-select").addEventListener("change", (e) => {
        const val = e.target.value;
        currentDifficulty = VALID_DIFFS.includes(val) ? val : "medium";
        safeSet(`${STORAGE_KEY_PREFIX}difficulty`, currentDifficulty);
        triggerRandomLevel("");
      });

      const seedInputEl = document.getElementById("seed-input");
      let seedEdited = false;
      seedInputEl.addEventListener("input", () => { seedEdited = true; });
      seedInputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          seedInputEl.blur();
          seedEdited = false;
          triggerRandomLevel(seedInputEl.value);
        }
      });

      document.getElementById("btn-random").addEventListener("click", () => {
        const typed = seedEdited ? seedInputEl.value : "";
        seedEdited = false;
        triggerRandomLevel(typed);
      });

      function copySeedToClipboard(seedStr) {
        if (!seedStr) return;
        seedInputEl.select();
        try { document.execCommand("copy"); } catch (_) {}
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(seedStr).catch(() => {});
        }
        showToast(t().copiedToast(seedStr), 2200);
      }

      document.getElementById("btn-copy-seed").addEventListener("click", () => {
        if (activeLevel.isRandom) copySeedToClipboard(activeLevel.seed);
      });

      document.getElementById("btn-win-copy-seed").addEventListener("click", () => {
        if (activeLevel.isRandom) {
          copySeedToClipboard(activeLevel.seed);
          document.getElementById("btn-win-copy-seed").textContent = t().copiedSeed;
        }
      });

      document.getElementById("btn-undo").addEventListener("click", () => {
        if (!history.length || isWinning || isGenerating) return;
        const snap = history.pop();
        tutorialTrace.pop();
        snap.forEach(item => {
          const blk = blocks.find(b => b.id === item.id);
          if (blk) {
            blk.pos = [...item.pos];
            blk.fallOffsetY = 0;
            blk.fallVelY = 0;
            blk.fallDelay = 0;
          }
        });
        assertNoBlockOverlap(`undo:${activeLevel.id}`, blocks);
        moveCount = Math.max(0, moveCount - 1);
        hintMove = null;
        audio.playSlide(moveCount);
        updateStatsUI();
        if (activeLevel.tutorialType) {
          tutorialActive = true;
          evaluateStaticTutorial(true);
        }
        refreshVisualGuides();
      });

      document.getElementById("btn-reset").addEventListener("click", () => {
        if (!isGenerating) loadLevelData(activeLevel, currentLevelIdx);
      });

      document.getElementById("btn-hint").addEventListener("click", async () => {
        if (isWinning || isGenerating) return;
        const btnHint = document.getElementById("btn-hint");
        if (btnHint.disabled) return;
        if (targetExplodeFactor > 0.01) setExplodeFactor(0);
        if (activeLayer !== -1) {
          activeLayer = -1;
          document.querySelectorAll("#layer-slicer button").forEach(b => b.classList.toggle("active", b.dataset.layer === "-1"));
          updateSettingsBadge();
        }
        if (tutorialActive && evaluateStaticTutorial(true)) {
          refreshVisualGuides();
          return;
        }
        const levelId = activeLevel.id;
        const moveCountAtRequest = moveCount;
        btnHint.disabled = true;
        try {
          // 求解放到 Worker，主线程不再被 600ms 的同步搜索阻塞
          const sol = await solveAsync(gridSize, blocks, exitDef, {
            maxStates: 180000,
            levelId,
            isGravity: isGravityMode(),
            timeBudgetMs: 600
          });
          if (activeLevel.id !== levelId || moveCount !== moveCountAtRequest) return;
          if (sol && sol.moves.length > 0) {
            hintMove = sol.moves[0];
            selectedId = hintMove.blockId;
            refreshVisualGuides();
            showToast(t().hintFound(sol.moves.length, sol.exact), 2800);
          } else {
            showToast(t().hintDeep, 2200, "warn");
          }
        } finally {
          btnHint.disabled = false;
        }
      });

      function syncSoundIconUI() {
        document.getElementById("icon-sound-on").style.display = audio.muted ? "none" : "block";
        document.getElementById("icon-sound-off").style.display = audio.muted ? "block" : "none";
      }

      document.getElementById("btn-sound").addEventListener("click", () => {
        audio.muted = !audio.muted;
        safeSet(`${STORAGE_KEY_PREFIX}muted`, audio.muted);
        syncSoundIconUI();
      });

      document.querySelectorAll("#camera-presets button").forEach(btn => {
        btn.addEventListener("click", () => applyCameraPreset(btn.dataset.view));
      });

      document.getElementById("explode-slider").addEventListener("input", (e) => {
        setExplodeFactor(parseFloat(e.target.value));
        updateSettingsBadge();
      });

      document.getElementById("btn-explode-reset").addEventListener("click", () => {
        setExplodeFactor(0);
        updateSettingsBadge();
      });

      document.getElementById("btn-xray").addEventListener("click", (e) => {
        xrayMode = !xrayMode;
        safeSet(`${STORAGE_KEY_PREFIX}xray`, xrayMode);
        e.currentTarget.classList.toggle("active", xrayMode);
        refreshVisualGuides();
        updateSettingsBadge();
      });

      document.getElementById("btn-replay").addEventListener("click", () => {
        loadLevelData(activeLevel, currentLevelIdx);
      });

      document.getElementById("btn-next-level").addEventListener("click", () => {
        const pool = getLevelPool();
        if (activeLevel.isRandom) triggerRandomLevel("");
        else if (currentLevelIdx < pool.length - 1) loadBuiltInLevel(currentLevelIdx + 1);
        else triggerRandomLevel("");
      });

      // 通关弹窗焦点陷阱：只在「再来一局 / 下一关」之间循环，避免 Tab 跑到背景棋盘
      document.getElementById("win-modal").addEventListener("keydown", (e) => {
        if (e.key !== "Tab") return;
        const focusables = [document.getElementById("btn-replay"), document.getElementById("btn-next-level")];
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      });

      window.addEventListener("resize", () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        needsRender = true;
      });

      /**
       * ============================================================================
       * 12. 主渲染动画循环与启动初始化
       * ============================================================================
       */
      const clock = new THREE.Clock();

      function animate() {
        requestAnimationFrame(animate);
        const dt = Math.min(clock.getDelta(), 0.05);
        const slideAlpha = 1 - Math.exp(-17.0 * dt);
        const fallAlpha = 1 - Math.exp(-40.0 * dt);
        const bumpDamp = Math.exp(-15.0 * dt);
        const camAlpha = 1 - Math.exp(-7.5 * dt);
        const expAlpha = 1 - Math.exp(-20.0 * dt);
        let animating = Boolean(dragState);

        if (Math.abs(visualExplodeFactor - targetExplodeFactor) > 0.0005) {
          animating = true;
          visualExplodeFactor += (targetExplodeFactor - visualExplodeFactor) * expAlpha;
          updateBoardExplodeTransform(visualExplodeFactor);
          // 过渡期间隐藏落点引导：此前每帧 dispose/重建几何体会造成明显掉帧，
          // 过渡结束再统一重建一次，视觉上等价且开销从 O(帧数) 降到 O(1)
          if (ghostGroup.visible || projGroup.visible) {
            ghostGroup.visible = false;
            projGroup.visible = false;
          }
        } else if (visualExplodeFactor !== targetExplodeFactor) {
          visualExplodeFactor = targetExplodeFactor;
          updateBoardExplodeTransform(visualExplodeFactor);
          ghostGroup.visible = true;
          projGroup.visible = true;
          refreshVisualGuides();
          animating = true;
        }

        blocks.forEach(b => {
          if (b.fallDelay > 0 || b.fallOffsetY > 0 || b.hoverLift > 0 ||
              b.dragOffset.lengthSq() > 1e-6 || b.bumpOffset.lengthSq() > 1e-6 ||
              b.exitSlideOffset.lengthSq() > 1e-6) {
            animating = true;
          }
          if (b.fallDelay > 0) {
            b.fallDelay = Math.max(0, b.fallDelay - dt);
          } else if (b.fallOffsetY > 0) {
            b.fallVelY += 19.0 * dt;
            b.fallOffsetY = Math.max(0, b.fallOffsetY - b.fallVelY * dt);
            if (b.fallOffsetY === 0) {
              b.fallVelY = 0;
              b.bumpOffset.y = -0.055;
              audio.playLand();
            }
          }

          const targetPos = gridToWorld(b.pos, b.size)
            .add(getExplodeOffset(b.pos, b.size, visualExplodeFactor))
            .add(b.dragOffset)
            .add(b.bumpOffset)
            .add(b.exitSlideOffset);
          targetPos.y += b.hoverLift + b.fallOffsetY;

          if (b.mesh.position.distanceToSquared(targetPos) > 1e-6) animating = true;
          b.mesh.position.lerp(targetPos, b.fallOffsetY > 0 ? fallAlpha : slideAlpha);
          b.bumpOffset.multiplyScalar(bumpDamp);
        });

        if (celebrationParticles.length > 0) animating = true;
        for (let i = celebrationParticles.length - 1; i >= 0; i--) {
          const p = celebrationParticles[i];
          p.vel.y -= 4.8 * dt;
          p.mesh.position.addScaledVector(p.vel, dt);
          p.mesh.rotation.x += p.rot.x * dt;
          p.mesh.rotation.y += p.rot.y * dt;
          p.life -= dt * 0.78;
          p.mesh.material.opacity = Math.max(0, p.life);
          if (p.life <= 0) {
            particleGroup.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            celebrationParticles.splice(i, 1);
          }
        }

        if (targetCameraPos) {
          animating = true;
          camera.position.lerp(targetCameraPos, camAlpha);
          if (targetControlsTarget) controls.target.lerp(targetControlsTarget, camAlpha);
          if (camera.position.distanceTo(targetCameraPos) < 0.04) {
            targetCameraPos = null;
            targetControlsTarget = null;
          }
        }

        // controls.update() 负责阻尼惯性；它返回 true 表示相机仍在变化
        const camChanged = controls.update();
        if (!animating && !needsRender && !camChanged) return;
        renderer.render(scene, camera);
        needsRender = false;
      }

      window.onload = function() {
        syncSoundIconUI();
        document.getElementById("btn-xray").classList.toggle("active", xrayMode);
        applyLanguageUI();
        loadBuiltInLevel(0);
        animate();
      };
    }
  