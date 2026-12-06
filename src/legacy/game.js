// 由 tools/migrate-shell.mjs 从 Klotski-3D.html 抽取的过渡期 UI 模块。
// 目标：先让 Vite 接管入口与依赖，再逐步把求解/生成/渲染拆到 src 下的模块。
import * as ThreeModule from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { normalizeSeed } from "../core/generator";
import { solve as solveCore } from "../core/solver";
import { solveAsyncDetailed } from "../worker/solver-client";
import { generateAsync } from "../worker/generator-client";
import { closeStyledSelect, refreshStyledSelect, isSelectOpen } from "../ui/selects";
import { createScene } from "../ui/scene";
import {
  createSolidChamferedBoxGeometry,
  createRoundedBlockGeometry,
  createZebraFrameGeometry,
  createVolumeCornerBrackets,
  clearGroupSafely
} from "../ui/geometry";
import { STORAGE_KEY_PREFIX, safeGet, safeSet } from "../ui/storage";
import { computeStars, formatTime } from "../ui/scoring";
import { nextRayBlockId } from "../ui/selection";
import { matchTutorialProgress } from "../ui/tutorial";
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

    let settingsOpen = false; // 设置面板开关（与下拉组件无关，见第 11 节）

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
    document.getElementById("btn-reload-page").addEventListener("click", () => window.location.reload());

    // Three.js 已由 Vite 静态打包；WebGL 不可用时 createScene 内的 renderer 构造会抛错 → 降级显示横幅
    function showFallbackBanner() {
      const fb = document.getElementById("fallback-banner");
      fb.classList.add("visible");
      if (currentLang === "en") {
        document.getElementById("fb-title").textContent = "3D Engine Failed to Load";
        document.getElementById("fb-desc").textContent = "Unable to load Three.js or WebGL is unavailable. Please check your internet connection and reload.";
      }
    }

    let sceneCtx = null;
    try {
      sceneCtx = createScene(document.getElementById("canvas-container"));
    } catch (err) {
      console.warn("[Klotski3D] WebGL 初始化失败:", err);
    }

    if (!sceneCtx) {
      showFallbackBanner();
    } else {
      const {
        renderer, scene, camera, controls, grainTexture,
        boardGroup, blockGroup, ghostGroup, projGroup, particleGroup
      } = sceneCtx;

      renderer.domElement.addEventListener("webglcontextrestored", () => {
        renderer.shadowMap.needsUpdate = true;
        blocks.forEach(b => {
          if (b.mesh && b.mesh.material) b.mesh.material.needsUpdate = true;
        });
        refreshVisualGuides();
      }, false);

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

      // 通关动画用的延时任务必须可取消：赢后立刻点「重置」，
      // 没取消的弹窗会盖在新盘面上，玩家会以为重置失效了。
      let winTimers = [];
      function clearWinTimers() {
        winTimers.forEach(clearTimeout);
        winTimers = [];
      }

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
      let viewLocked = safeGet(`${STORAGE_KEY_PREFIX}lockview`, "false") === "true";
      let targetCameraPos = null;
      let targetControlsTarget = null;
      let boardExplodeRefs = null;
      let toastTimeout = null;
      let lastCamDirtyKey = "";

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const activePointers = new Set();
      let dragState = null;
      let longPressTimer = null;
      let pendingGhostTap = null;

      const isGravityMode = () => gameMode === "gravity";
      const getLevelPool = () => (isGravityMode() ? GRAVITY_LEVELS : CLASSIC_LEVELS);
      // 窄屏状态条只有单行，默认提示改用短版（完整文案仍在 title 中）
      const isNarrowUI = () => window.innerWidth <= 640;
      const defaultTipText = () => {
        const d = t();
        // 教学关：常驻提示即游戏目标，让"要干什么"始终可见
        if (tutorialActive) {
          return isNarrowUI()
            ? (isGravityMode() ? d.tutGoalGravityShort : d.tutGoalClassicShort)
            : (isGravityMode() ? d.tutGoalGravity : d.tutGoalClassic);
        }
        return isNarrowUI()
          ? (isGravityMode() ? d.defaultTipGravityShort : d.defaultTipClassicShort)
          : (isGravityMode() ? d.defaultTipGravity : d.defaultTipClassic);
      };

      // 调试入口只在开发构建里存在：生产包里 URL 上挂 ?debug-win / ?cam-scale 不再有任何效果。
      const IS_DEV_BUILD = Boolean(import.meta.env && import.meta.env.DEV);

      function getResponsiveCameraScale() {
        const aspect = window.innerWidth / Math.max(1, window.innerHeight);
        // 竖屏缩放：以 375x667（aspect≈0.56）实测 sc≈1.05 为满宽基准，
        // 更窄的屏幕按比例拉远防裁切；接近正方形时不缩放。sc 乘在相机距离上（越大越远）。
        const base = aspect < 0.85 ? Math.min(1.55, Math.max(1.0, 0.59 / aspect)) : 1.0;
        if (!IS_DEV_BUILD) return base;
        // 走查调参钩子：?cam-scale=1.1 覆盖竖屏缩放，便于实证校准
        const override = Number(new URLSearchParams(window.location.search).get("cam-scale"));
        return Number.isFinite(override) && override > 0.3 && override < 3 ? override : base;
      }

      /** 关卡基准缩放：与视口方向无关的部分单独抽出来，resize 时好复用。 */
      function getBaseCameraScale() {
        const maxDim = Math.max(gridSize[0], gridSize[1], gridSize[2]);
        return Math.max(0.88, maxDim / 3.2) * getResponsiveCameraScale();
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
        // 比对逻辑抽到 ui/tutorial.ts，单测覆盖「前缀不一致/走完/下一步」三种结局。
        const progress = matchTutorialProgress(tutorialTrace, pathTable);
        if (progress.kind === "missing" || progress.kind === "complete") {
          exitStaticTutorial(false);
          return false;
        }
        if (progress.kind === "offtrack") {
          exitStaticTutorial(true);
          return false;
        }

        const stepIdx = progress.index;
        const expected = progress.step;
        const stepAction = { blockId: expected.blockId, dir: expected.dir, steps: expected.steps };
        if (autoHighlight) {
          hintMove = stepAction;
          // 选中态必须跟着提示走。以前只在「没有选中块」时才同步，
          // 结果提示第 2 步时按方向键移动的仍是上一块，教学会在没有任何提示的情况下脱轨。
          selectedId = expected.blockId;
        }
        const dict = t();
        const modeTag = activeLevel.tutorialType === "c01" ? dict.tutClassicTag : dict.tutGravityTag;
        const stepMsg = (isNarrowUI() ? dict.tutStepMsgShort : dict.tutStepMsg)(
          modeTag,
          stepIdx + 1,
          pathTable.length,
          getBlockDisplayName(expected.blockId),
          dirToText(expected.dir),
          expected.steps
        );
        // 第一步消息带上游戏目标，让"要干什么"在教学开始就说清楚
        const goalText = isNarrowUI()
          ? (isGravityMode() ? dict.tutGoalGravityShort : dict.tutGoalClassicShort)
          : (isGravityMode() ? dict.tutGoalGravity : dict.tutGoalClassic);
        const msg = stepIdx === 0 ? `${goalText} · ${stepMsg}` : stepMsg;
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
        // 静态 HTML 已含 #lbl-layer 标签（由 applyLanguageUI 更新），此处只填充层级按钮
        containerEl.innerHTML = "";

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
          new THREE.LineBasicMaterial({ color: 0x8bb8d8, transparent: true, opacity: 0.68, depthWrite: false })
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
          new THREE.LineBasicMaterial({ color: 0x9fc8e4, transparent: true, opacity: 0.45, depthWrite: false })
        );
        boardGroup.add(floorGridLines);
        refs.floorGridLines = floorGridLines;

        const boxGeom = new THREE.BoxGeometry(GX, GY, GZ);
        const wireframe = new THREE.LineSegments(
          new THREE.EdgesGeometry(boxGeom),
          new THREE.LineBasicMaterial({ color: 0x9fc8e4, transparent: true, opacity: 0.38, depthWrite: false })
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
          new THREE.MeshBasicMaterial({ color: 0xe8c266, transparent: true, opacity: 0.13, depthWrite: false })
        );
        tileTint.rotation.x = -Math.PI / 2;
        tileTint.position.set(eCenter.x, 0.0025, eCenter.z);
        boardGroup.add(tileTint);
        refs.exitTileTint = tileTint;

        const tileBorder = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(tileW, tileD)),
          new THREE.LineBasicMaterial({ color: 0xb08a4a, transparent: true, opacity: 0.42, depthWrite: false })
        );
        tileBorder.rotation.x = -Math.PI / 2;
        tileBorder.position.set(eCenter.x, 0.003, eCenter.z);
        boardGroup.add(tileBorder);
        refs.exitTileBorder = tileBorder;

        const brackets = createVolumeCornerBrackets(
          exitDef.size[0] - 0.04,
          exitDef.size[1] - 0.04,
          exitDef.size[2] - 0.04,
          0xb08a4a,
          0.5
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

        // 出口门框：一体成型的圆角环形框，黑白 45° 终点线斜纹连续绕框，边缘倒角收光。
        // 竖直接缝为零，转角不断纹；正面、侧面、背面都吃到同一张无缝纹理。
        const archGroup = new THREE.Group();
        archGroup.position.copy(gateCenter);
        archGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirVec);

        const frameMat = new THREE.MeshStandardMaterial({
          map: getFinishLineTexture(),
          roughness: 0.52,
          metalness: 0.02
        });
        // 3 格宽的盘面上开 2×2 的门，默认 0.055 的边框几乎糊满整面墙，
        // 和提示幽灵叠在一起很难分辨。开口占盘面比例大时收窄边框，让它读起来还是「门框」。
        const faceSpan = dirVec.x !== 0 ? GZ : GX;
        const openRatio = openW / Math.max(1, faceSpan);
        const barW = openRatio > 0.6 ? 0.038 : 0.055;
        const frame = new THREE.Mesh(createZebraFrameGeometry(openW, openH, barW), frameMat);
        // 让门框中心落在出口格外沿：局部 +Z 已对准 dir，框面略向外偏移。
        frame.position.z = openRatio > 0.6 ? 0.075 : 0.055;
        archGroup.add(frame);
        boardGroup.add(archGroup);
        refs.archGroup = archGroup;
        boardExplodeRefs = refs;
      }

      // ---- 出口终点线（45° 黑白斜纹）----
      // 纹理只创建一次并复用：clearGroupSafely 只释放几何/材质、不释放纹理，
      // 单例可避免重建关卡时纹理泄漏。
      let finishLineTexture = null;
      function getFinishLineTexture() {
        if (finishLineTexture) return finishLineTexture;
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        // 暖白底 + 近黑斜带，一条带占半个周期；上下边错开整周期，平铺无缝。
        ctx.fillStyle = "#26221e";
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = "#f7f4ec";
        const period = size / 2;
        for (let k = -size; k <= size * 2; k += period) {
          ctx.beginPath();
          ctx.moveTo(k, 0);
          ctx.lineTo(k + period / 2, 0);
          ctx.lineTo(k + period / 2 + size, size);
          ctx.lineTo(k + size, size);
          ctx.closePath();
          ctx.fill();
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(1, 1);
        tex.anisotropy = 8;
        if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
        finishLineTexture = tex;
        return tex;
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
        saveProgress();
      }

      /**
       * 进度续玩：以前刷新就回到 c_01，只持久化最佳步数。
       * 这里把当前关卡、步数、计时、全部方块坐标和撤销栈一起存下来，
       * 刷新/切回标签页后能接着玩；随机关与教学关不存（前者不跨会话，后者要从头教）。
       */
      const progressKey = () => `${STORAGE_KEY_PREFIX}progress_${gameMode}`;
      const MAX_SAVED_HISTORY = 120;
      let suppressProgressSave = false;

      function saveProgress() {
        if (suppressProgressSave || isGenerating || isWinning) return;
        if (!activeLevel || activeLevel.isRandom || activeLevel.tutorialType) return;
        if (moveCount <= 0) {
          safeSet(progressKey(), "");
          return;
        }
        const positions = {};
        for (const b of blocks) positions[b.id] = [...b.pos];
        const trimmed = history.length > MAX_SAVED_HISTORY ? history.slice(-MAX_SAVED_HISTORY) : history;
        safeSet(progressKey(), JSON.stringify({
          levelId: activeLevel.id,
          moves: moveCount,
          seconds: elapsedSeconds,
          positions,
          history: trimmed
        }));
      }

      function restoreProgress() {
        const raw = safeGet(progressKey());
        if (!raw) return false;
        let data = null;
        try {
          data = JSON.parse(raw);
        } catch (_) {
          return false;
        }
        if (!data || !data.levelId || !data.positions || !data.moves) return false;
        const pool = getLevelPool();
        const idx = pool.findIndex(l => l.id === data.levelId);
        if (idx < 0) return false;
        const lvl = pool[idx];
        if (lvl.tutorialType) return false;

        suppressProgressSave = true;
        loadLevelData(lvl, idx);
        let applied = 0;
        for (const b of blocks) {
          const p = data.positions[b.id];
          if (!Array.isArray(p) || p.length !== 3) continue;
          const pos = p.map(Number);
          // 坐标必须是整数且完整落在盘面内；否则会把方块摆到墙外/半格上。
          const inBounds = pos.every((v, axis) =>
            Number.isInteger(v) && v >= 0 && v + b.size[axis] <= gridSize[axis]
          );
          if (!inBounds) continue;
          b.pos = pos;
          applied++;
        }
        // 方块增删（关卡版本变化）或坐标损坏：回退到关卡默认盘面，不拿半截存档续玩。
        const sane = applied === blocks.length && !blocks.some((a, i) =>
          blocks.some((b, j) => j > i &&
            a.pos[0] < b.pos[0] + b.size[0] && b.pos[0] < a.pos[0] + a.size[0] &&
            a.pos[1] < b.pos[1] + b.size[1] && b.pos[1] < a.pos[1] + a.size[1] &&
            a.pos[2] < b.pos[2] + b.size[2] && b.pos[2] < a.pos[2] + a.size[2]
          )
        );
        if (!sane) {
          loadLevelData(lvl, idx);
          suppressProgressSave = false;
          return false;
        }
        suppressProgressSave = false;

        history = Array.isArray(data.history)
          ? data.history
              .filter(h => Array.isArray(h))
              .map(h => h
                .filter(it => it && typeof it.id === "string" && Array.isArray(it.pos) && it.pos.length === 3)
                .map(it => ({ id: it.id, pos: it.pos.map(Number) })))
              .filter(h => h.length > 0)
          : [];
        moveCount = Number(data.moves) || 0;
        elapsedSeconds = Math.max(0, Number(data.seconds) || 0);
        document.getElementById("stat-timer").textContent = formatTime(elapsedSeconds);
        assertNoBlockOverlap(`restore:${lvl.id}`, blocks);
        updateStatsUI();
        refreshVisualGuides();
        showToast(t().resumed, 2400);
        return true;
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
        seedInp.placeholder = dict.seedPlaceholder;
        seedInp.setAttribute("aria-label", dict.ariaSeedInput);
        document.getElementById("btn-copy-seed").setAttribute("aria-label", dict.ariaCopySeed);

        const btnRand = document.getElementById("btn-random");
        btnRand.setAttribute("aria-label", dict.ariaRandomBtn);
        document.getElementById("txt-random").textContent = dict.randomBtn;

        const prevBlockBtn = document.getElementById("qb-prev-block");
        const nextBlockBtn = document.getElementById("qb-next-block");
        prevBlockBtn.setAttribute("aria-label", dict.selectPrev);
        prevBlockBtn.title = dict.selectPrev;
        nextBlockBtn.setAttribute("aria-label", dict.selectNext);
        nextBlockBtn.title = dict.selectNext;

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
        const btnTheme = document.getElementById("btn-theme");
        btnTheme.setAttribute("aria-label", dict.ariaTheme);
        btnTheme.textContent = theme === "dark" ? dict.themeLight : dict.themeDark;
        document.getElementById("sec-about-title").textContent = dict.secAbout;
        document.getElementById("about-link").textContent = dict.aboutSource;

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
        document.getElementById("lbl-xray").textContent = dict.lblXray;

        const btnXray = document.getElementById("btn-xray");
        btnXray.textContent = xrayMode ? dict.xrayOn : dict.xrayOff;
        btnXray.setAttribute("aria-label", dict.ariaXray);

        document.getElementById("lbl-lockview").textContent = dict.lblLockView;
        document.getElementById("btn-lockview").setAttribute("aria-label", dict.ariaLockView);
        applyViewLock();

        document.getElementById("win-title").textContent = dict.winTitle;
        const lastPreset = !activeLevel.isRandom && currentLevelIdx >= getLevelPool().length - 1;
        document.getElementById("win-desc").textContent = lastPreset ? dict.winAllClear : dict.winDesc;
        document.getElementById("btn-next-level").textContent = lastPreset ? dict.nextRandom : dict.nextLevel;
        document.getElementById("win-seed-label").textContent = dict.winSeedLabel;
        document.getElementById("btn-win-copy-seed").textContent = dict.copySeed;
        document.getElementById("win-lbl-moves").textContent = dict.winMoves;
        document.getElementById("win-lbl-time").textContent = dict.winTime;
        document.getElementById("btn-replay").textContent = dict.replay;

        rebuildLayerSlicerButtons();
        populateLevelDropdown();
        updateStatsUI();

        if (tutorialActive && !isWinning && evaluateStaticTutorial(false)) return;
        showToast(defaultTipText(), 0);
      }

      function loadLevelData(lvl, builtInIdx = -1) {
        clearWinTimers();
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
          const gap = 0.06;
          const geom = createRoundedBlockGeometry(
            def.size[0] - gap,
            def.size[1] - gap,
            def.size[2] - gap,
            0.17,
            5
          );
          const mat = new THREE.MeshStandardMaterial({
            color: def.color,
            roughness: def.isCore ? 0.32 : 0.46,
            metalness: 0,
            flatShading: false,
            transparent: false,
            opacity: 1.0,
            depthWrite: true
          });
          const mesh = new THREE.Mesh(geom, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.userData.blockId = def.id;

          const edgeColor = new THREE.Color(def.color).multiplyScalar(0.55);
          const wireLine = new THREE.LineSegments(
            new THREE.EdgesGeometry(geom, 28),
            new THREE.LineBasicMaterial({
              color: edgeColor,
              transparent: true,
              opacity: 0.35,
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
        const sc = getBaseCameraScale();
        lastCameraScale = sc;
        camera.position.set(7.1 * sc, 6.2 * sc, 8.3 * sc);
        controls.target.set(0, cy, 0);
        targetCameraPos = null;
        targetControlsTarget = null;
        document.querySelectorAll("#camera-presets button").forEach(b => {
          b.classList.toggle("active", b.dataset.view === "iso");
        });
        controls.update();

        // 随机关的 par 由生成器在同一份状态上算出，载入时不需要再解一遍。
        // 这里原来会同步跑一次 solveCore(180k 状态 / 400ms 墙钟)，实测经典 medium/hard
        // 会卡住主线程 640–700ms，正好卡在「已生成」提示弹出的瞬间；而墙钟预算
        // 在慢设备上会退化成加权 A*，同一 seed 的 par 还可能和生成器给的不一致。
        // 现在只为「旧数据里缺 par 的内置关卡」保留一次兜底，随机关直接跳过。
        if (!lvl.isRandom && !lvl.precomputedPar) {
          const sol = solveCore(gridSize, blocks, exitDef, {
            maxStates: 60000,
            levelId: lvl.id,
            isGravity: isGravityMode(),
            noDeadline: true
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

      // 生成期间再次点「随机/难度」时记下来，等这一局出完再补一次：
      // 以前是直接 return，难度存了但盘面没变，UI 和棋盘对不上。
      let pendingRandomSeed = null;

      async function triggerRandomLevel(customSeed = "") {
        if (isGenerating) {
          pendingRandomSeed = customSeed;
          return;
        }
        isGenerating = true;
        const btnRand = document.getElementById("btn-random");
        btnRand.disabled = true;
        showToast(t().generating, 0);

        await yieldToBrowser();
        const t0 = performance.now();
        let lvl = null;
        try {
          lvl = await generateRandomLevelAsync(gameMode, currentDifficulty, customSeed);
        } catch (err) {
          console.warn("[Klotski3D] 随机关生成失败:", err);
        }
        const dtMs = Math.max(1, Math.round(performance.now() - t0));

        isGenerating = false;
        btnRand.disabled = false;

        if (!lvl) {
          showToast(t().genFail, 3200, "warn");
          pendingRandomSeed = null;
          return;
        }

        loadLevelData(lvl, -1);
        showToast(t().genSuccess(isGravityMode(), lvl.seed, dtMs, lvl.precomputedPar, lvl.parIsExact !== false), 3000);

        if (pendingRandomSeed !== null) {
          const nextSeed = pendingRandomSeed;
          pendingRandomSeed = null;
          triggerRandomLevel(nextSeed);
        }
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
          // 点击被卡住的方块会提示，方向键却只有音效和抖动——两条路径给同一份反馈。
          showToast(t().warnDirBlocked, 1800, "warn");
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
          clearWinTimers();
          winTimers.push(setTimeout(() => {
            const slideDist = (exitDef.dir[0] !== 0 ? exitDef.size[0] : exitDef.size[2]) * 0.5 + 0.85;
            coreBlk.exitSlideOffset.set(exitDef.dir[0] * slideDist, exitDef.dir[1] * slideDist, exitDef.dir[2] * slideDist);
            const origin = gridToWorld(coreBlk.pos, coreBlk.size).add(coreBlk.exitSlideOffset);
            spawnCelebrationParticles(origin);
          }, winDelay));

          safeSet(progressKey(), "");

          const storageKey = `${STORAGE_KEY_PREFIX}${gameMode}_best_${activeLevel.id}`;
          const prevBest = safeGet(storageKey);
          if (!prevBest || moveCount < Number(prevBest)) {
            safeSet(storageKey, String(moveCount));
            populateLevelDropdown();
            updateStatsUI();
          }

          winTimers.push(setTimeout(() => {
            audio.playWin();
            const dict = t();
            const par = Number(activeLevel.precomputedPar);
            const stars = computeStars(moveCount, par, gridSize[0] * gridSize[1] * gridSize[2]);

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

            // 预设关全通关后，把「下一关」改成引导随机关，并说明原因，避免点了像没反应。
            const pool = getLevelPool();
            const isLastPreset = !activeLevel.isRandom && currentLevelIdx >= pool.length - 1;
            document.getElementById("win-desc").textContent = isLastPreset ? dict.winAllClear : dict.winDesc;
            document.getElementById("btn-next-level").textContent = isLastPreset ? dict.nextRandom : dict.nextLevel;

            document.getElementById("win-modal").classList.add("open");
            document.getElementById("btn-next-level").focus();
          }, 460 + winDelay));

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
          new THREE.LineBasicMaterial({ color: 0xd97724, transparent: true, opacity: emphasized ? 0.48 : 0.28, depthWrite: false })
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

      // 来源块高亮：用方块自身颜色压暗后的同色系，避免橙色硬高亮的突兀感
      function def2Emissive(block) {
        const c = new THREE.Color(block.mesh.material.color.getHex());
        c.multiplyScalar(0.24);
        return c.getHex();
      }

      function refreshVisualGuides() {
        needsRender = true;
        clearGroupSafely(ghostGroup);
        clearGroupSafely(projGroup);

        // 悬停落点绿框时锁定其来源块，避免鼠标从块移到绿框的过程中焦点偷偷切换到别的块
        const focusId = dragState ? dragState.block.id : (hoveredGhostAction ? hoveredGhostAction.blockId : (hoveredId || selectedId || (hintMove && hintMove.blockId)));
        const focusBlock = blocks.find(b => b.id === focusId);
        const ghostSourceId = hoveredGhostAction ? hoveredGhostAction.blockId : null;

        blocks.forEach(b => {
          const inLayer = activeLayer === -1 || (activeLayer >= b.pos[1] && activeLayer < b.pos[1] + b.size[1]);
          const isGhostSource = b.id === ghostSourceId && !isWinning;
          let targetOpacity = 1.0;
          if (!inLayer && !isGhostSource) {
            targetOpacity = 0.08;
          } else if (xrayMode && focusId && b.id !== focusId && !isGhostSource) {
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
              child.material.opacity = isSemi ? 0.36 : 0.18;
            }
          });

          b.hoverLift = (b.id === focusId && !isWinning) ? 0.018 : 0;
          // 来源块用同色系柔和呼吸发光，不再用刺眼的橙色硬高亮
          mat.emissive.setHex(
            hintMove && hintMove.blockId === b.id ? 0x1a1208 :
            isGhostSource ? def2Emissive(b) : 0x000000
          );
        });

        // 底栏常驻显示当前选中块，便于确认循环/穿透选择的结果。
        const blockNameEl = document.getElementById("qb-block-name");
        if (blockNameEl) {
          blockNameEl.textContent = selectedId ? t().selectedShort(getBlockDisplayName(selectedId)) : t().noSelection;
        }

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
                  opacity: activeHL ? 0.62 : 0.34,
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
                // 文案就叫玩家「点绿色虚影」，太淡等于没画：浅色主题下 0.08 几乎看不见。
                opacity: activeHL ? 0.28 : (step === 1 ? 0.16 : 0.08),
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
                opacity: activeHL ? 0.62 : (step === 1 ? 0.42 : 0.22),
                depthWrite: false
              })
            );
            edgeLines.position.copy(wCenter);
            ghostGroup.add(edgeLines);

            // 悬停绿框时画出「来源块 → 落点」的实线，明确告诉你点下去会移动哪一个块
            const isHoveredGhost = hoveredGhostAction &&
              hoveredGhostAction.blockId === focusBlock.id &&
              hoveredGhostAction.steps === step &&
              hoveredGhostAction.dir[0] === dir[0] &&
              hoveredGhostAction.dir[1] === dir[1] &&
              hoveredGhostAction.dir[2] === dir[2];
            if (isHoveredGhost) {
              const link = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([startCenter, wCenter]),
                new THREE.LineDashedMaterial({
                  color: 0xffffff,
                  dashSize: 0.12,
                  gapSize: 0.09,
                  transparent: true,
                  opacity: 0.5,
                  depthWrite: false
                })
              );
              link.computeLineDistances();
              ghostGroup.add(link);
            }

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

      /** 射线命中的块，按离相机由近到远排列（不过滤，保留卡死块的提示行为）。 */
      function getRayHitBlocks() {
        raycaster.setFromCamera(pointer, camera);
        const meshes = blocks.filter(b => b.mesh.material.opacity > 0.15).map(b => b.mesh);
        const hits = raycaster.intersectObjects(meshes, false);
        const seen = new Set();
        const result = [];
        for (const h of hits) {
          const blk = blocks.find(b => b.id === h.object.userData.blockId);
          if (!blk || seen.has(blk.id)) continue;
          seen.add(blk.id);
          result.push(blk);
        }
        return result;
      }

      function getHitBlock() {
        return getRayHitBlocks()[0] || null;
      }

      /**
       * 穿透选择：点同一个屏幕位置，沿射线从外壳往内部逐块切换。
       * 命中列表按距离排序，这里只留下能移动的块，避免切到走不动的死块。
       * 纯列表逻辑在 ui/selection.ts 单测。
       */
      function cycleDepthSelection() {
        const hits = getRayHitBlocks().filter(b => getValidDirections(b).length > 0);
        const ids = hits.map(b => b.id);
        const id = nextRayBlockId(ids, selectedId);
        if (!id) return false;
        selectedId = id;
        hoveredId = null;
        hintMove = null;
        refreshVisualGuides();
        const name = getBlockDisplayName(id);
        const index = ids.indexOf(id) + 1;
        showToast(ids.length > 1 ? t().selectedDepth(name, index, ids.length) : t().selectedBlock(name), 1800);
        return true;
      }

      function runGhostAction(act) {
        if (targetExplodeFactor > 0.01) setExplodeFactor(0);
        const blk = blocks.find(b => b.id === act.blockId);
        if (!blk) return;
        executeMove(blk, act.dir, act.steps || 1);
        selectedId = blk.id;
        refreshVisualGuides();
      }

      function getHitGhost() {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(ghostGroup.children, false);
        let best = null;
        let bestDistance = Infinity;
        for (const h of hits) {
          const act = h.object.userData.ghostAction;
          // 多个虚影重叠时取射线命中最近的那个，符合「点哪个就是哪个」的直觉
          if (act && h.distance < bestDistance) {
            best = act;
            bestDistance = h.distance;
          }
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
          clearTimeout(longPressTimer);
          longPressTimer = null;
          pendingGhostTap = null;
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

        // Alt + 点击：沿射线由外到内循环选中被挡住的块。
        // 放在落点判定之前，避免误把这次点击当成「点虚影移动」。
        if (e.altKey && cycleDepthSelection()) return;

        const ghostAct = getHitGhost();
        if (ghostAct) {
          if (e.pointerType === "touch") {
            // 触屏要能区分「轻点落点」和「长按穿透」：按下先不执行，
            // 抬起才走；长按 450ms 则取消这次移动，改为沿射线切块。
            pendingGhostTap = {
              act: ghostAct,
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY
            };
            clearTimeout(longPressTimer);
            longPressTimer = setTimeout(() => {
              longPressTimer = null;
              pendingGhostTap = null;
              cycleDepthSelection();
            }, 450);
          } else {
            runGhostAction(ghostAct);
          }
          return;
        }

        const hit = getHitBlock();
        if (hit) {
          if (targetExplodeFactor > 0.01) setExplodeFactor(0);
          selectedId = hit.id;
          // 完全卡死的方块本来也拖不动，就别抢指针：让 OrbitControls 照常旋转。
          // 密盘面上大半屏幕都是方块，手机上很难找到能拖视角的空隙。
          if (getValidDirections(hit).length === 0) {
            refreshVisualGuides();
            showToast(t().warnBlocked, 1800, "warn");
            return;
          }
          controls.enabled = false;
          if (renderer.domElement.setPointerCapture) {
            try { renderer.domElement.setPointerCapture(e.pointerId); } catch (_) {}
          }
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

          // 触屏长按 = Alt 点击：没有键盘也能穿透选到内部块。
          // 手指一旦移动就取消长按，正常拖拽优先。
          if (e.pointerType === "touch") {
            const pressedId = e.pointerId;
            const pressX = e.clientX;
            const pressY = e.clientY;
            clearTimeout(longPressTimer);
            longPressTimer = setTimeout(() => {
              longPressTimer = null;
              if (!dragState || dragState.pointerId !== pressedId || dragState.moved) return;
              dragState.block.dragOffset.set(0, 0, 0);
              dragState = null;
              controls.enabled = true;
              if (renderer.domElement.hasPointerCapture && renderer.domElement.hasPointerCapture(pressedId)) {
                try { renderer.domElement.releasePointerCapture(pressedId); } catch (_) {}
              }
              updatePointer({ clientX: pressX, clientY: pressY });
              cycleDepthSelection();
            }, 450);
          }
          refreshVisualGuides();
        } else {
          selectedId = null;
          refreshVisualGuides();
        }
      });

      window.addEventListener("pointermove", (e) => {
        if (isWinning) return;
        updatePointer(e);

        if (pendingGhostTap && e.pointerId === pendingGhostTap.pointerId) {
          const moved = Math.hypot(e.clientX - pendingGhostTap.startX, e.clientY - pendingGhostTap.startY);
          if (moved >= 6) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
            pendingGhostTap = null;
          }
        }

        if (dragState && e.pointerId === dragState.pointerId) {
          const dx = e.clientX - dragState.startX;
          const dy = e.clientY - dragState.startY;
          const dist = Math.hypot(dx, dy);
          if (dist < 6 && !dragState.moved) return;
          clearTimeout(longPressTimer);
          longPressTimer = null;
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
        clearTimeout(longPressTimer);
        longPressTimer = null;
        if (renderer.domElement.hasPointerCapture && renderer.domElement.hasPointerCapture(e.pointerId)) {
          try { renderer.domElement.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        if (pendingGhostTap && e.pointerId === pendingGhostTap.pointerId) {
          const act = pendingGhostTap.act;
          pendingGhostTap = null;
          if (e.type !== "pointercancel") runGhostAction(act);
          return;
        }
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const { block, moved, activeDir, targetSteps } = dragState;
        block.dragOffset.set(0, 0, 0);
        dragState = null;
        controls.enabled = true;
        hoveredGhostAction = null;

        if (moved && activeDir && targetSteps > 0) {
          executeMove(block, activeDir, targetSteps);
        }
        // 单击只负责「选中」：以前只有一个合法方向时会顺手滑到底，
        // 想选块却被扣掉一步，直接拉低星级。要移动就点绿色虚影或拖拽。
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
        if (isSelectOpen()) {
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
        const active = xrayMode || viewLocked || activeLayer !== -1 || targetExplodeFactor > 0.001 || !!activeLevel.isRandom;
        settingsBadge.hidden = !active;
      }

      // 渲染视口构图偏移：
      // 1) 桌面端设置抽屉打开 → 视口左移，棋盘在剩余区域内居中（180ms 缓动）
      // 2) 竖屏 → 棋盘中心下移，补偿顶部 HUD 占位，让构图重心落在可用区域中央
      let viewOffset = { x: 0, y: 0 };
      let viewOffsetRaf = 0;
      let drawerAvoidance = false;

      function targetViewOffset() {
        const w = window.innerWidth;
        const h = Math.max(1, window.innerHeight);
        const portrait = w / h < 0.85;
        const x = drawerAvoidance && w > 640 ? Math.round(Math.min(360, w - 24) / 2) : 0;
        const y = portrait && !drawerAvoidance ? -56 : 0;
        return { x, y };
      }

      function applyViewOffsetNow(w, h) {
        const { x, y } = viewOffset;
        if (x === 0 && y === 0) camera.clearViewOffset();
        else camera.setViewOffset(w, h, x, y, w, h);
        needsRender = true;
      }

      // 用户偏好减少动效时，跳过装饰性动画
      const prefersReducedMotion =
        typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      function animateViewOffset() {
        const target = targetViewOffset();
        const w = Math.round(window.innerWidth);
        const h = Math.round(window.innerHeight);
        if (prefersReducedMotion) {
          if (viewOffsetRaf) cancelAnimationFrame(viewOffsetRaf);
          viewOffsetRaf = 0;
          viewOffset = target;
          applyViewOffsetNow(w, h);
          return;
        }
        const startX = viewOffset.x;
        const startY = viewOffset.y;
        const dx = target.x - startX;
        const dy = target.y - startY;
        if (viewOffsetRaf) cancelAnimationFrame(viewOffsetRaf);
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
          viewOffset = target;
          applyViewOffsetNow(w, h);
          return;
        }
        const t0 = performance.now();
        const dur = 180;
        const step = (now) => {
          const t = Math.min(1, (now - t0) / dur);
          const eased = 1 - Math.pow(1 - t, 3);
          viewOffset = { x: startX + dx * eased, y: startY + dy * eased };
          if (t < 1) {
            camera.setViewOffset(w, h, Math.round(viewOffset.x), Math.round(viewOffset.y), w, h);
            needsRender = true;
            viewOffsetRaf = requestAnimationFrame(step);
          } else {
            viewOffsetRaf = 0;
            viewOffset = target;
            applyViewOffsetNow(w, h);
          }
        };
        viewOffsetRaf = requestAnimationFrame(step);
      }

      function applyDrawerViewOffset(open) {
        drawerAvoidance = open;
        animateViewOffset();
      }

      // 模式切换的空间反馈：FOV 轻推一记（不与 OrbitControls 用户视角冲突）
      function cameraPulse() {
        if (prefersReducedMotion) return;
        const baseFov = camera.fov;
        const t0 = performance.now();
        const dur = 320;
        const step = (now) => {
          const t = Math.min(1, (now - t0) / dur);
          camera.fov = baseFov - 2.6 * Math.sin(t * Math.PI);
          camera.updateProjectionMatrix();
          needsRender = true;
          if (t < 1) requestAnimationFrame(step);
          else { camera.fov = baseFov; camera.updateProjectionMatrix(); needsRender = true; }
        };
        requestAnimationFrame(step);
      }

      function openSettingsPanel(sectionId) {
        if (settingsOpen) return;
        settingsReturnFocus = document.activeElement;
        settingsOpen = true;
        applyDrawerViewOffset(true);
        document.body.classList.add("settings-open");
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
        applyDrawerViewOffset(false);
        document.body.classList.remove("settings-open");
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

      // ---- 底部快捷工具栏：联动既有控件，不复制核心逻辑 ----
      const qbLevel = document.getElementById("qb-level");
      const qbLevelName = document.getElementById("qb-level-name");
      const qbRandom = document.getElementById("qb-random");
      const qbXray = document.getElementById("qb-xray");
      const qbViews = [...document.querySelectorAll(".qb-view")];

      // 关卡按钮：打开设置面板并展开关卡下拉
      qbLevel.addEventListener("click", () => {
        openSettingsPanel("sec-level");
        document.getElementById("level-face").click();
      });
      // 同步关卡名（level-face 的文字由 refreshStyledSelect 更新）
      const syncQbLevelName = () => {
        const face = document.getElementById("level-face");
        qbLevelName.textContent = face ? face.textContent.trim() : "";
      };
      // 用 MutationObserver 监听关卡 face 文本变化，避免侵入多处更新点
      const levelFaceEl = document.getElementById("level-face");
      if (levelFaceEl && window.MutationObserver) {
        new MutationObserver(syncQbLevelName).observe(levelFaceEl, { childList: true, characterData: true, subtree: true });
      }
      syncQbLevelName();

      // 随机新局
      qbRandom.addEventListener("click", () => document.getElementById("btn-random").click());

      // 循环选中：内部块被挡住时，用它或长按/Alt+点击切到目标块
      document.getElementById("qb-prev-block").addEventListener("click", () => cycleSelectedBlock(-1));
      document.getElementById("qb-next-block").addEventListener("click", () => cycleSelectedBlock(1));

      // 视角预设
      qbViews.forEach(btn => {
        btn.addEventListener("click", () => {
          const view = btn.dataset.view;
          const target = document.querySelector(`#camera-presets button[data-view="${view}"]`);
          if (target) target.click();
          qbViews.forEach(b => b.classList.toggle("active", b === btn));
        });
      });
      // 设置面板内切换视角时同步底栏高亮
      document.querySelectorAll("#camera-presets button").forEach(btn => {
        btn.addEventListener("click", () => {
          qbViews.forEach(b => b.classList.toggle("active", b.dataset.view === btn.dataset.view));
        });
      });

      // 透视开关
      qbXray.addEventListener("click", () => document.getElementById("btn-xray").click());
      const syncQbXray = () => {
        qbXray.classList.toggle("active", document.getElementById("btn-xray").classList.contains("active"));
      };
      const xrayBtn = document.getElementById("btn-xray");
      if (xrayBtn && window.MutationObserver) {
        new MutationObserver(syncQbXray).observe(xrayBtn, { attributes: true, attributeFilter: ["class"] });
      }
      syncQbXray();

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
          if (nextMode === gameMode) return;
          if (isGenerating) {
            showToast(t().generating, 1600);
            return;
          }
          gameMode = nextMode;
          document.querySelectorAll("#mode-switch .mode-btn").forEach(b => {
            const isAct = b.dataset.mode === gameMode;
            b.classList.toggle("active", isAct);
            b.classList.toggle("gravity-active", isAct && gameMode === "gravity");
          });
          cameraPulse();
          loadBuiltInLevel(0);
        });
      });

      document.getElementById("level-select").addEventListener("change", (e) => {
        if (e.target.value === "random") return;
        loadBuiltInLevel(Number(e.target.value));
      });

      // 走查钩子：?debug-win 直接打开通关结算弹窗（只在开发构建里生效）
      if (IS_DEV_BUILD && new URLSearchParams(window.location.search).has("debug-win")) {
        window.setTimeout(() => {
          const dict = t();
          const par = Number(activeLevel.precomputedPar) || 4;
          document.getElementById("win-stars").textContent = "★★★";
          document.getElementById("win-moves").textContent = `${par}${dict.stepUnit}`;
          document.getElementById("win-par").textContent = `${par}${dict.stepUnit}`;
          document.getElementById("win-time").textContent = formatTime(74);
          document.getElementById("win-modal").classList.add("open");
          document.getElementById("btn-next-level").focus();
        }, 900);
      }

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
          const { result: sol, status } = await solveAsyncDetailed(gridSize, blocks, exitDef, {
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
          } else if (status === "exhausted") {
            // 搜索空间已穷尽：这是真的无解，叫玩家「再等等」只会让人反复试错。
            showToast(t().hintUnsolvable, 3200, "warn");
          } else {
            showToast(t().hintDeep, 2200, "warn");
          }
        } catch (err) {
          console.warn("[Klotski3D] 提示求解失败:", err);
          showToast(t().hintDeep, 2200, "warn");
        } finally {
          btnHint.disabled = false;
        }
      });

      function syncSoundIconUI() {
        document.getElementById("icon-sound-on").style.display = audio.muted ? "none" : "block";
        document.getElementById("icon-sound-off").style.display = audio.muted ? "block" : "none";
      }

      // 主题：深浅切换只涉及 CSS 变量（棋盘 canvas 透明），持久化到本地存储
      let theme = safeGet(`${STORAGE_KEY_PREFIX}theme`) === "dark" ? "dark" : "light";

      function applyTheme(mode) {
        theme = mode === "dark" ? "dark" : "light";
        document.documentElement.dataset.theme = theme;
        safeSet(`${STORAGE_KEY_PREFIX}theme`, theme);
        const btnTheme = document.getElementById("btn-theme");
        btnTheme.textContent = theme === "dark" ? t().themeLight : t().themeDark;
        needsRender = true;
      }
      applyTheme(theme);
      applyViewLock();

      document.getElementById("btn-theme").addEventListener("click", () => {
        applyTheme(theme === "dark" ? "light" : "dark");
      });

      document.getElementById("btn-sound").addEventListener("click", () => {
        audio.muted = !audio.muted;
        safeSet(`${STORAGE_KEY_PREFIX}muted`, audio.muted);
        syncSoundIconUI();
        showToast(audio.muted ? t().soundOff : t().soundOn, 1600);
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
        e.currentTarget.textContent = xrayMode ? t().xrayOn : t().xrayOff;
        refreshVisualGuides();
        updateSettingsBadge();
      });

      function applyViewLock() {
        controls.enableRotate = !viewLocked;
        controls.enableZoom = !viewLocked;
        const btn = document.getElementById("btn-lockview");
        btn.classList.toggle("active", viewLocked);
        btn.textContent = viewLocked ? t().lockViewOn : t().lockViewOff;
        btn.setAttribute("aria-pressed", String(viewLocked));
      }

      document.getElementById("btn-lockview").addEventListener("click", () => {
        viewLocked = !viewLocked;
        safeSet(`${STORAGE_KEY_PREFIX}lockview`, viewLocked);
        applyViewLock();
        showToast(viewLocked ? t().lockViewOn : t().lockViewOff, 1600);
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

      // 视口横竖切换会改变 getResponsiveCameraScale，但相机距离只在载入关卡时算过一次，
      // 于是手机横竖屏一转，构图比例就不对了。这里保留玩家当前的观察角度，只重算距离。
      let lastCameraScale = 0;
      function rescaleCameraToViewport() {
        const next = getBaseCameraScale();
        if (Math.abs(next - lastCameraScale) < 0.01) return;
        lastCameraScale = next;
        const offset = camera.position.clone().sub(controls.target);
        if (offset.lengthSq() < 1e-6) return;
        offset.setLength(new THREE.Vector3(7.1, 6.2, 8.3).length() * next);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      }

      window.addEventListener("resize", () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        rescaleCameraToViewport();
        applyDrawerViewOffset(settingsOpen);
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

        // 来源块柔和呼吸：发光强度随时间起伏，避免静态硬高亮的刺眼感
        if (hoveredGhostAction) {
          const srcBlock = blocks.find(b => b.id === hoveredGhostAction.blockId);
          if (srcBlock) {
            const pulse = 0.55 + 0.45 * Math.sin(clock.elapsedTime * 3.2);
            srcBlock.mesh.material.emissiveIntensity = 0.35 + pulse * 0.35;
            animating = true;
          }
        }
        blocks.forEach(b => {
          if (b.id !== hoveredGhostAction?.blockId) b.mesh.material.emissiveIntensity = 1;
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
        if (!restoreProgress()) loadBuiltInLevel(0);
        animate();
      };
    }
  