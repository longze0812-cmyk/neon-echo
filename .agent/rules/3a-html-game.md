---
trigger: always_on
description: 《霓虹回响》（Neon Echo）纯代码单文件 3A 级 HTML 3D 射击游戏开发铁律、渲染管线规范与分阶段门禁标准。
---

# 《霓虹回响》（Neon Echo）项目铁律

## 1. 技术底座与单文件交付
- **依赖锁定**：强制使用 `three@0.180.0`（r180）+ `Vite` + `vite-plugin-singlefile` + `playwright-core`（调用本机 Chrome，严禁下载额外浏览器本体）。
- **模块化源码**：开发代码按职责拆分在 `src/` 下（如 `main.js`、`textures.js`、`shaders.js`、`postprocessing.js`、`stage1-scene.js`、`debug.js` 等），严禁直接编辑 `dist/`。
- **100% 离线零外部素材**：严禁引用任何外部图片、`.glb`/`.obj` 模型、音频文件、在线 CDN 或 Google Fonts。`npm run build` 产出的唯一 `dist/index.html` 必须断网双击可运行。

## 2. GPU 烘焙 PBR 贴图与 Canvas 2D 边界
- 启动时必须通过 `THREE.WebGLRenderTarget` + GLSL 程序化噪点，在 GPU 端**异步分帧**烘焙 `512px–1024px` 的 `Albedo` / `Roughness` / `Normal` 贴图，并显示赛博战术加载进度条，禁止同步卡死主线程。
- `Canvas 2D` **仅允许**用于文字、工业编号、警告标线与霓虹灯牌纹理；禁止用纯色无纹理材质替代工业表面。

## 3. 着色器注入规范（禁止裸 ShaderMaterial 替代主体）
- 场景主体、地面、掩体、武器必须使用 `THREE.MeshStandardMaterial` + `onBeforeCompile` 注入湿滑积水反光、粗糙度衰减与雨痕流动，完整保留 Three.js 原生 PBR 光照、IBL 与动态阴影。
- 裸 `THREE.ShaderMaterial` 仅允许用于天空背景、全息能量层、雨丝粒子、体积雾片或纯后期 Pass。

```js
// DO: 保留原生 PBR 与阴影，注入湿滑积水效果
const mat = new THREE.MeshStandardMaterial({ map, roughnessMap, normalMap });
mat.onBeforeCompile = (shader) => { /* 注入积水镜面反射与雨痕 uniform */ };

// DON'T: 用裸 ShaderMaterial 替代主体建筑或地面，丢失阴影与 IBL
const badMat = new THREE.ShaderMaterial({ vertexShader, fragmentShader });
```

## 4. HDR 后期管线与大气层次
- 离屏渲染缓冲必须使用 `THREE.HalfFloatType`，配合 `THREE.ACESFilmicToneMapping`、可控阈值 `UnrealBloomPass`（仅让霓虹灯牌与高光发光体溢光，避免全屏泛白糊化）、轻微暗角（Vignette）与胶片颗粒（Film Grain）。
- 场景必须配置指数雨雾（`THREE.FogExp2`）、冷暖对比光源与飘落雨丝粒子。

## 5. 性能预算与画质分级
- 所有重复工业结构（空调外机、支架、护栏立柱、灯具、管卡、雨滴等）强制使用 `THREE.InstancedMesh` 合并渲染。
- 内置 `Low` / `Medium` / `High` 三档画质切换（联动像素比、阴影贴图分辨率、Bloom/颗粒开销与粒子密度），并将用户选择持久化至 `localStorage`。

```js
// DO: 重复构件使用 InstancedMesh
const mesh = new THREE.InstancedMesh(geo, mat, count);

// DON'T: 循环创建几十个独立 Mesh 导致 Draw Calls 飙升
for (let i = 0; i < 60; i++) scene.add(new THREE.Mesh(geo, mat));
```

## 6. 视觉自检闭环（`src/debug.js`）
`src/debug.js` 必须挂载 `window.__DEBUG__`，暴露以下标准验收接口：
- `startGame()`：跳过加载/入口阻断，进入可渲染状态。
- `showTestBench()`：聚焦或切换至材质与资产测试台视图。
- `getCameraPresets()` 与 `applyCameraPreset(index)`：提供至少 **5 个无遮挡固定机位**。
- `getMetrics()`：返回 `{ fps, drawCalls, triangles, textures, geometries }`。

## 7. 验收底线与 4 阶段门禁
- **硬性达标线**：`errorCount === 0`、`FPS >= 45`、`Draw Calls <= 150`。
- **4 阶段严格串行推进**（严禁跳阶段或提前编写后续阶段玩法）：
  1. **阶段 1**：光影、HDR 与材质测试台（消除塑料感，确立雨夜赛博视觉基准）
  2. **阶段 2**：英雄资产特写（第一人称武器与机械敌人高精度建模）
  3. **阶段 3**：音效与打击感闭环（Web Audio 合成音效、后坐力、枪口闪光、抛壳与命中反馈）
  4. **阶段 4**：高密度单关卡总装与单文件打包（3 分钟完整循环、HUD 与 `dist/index.html` 离线验包）
- 每个阶段必须先完成自动化验错与人工级看图自修，并经人类导演看图确认通过后，才能提交阶段 commit 并进入下一阶段。

## 8. 常用验证命令
- 自动化验错与多机位截图：`node verify.mjs`（或 `npm run verify`）
- 单文件生产构建：`npm run build`
