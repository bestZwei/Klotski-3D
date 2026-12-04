// Three.js 场景组装：renderer / 相机 / 灯光 / 分组 / OrbitControls。
// 由 src/legacy/game.js 拆分而来；依赖游戏状态的回调（contextrestored 等）由调用方接线。
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createArchitecturalGrainTexture } from "./geometry";

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  container.appendChild(renderer.domElement);

  renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());
  renderer.domElement.addEventListener("webglcontextlost", (e) => e.preventDefault(), false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(7.2, 6.2, 8.4);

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

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 4.5;
  controls.maxDistance = 21;

  return {
    renderer,
    scene,
    camera,
    controls,
    boardGroup,
    blockGroup,
    ghostGroup,
    projGroup,
    particleGroup,
    grainTexture
  };
}
