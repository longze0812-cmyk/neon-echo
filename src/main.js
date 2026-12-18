import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bakePBRTexturesAsync } from './textures.js';
import {
  createPostProcessing,
  loadSavedQuality,
  QUALITY_PRESETS,
  saveQuality,
} from './postprocessing.js';
import { createStage1Scene } from './stage1-scene.js';
import { createExpandedLevel } from './level.js';
import { createHeroMaterials } from './assets/asset-kit.js';
import { createPulseRifle } from './assets/pulse-rifle.js';
import { createAudioEngine } from './audio.js';
import { createCombatJuiceSystem } from './combat-juice.js';
import { createAISystem } from './ai.js';
import { createHudController, loadSavedSensitivity } from './hud.js';
import { createGameController } from './game.js';
import { initDebugInterface } from './debug.js';

const appEl = document.getElementById('app');
const loadingScreen = document.getElementById('loading-screen');
const loadingBar = document.getElementById('loading-bar');
const loadingStage = document.getElementById('loading-stage');
const loadingPercent = document.getElementById('loading-percent');

let currentQuality = loadSavedQuality();
let currentSens = loadSavedSensitivity();

// =========================================================================
// WebGL2 渲染器初始化
// =========================================================================
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: 'high-performance',
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.outputColorSpace = THREE.SRGBColorSpace;
appEl.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.05, 420);
camera.position.set(4.8, 4.4, 15.8);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxDistance = 68;
controls.minDistance = 0.6;
controls.maxPolarAngle = Math.PI * 0.495;
controls.enabled = false;

// 帧率与渲染统计
let fpsSampleFrames = 0;
let fpsLastTime = performance.now();
let currentFps = 60;
let lastRenderCalls = 0;
let lastRenderTriangles = 0;

let stage1 = null;
let level = null;
let heroMaterials = null;
let fpsWeaponRig = null;
let fpsRifle = null;
let ai = null;
let audio = null;
let combatJuice = null;
let hud = null;
let game = null;
let postfx = null;
let cameraPresets = [];

let elapsed = 0;
let lastTick = performance.now();

function updateProgressUI(progress, label) {
  const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
  if (loadingBar) loadingBar.style.width = `${pct}%`;
  if (loadingPercent) loadingPercent.textContent = `${pct}%`;
  if (loadingStage && label) loadingStage.textContent = label;
}

function hideLoadingScreen() {
  if (!loadingScreen) return;
  loadingScreen.dataset.loading = 'false';
  loadingScreen.classList.add('is-hidden');
}

function renderOneFrameImmediate() {
  if (!postfx) return;
  renderer.info.autoReset = false;
  renderer.info.reset();
  postfx.render(elapsed);
  lastRenderCalls = renderer.info.render.calls;
  lastRenderTriangles = renderer.info.render.triangles;
}

function applyQuality(tier) {
  if (!QUALITY_PRESETS[tier]) return currentQuality;
  currentQuality = tier;
  saveQuality(tier);
  postfx?.applyQuality(tier);
  stage1?.applyQuality(tier);
  hud?.setQualityUI(tier);
  return currentQuality;
}

function applyCameraPreset(indexOrId) {
  if (!cameraPresets.length) return false;
  let safeIndex = 0;
  if (typeof indexOrId === 'string') {
    const found = cameraPresets.findIndex((p) => p.id === indexOrId);
    safeIndex = found >= 0 ? found : Math.max(0, Math.min(cameraPresets.length - 1, Number(indexOrId) || 0));
  } else {
    safeIndex = Math.max(0, Math.min(cameraPresets.length - 1, Number(indexOrId) || 0));
  }

  const preset = cameraPresets[safeIndex];
  const isTestBench = safeIndex === 2;
  stage1?.setTestBenchVisible?.(isTestBench);
  if (ai?.root) ai.root.visible = !isTestBench;
  if (isTestBench) combatJuice?.clearAll?.();
  game?.enterDebugView(true);
  camera.fov = preset.fov || 50;
  camera.position.set(...preset.position);
  camera.updateProjectionMatrix();
  controls.target.set(...preset.target);
  controls.update();
  renderOneFrameImmediate();
  return true;
}

function applyStage4Shot(slotIndex) {
  if (!game) return null;
  stage1?.setTestBenchVisible?.(false);
  if (ai?.root) ai.root.visible = true;
  const info = game.applyStage4Shot(slotIndex);
  renderOneFrameImmediate();
  return info;
}

