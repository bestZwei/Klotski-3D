// 由 tools/migrate-shell.mjs 从 Klotski-3D.html 抽取的过渡期 UI 模块。
// 目标：先让 Vite 接管入口与依赖，再逐步把求解/生成/渲染拆到 src 下的模块。
import * as ThreeModule from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { normalizeSeed } from "../core/generator";
import { solve as solveCore } from "../core/solver";
import { solveAsync } from "../worker/solver-client";
import { generateAsync } from "../worker/generator-client";

import { STORAGE_KEY_PREFIX, safeGet, safeSet } from "../ui/storage";
import { I18N } from "../ui/i18n";
import { TactileAudio } from "../ui/audio";
import { CLASSIC_LEVELS, GRAVITY_LEVELS, C01_PATH, G01_PATH } from "../core/levels.generated";
import { settleGravity } from "../core/physics";
const THREE = { ...ThreeModule, OrbitControls };

    /**
     * ============================================================================
     * 1. 语言检测与国际化状态（词典：src/ui/i18n.js，安全存储：src/ui/storage.js）
     * ============================================================================
     */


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
    const audio = new TactileAudio();

    /**
     * ============================================================================
     * 3. 关卡库与静态教学路径
     *    单一事实源：src/core/levels.generated.ts（由 tools/extract-levels.mjs 生成）
     * ============================================================================
     */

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

    // 求解器已迁移至 src/core/solver.ts（经 src/worker/solver-client 在 Web Worker 中调用），
    // 此处不再保留内嵌副本；重力沉降复用 src/core/physics.ts 的 settleGravity。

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
     * 6. 异步随机关卡生成入口
     *    生成器实现：src/core/generator.ts（经 src/worker/generator-client 调用）
     * ============================================================================
     */
    const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));

    // 旧版内嵌生成器（generateClassic/GravityRandomLevelAsync）已删除：
    // 功能由 src/core/generator.ts 承接，generateRandomLevelAsync（见下）负责本地化标题。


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
        const drops = settleGravity(sim);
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
          drops = settleGravity(blocks);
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
  