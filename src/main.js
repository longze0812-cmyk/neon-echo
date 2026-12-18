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
import { attachStage2Showcase } from './stage2-showcase.js';
import { initDebugInterface } from './debug.js';

const appEl = document.getElementById('app');
const loadingScreen = document.getElementById('loading-screen');
const loadingBar = document.getElementById('loading-bar');
const loadingStage = document.getElementById('loading-stage');
const loadingPercent = document.getElementById('loading-percent');
const hudRoot = document.getElementById('hud-root');
const hudMetrics = document.getElementById('hud-metrics');
const hudHideBtn = document.getElementById('hud-hide-btn');
const hudRestoreBtn = document.getElementById('hud-restore');
const qualityButtons = Array.from(document.querySelectorAll('[data-quality]'));
const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));

let currentQuality = loadSavedQuality();
let activePresetIndex = 0;
let uiVisible = true;

// =========================================================================
// WebGL2 渲染器初始化
// =========================================================================
const renderer = new THREE.WebGLRenderer({
  antialias: false, // 抗锯齿交由 HalfFloat HDR RenderTarget MSAA 接管
  powerPreference: 'high-performance',
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
appEl.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 400);
camera.position.set(3.6, 2.2, 3.4);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxDistance = 36;
controls.minDistance = 0.45;
controls.maxPolarAngle = Math.PI * 0.495;

// 帧率统计
let fpsSampleFrames = 0;
let fpsLastTime = performance.now();
let currentFps = 60;
let lastRenderCalls = 0;
let lastRenderTriangles = 0;

let stage1 = null;
let stage2 = null;
let postfx = null;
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

function setUiVisible(visible) {
  uiVisible = Boolean(visible);
  if (hudRoot) hudRoot.classList.toggle('is-hidden', !uiVisible);
  if (hudRestoreBtn) hudRestoreBtn.classList.toggle('is-visible', !uiVisible);
}

function syncQualityButtons() {
  for (const btn of qualityButtons) {
    btn.classList.toggle('is-active', btn.dataset.quality === currentQuality);
  }
}

function syncPresetButtons() {
  for (const btn of presetButtons) {
    btn.classList.toggle('is-active', Number(btn.dataset.preset) === activePresetIndex);
  }
}

function applyQuality(tier) {
  if (!QUALITY_PRESETS[tier]) return currentQuality;
  currentQuality = tier;
  saveQuality(tier);
  postfx?.applyQuality(tier);
  stage1?.applyQuality(tier);
  syncQualityButtons();
  return currentQuality;
}

function getAllPresets() {
  if (stage2) return stage2.allPresets;
  if (stage1) return stage1.cameraPresets;
  return [];
}

function applyCameraPreset(indexOrId) {
  const presets = getAllPresets();
  if (!presets.length) return false;

  let safeIndex = 0;
  if (typeof indexOrId === 'string') {
    const found = presets.findIndex((p) => p.id === indexOrId);
    safeIndex = found >= 0 ? found : Math.max(0, Math.min(presets.length - 1, Number(indexOrId) || 0));
  } else {
    safeIndex = Math.max(0, Math.min(presets.length - 1, Number(indexOrId) || 0));
  }

  const preset = presets[safeIndex];
  activePresetIndex = safeIndex;

  stage2?.configureRigForPreset(preset);

  camera.fov = preset.fov || 50;
  camera.position.set(...preset.position);
  camera.updateProjectionMatrix();

  controls.target.set(...preset.target);
  controls.update();

  syncPresetButtons();

  // 立即渲染一帧，保证自动化脚本切机位后立刻拿到稳定画面
  if (postfx) {
    renderer.info.autoReset = false;
    renderer.info.reset();
    postfx.render(elapsed);
    lastRenderCalls = renderer.info.render.calls;
    lastRenderTriangles = renderer.info.render.triangles;
  }
  return true;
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

// 提前注册 window.__DEBUG__，便于 verify.mjs 从页面加载伊始即监听 waitForReady()
const debugApi = initDebugInterface({
  defaultPresetIndex: 5,
  hideLoadingScreen,
  getCameraPresets: getAllPresets,
  applyCameraPreset,
  getMetrics,
  setQuality: applyQuality,
  setUiVisible,
});

// 绑定 UI 控件
qualityButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyQuality(btn.dataset.quality));
});
presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyCameraPreset(Number(btn.dataset.preset)));
});
hudHideBtn?.addEventListener('click', () => setUiVisible(false));
hudRestoreBtn?.addEventListener('click', () => setUiVisible(true));
window.addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') setUiVisible(!uiVisible);
  if (e.key >= '0' && e.key <= '9') applyCameraPreset(Number(e.key));
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postfx?.resize(w, h);
});

// =========================================================================
// 启动流程：异步分帧 GPU 烘焙 -> 构建场景与 HDR 后期 -> 无缝进入渲染循环
// =========================================================================
async function bootstrap() {
  syncQualityButtons();

  const bakedAssets = await bakePBRTexturesAsync(renderer, updateProgressUI);
  stage1 = createStage1Scene(bakedAssets, currentQuality);
  stage2 = attachStage2Showcase(stage1, camera, bakedAssets);
  postfx = createPostProcessing(renderer, stage1.scene, camera, currentQuality);

  // 预热编译全部主场景着色器与 S1/S2 英雄资产贴图，避免切机位时首帧上传掉帧
  updateProgressUI(1.0, 'COMPILING HDR PIPELINE & HERO ASSET SHADERS...');
  stage2.configureRigForPreset(stage2.allPresets[5]);
  renderer.compile(stage1.scene, camera);
  stage1.update(0.016, 1.5);
  stage2.update(0.016, 1.5);
  applyCameraPreset(2);
  applyCameraPreset(9);
  applyCameraPreset(5);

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

  controls.update();
  stage1.update(dt, elapsed);
  stage2?.update(dt, elapsed);

  // EffectComposer 内含多个后处理 Pass，我们统计主场景 RenderPass 的真实几何 Draw Calls
  const infoBefore = renderer.info;
  infoBefore.autoReset = false;
  infoBefore.reset();
  postfx.render(elapsed);
  lastRenderCalls = renderer.info.render.calls;
  lastRenderTriangles = renderer.info.render.triangles;

  fpsSampleFrames += 1;
  const fpsDelta = now - fpsLastTime;
  if (fpsDelta >= 400) {
    currentFps = (fpsSampleFrames * 1000) / fpsDelta;
    fpsSampleFrames = 0;
    fpsLastTime = now;
    if (hudMetrics) {
      hudMetrics.textContent = `FPS ${Math.round(currentFps)} · DC ${lastRenderCalls} · ${currentQuality.toUpperCase()}`;
    }
  }
}

bootstrap().catch((err) => {
  console.error('[Neon Echo] 初始化失败:', err);
  if (loadingStage) loadingStage.textContent = `INIT ERROR: ${err?.message || err}`;
});