function getMetrics() {
  return {
    fps: Number(currentFps.toFixed(1)),
    drawCalls: lastRenderCalls || renderer.info.render.calls,
    triangles: lastRenderTriangles || renderer.info.render.triangles,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
    quality: currentQuality,
  };
}

// 提前注册 window.__DEBUG__，便于 verify.mjs 从页面伊始即可 waitForReady()
const debugApi = initDebugInterface({
  hideLoadingScreen,
  startMission: (opts) => {
    stage1?.setTestBenchVisible?.(false);
    if (ai?.root) ai.root.visible = true;
    game?.startMission(opts);
    renderOneFrameImmediate();
    return true;
  },
  enterBriefing: () => {
    stage1?.setTestBenchVisible?.(false);
    if (ai?.root) ai.root.visible = true;
    game?.enterBriefing();
    renderOneFrameImmediate();
  },
  getCameraPresets: () => cameraPresets,
  applyCameraPreset,
  getMetrics,
  setQuality: applyQuality,
  setDevBarVisible: (visible) => hud?.setDevBarVisible(visible) ?? false,
  getStage4Shots: () => game?.stage4ShotSpecs || [],
  applyStage4Shot,
  triggerFire: () => game?.fireSingleShot() ?? false,
  triggerReload: () => game?.startReload({ force: true }) ?? false,
  setMuted: (muted) => {
    const res = audio?.setMuted(muted) ?? false;
    hud?.setMutedUI(res);
    return res;
  },
  testAudioEngine: () => audio?.runSelfTest(),
  getGameState: () => game?.getState() ?? null,
});

// 全局快捷键：F9 开关开发者工具栏（默认隐藏），M 静音
window.addEventListener('keydown', (e) => {
  if (e.code === 'F9') {
    e.preventDefault();
    hud?.setDevBarVisible(!hud.isDevBarVisible());
  }
  if ((e.key === 'm' || e.key === 'M') && audio) {
    const muted = audio.toggleMuted();
    hud?.setMutedUI(muted);
  }
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postfx?.resize(w, h);
});

// =========================================================================
// 启动流程：异步分帧 GPU 烘焙 -> 总装阶段 4 立体天台战区、英雄资产、AI 与 HUD
// =========================================================================
async function bootstrap() {
  const bakedAssets = await bakePBRTexturesAsync(renderer, updateProgressUI);

  updateProgressUI(0.92, 'ASSEMBLING 56M ROOFTOP ARENA & HERO ASSETS...');
  stage1 = createStage1Scene(bakedAssets, currentQuality, { expandedArena: true });
  level = createExpandedLevel(stage1);
  heroMaterials = createHeroMaterials(bakedAssets);

  if (!camera.parent) stage1.scene.add(camera);

  // 第一人称脉冲步枪挂架 + 柔和贴身双点武器补光
  fpsWeaponRig = new THREE.Group();
  fpsWeaponRig.name = 'FPSWeaponRig';
  camera.add(fpsWeaponRig);

  fpsRifle = createPulseRifle(heroMaterials, { castShadow: false, receiveShadow: true });
  const fpsBasePos = new THREE.Vector3(0.204, -0.168, -0.488);
  const fpsBaseRot = new THREE.Euler(0.030, 0.082, -0.022, 'YXZ');
  fpsRifle.group.position.copy(fpsBasePos);
  fpsRifle.group.rotation.copy(fpsBaseRot);
  fpsWeaponRig.add(fpsRifle.group);

  // 克制单点武器键光（确保拉丝枪身、铜线圈与全息瞄具在暗处依然高级立体，仅 1 盏贴身灯零开销）
  const weaponKeyLight = new THREE.PointLight(0xa4e6ff, 3.6, 2.4, 1.85);
  weaponKeyLight.position.set(-0.30, 0.36, -0.34);
  fpsWeaponRig.add(weaponKeyLight);
  fpsWeaponRig.visible = false;

  audio = createAudioEngine();
  combatJuice = createCombatJuiceSystem({
    scene: stage1.scene,
    camera,
    fpsRifle,
    audio,
    sampleFloorY: (x, z, curY) => level.collision.sampleFloor(x, z, curY, 0.24).y,
  });

  // 先建立回调桥，避免 ai 与 game 循环依赖
  let gameRef = null;
  ai = createAISystem({
    scene: stage1.scene,
    level,
    heroMaterials,
    combatJuice,
    audio,
    callbacks: {
      onJammerDestroyed: (j, count, total) => gameRef?.onJammerDestroyed(j, count, total),
      onEnemyDestroyed: (e, count, total) => gameRef?.onEnemyDestroyed(e, count, total),
    },
  });

  hud = createHudController({
    onStartMission: () => game?.startMission({ lockPointer: true }),
    onResumeMission: () => game?.resumeMission(),
    onRestartMission: () => game?.startMission({ lockPointer: true }),
    onQualityChange: (tier) => applyQuality(tier),
    onSensitivityChange: (val) => {
      currentSens = val;
      game?.setSensitivity(val);
    },
    onToggleMute: () => {
      const m = audio.toggleMuted();
      hud.setMutedUI(m);
    },
    onSelectCameraPreset: (idx) => applyCameraPreset(idx),
    onReturnFromDebug: () => {
      if (ai?.root) ai.root.visible = true;
      game?.exitDebugView();
    },
  });
  hud.setQualityUI(currentQuality);
  hud.setSensitivityUI(currentSens);
  hud.setMutedUI(audio.isMuted());

  game = createGameController({
    camera,
    controls,
    domElement: renderer.domElement,
    stage1,
    level,
    ai,
    fpsWeaponRig,
    fpsRifle,
    fpsBasePos,
    fpsBaseRot,
    combatJuice,
    audio,
    hud,
    initialSensitivity: currentSens,
  });
  gameRef = game;

  // 组装全套 6 个无遮挡标准验收机位（兼容 S1 全部 5 机位 + 阶段 4 立体战区高空全景）
  cameraPresets = [
    ...stage1.cameraPresets,
    {
      index: 5,
      id: 's4-aerial-arena',
      stage: 4,
      name: '阶段 4 完整 56m 立体天台战区与 3 座干扰塔全景',
      position: [...level.aerialOverviewPreset.position],
      target: [...level.aerialOverviewPreset.target],
      fov: level.aerialOverviewPreset.fov,
    },
  ];

  postfx = createPostProcessing(renderer, stage1.scene, camera, currentQuality);

  // 预热编译全部着色器与特效池（短暂打开特效池可见性参与编译，编译后立刻清零隐藏节省闲置 DC）
  updateProgressUI(1.0, 'COMPILING HDR PIPELINE & COMBAT SHADERS...');
  fpsWeaponRig.visible = true;
  combatJuice.root.children.forEach((child) => {
    child.visible = true;
  });
  renderer.compile(stage1.scene, camera);
  combatJuice.clearAll();
  fpsWeaponRig.visible = false;

  stage1.update(0.016, 1.0);
  ai.update(0.016, 1.0, { playerEyePos: null, combatActive: false });
  combatJuice.update(0.016, 1.0);
  game.enterBriefing();
  renderOneFrameImmediate();

  hideLoadingScreen();
  debugApi.markReady();

  lastTick = performance.now();
  fpsLastTime = lastTick;
  requestAnimationFrame(animate);
}

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
  lastTick = now;
  elapsed += dt;

  if (controls.enabled) {
    controls.update();
  }
  stage1.update(dt, elapsed);
  game?.update(dt, elapsed);
  combatJuice?.update(dt, elapsed);

  renderer.info.autoReset = false;
  renderer.info.reset();
  postfx.render(elapsed);
  lastRenderCalls = renderer.info.render.calls;
  lastRenderTriangles = renderer.info.render.triangles;

  fpsSampleFrames += 1;
  const fpsDelta = now - fpsLastTime;
  if (fpsDelta >= 400) {
    currentFps = (fpsSampleFrames * 1000) / fpsDelta;
    fpsSampleFrames = 0;
    fpsLastTime = now;
    hud?.updateDevMetrics(`FPS ${Math.round(currentFps)} · DC ${lastRenderCalls} · ${currentQuality.toUpperCase()}`);
  }
}

bootstrap().catch((err) => {
  console.error('[Neon Echo] 初始化失败:', err);
  if (loadingStage) loadingStage.textContent = `INIT ERROR: ${err?.message || err}`;
});
