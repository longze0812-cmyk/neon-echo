import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  applyWetSurfaceShader,
  createCyberSkyMaterial,
  createHologramVeilMaterial,
  createRainStreakMaterial,
  createSteamPlumeMaterial,
  wetShaderUniforms,
} from './shaders.js';
import { QUALITY_PRESETS } from './postprocessing.js';

function scaleUV(geo, su, sv = su) {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * 合并多个同材质几何体为单一 BufferGeometry，显著压低 Draw Calls
 */
function mergeParts(parts) {
  const normalized = parts.map((g) => {
    const nonIndexed = g.index ? g.toNonIndexed() : g.clone();
    g.dispose();
    return nonIndexed;
  });
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  return merged;
}

function createInstanced(geometry, material, transforms, { castShadow = true, receiveShadow = true } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.pos[0], t.pos[1], t.pos[2]);
    if (t.rot) dummy.rotation.set(t.rot[0], t.rot[1], t.rot[2]);
    else dummy.rotation.set(0, 0, 0);
    if (t.scale) dummy.scale.set(t.scale[0], t.scale[1], t.scale[2]);
    else dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

/**
 * 构建阶段 1 核心场景（支持阶段 4 56m × 56m 扩建战区无缝复用全部材质、布光与地标）
 */
export function createStage1Scene(bakedAssets, initialTier = 'high', options = {}) {
  const { expandedArena = false } = options;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050b16);
  scene.fog = new THREE.FogExp2(0x06101e, expandedArena ? 0.0112 : 0.0128);
  scene.environment = bakedAssets.envMap;

  const qCfg = QUALITY_PRESETS[initialTier] || QUALITY_PRESETS.high;

  // =========================================================================
  // 1. 5 套核心 GPU 烘焙 PBR 材质（全部基于 MeshStandardMaterial + onBeforeCompile）
  // =========================================================================
  const { pbr, signs, helipadDecal, plaques, skyscraperWindows } = bakedAssets;

  const matAsphaltFloor = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: pbr.asphalt.map,
      roughnessMap: pbr.asphalt.roughnessMap,
      normalMap: pbr.asphalt.normalMap,
      normalScale: new THREE.Vector2(1.12, 1.12),
      metalness: 0.06,
      roughness: 0.92,
      envMapIntensity: 1.25,
    }),
    {
      wetness: 0.92,
      puddleStrength: 1.0,
      puddleScale: 0.23,
      rainStreakStrength: 0.0,
      neonReflectStrength: 1.08,
    }
  );

  const matAsphaltSample = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: pbr.asphalt.map,
      roughnessMap: pbr.asphalt.roughnessMap,
      normalMap: pbr.asphalt.normalMap,
      normalScale: new THREE.Vector2(1.45, 1.45),
      metalness: 0.05,
      roughness: 0.95,
      envMapIntensity: 1.12,
    }),
    {
      wetness: 0.72,
      puddleStrength: 0.28,
      puddleScale: 0.9,
      rainStreakStrength: 0.42,
      neonReflectStrength: 0.0,
      instUvDensity: 0.42,
    }
  );

  const matBrushedSteel = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: pbr.brushedSteel.map,
      roughnessMap: pbr.brushedSteel.roughnessMap,
      normalMap: pbr.brushedSteel.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      metalness: 0.86,
      roughness: 0.88,
      envMapIntensity: 1.38,
    }),
    {
      wetness: 0.78,
      puddleStrength: 0.14,
      rainStreakStrength: 0.62,
      splashHeight: 0.55,
      instUvDensity: 0.48,
    }
  );

  const matPaintedMetal = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: pbr.paintedMetal.map,
      roughnessMap: pbr.paintedMetal.roughnessMap,
      normalMap: pbr.paintedMetal.normalMap,
      normalScale: new THREE.Vector2(1.32, 1.32),
      metalness: 0.36,
      roughness: 0.95,
      envMapIntensity: 1.15,
    }),
    {
      wetness: 0.80,
      puddleStrength: 0.16,
      rainStreakStrength: 0.72,
      splashHeight: 0.45,
      instUvDensity: 0.58,
    }
  );

  const matCorrugated = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: pbr.corrugated.map,
      roughnessMap: pbr.corrugated.roughnessMap,
      normalMap: pbr.corrugated.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      metalness: 0.76,
      roughness: 0.90,
      envMapIntensity: 1.24,
    }),
    {
      wetness: 0.82,
      puddleStrength: 0.0,
      rainStreakStrength: 0.82,
      splashHeight: 0.7,
      instUvDensity: 0.46,
    }
  );

  const matFrostedGlass = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: pbr.frostedGlass.map,
      roughnessMap: pbr.frostedGlass.roughnessMap,
      normalMap: pbr.frostedGlass.normalMap,
      normalScale: new THREE.Vector2(1.75, 1.75),
      metalness: 0.12,
      roughness: 0.90,
      transparent: true,
      opacity: 0.74,
      envMapIntensity: 1.95,
      side: THREE.DoubleSide,
    }),
    {
      wetness: 0.9,
      puddleStrength: 0.0,
      rainStreakStrength: 0.9,
      frostedGlass: true,
    }
  );

  const matDarkTrim = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      color: 0x151b23,
      roughnessMap: pbr.brushedSteel.roughnessMap,
      normalMap: pbr.brushedSteel.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      metalness: 0.82,
      roughness: 0.54,
      envMapIntensity: 1.25,
    }),
    { wetness: 0.7, rainStreakStrength: 0.4, instUvDensity: 0.55 }
  );

  const matHazardYellow = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      color: 0xd98a18,
      roughnessMap: pbr.paintedMetal.roughnessMap,
      normalMap: pbr.paintedMetal.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      metalness: 0.24,
      roughness: 0.68,
      envMapIntensity: 1.0,
    }),
    { wetness: 0.75, rainStreakStrength: 0.5, instUvDensity: 0.5 }
  );

  // 远景摩天楼材质（叠加程序化窗格灯带 emissiveMap，层次感瞬间拉满）
  const matSkyscraper = new THREE.MeshStandardMaterial({
    color: 0x0a1320,
    roughnessMap: pbr.corrugated.roughnessMap,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: skyscraperWindows,
    emissiveIntensity: 0.65,
    metalness: 0.58,
    roughness: 0.62,
    envMapIntensity: 0.75,
  });

  // 发光点缀材质（精准控制 emissiveIntensity，确保高级 Bloom 而不糊片）
  const beaconMatCyan = new THREE.MeshStandardMaterial({
    color: 0x062028,
    emissive: 0x00e6ff,
    emissiveIntensity: 2.15,
    roughness: 0.2,
  });
  const beaconMatAmber = new THREE.MeshStandardMaterial({
    color: 0x261204,
    emissive: 0xff861a,
    emissiveIntensity: 2.25,
    roughness: 0.2,
  });
  const beaconMatMagenta = new THREE.MeshStandardMaterial({
    color: 0x240614,
    emissive: 0xff227d,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const benchTrimMat = new THREE.MeshStandardMaterial({
    color: 0x08222c,
    emissive: 0x00d8f0,
    emissiveIntensity: 1.35,
    roughness: 0.25,
  });

  // =========================================================================
  // 2. 赛博雨夜天空穹顶与冷暖对比布光
  // =========================================================================
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 20), createCyberSkyMaterial());
  scene.add(skyDome);

  const hemiLight = new THREE.HemisphereLight(0x2c6492, 0x0b1420, expandedArena ? 0.62 : 0.44);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0x70b2eb, expandedArena ? 1.38 : 1.28);
  dirLight.position.set(16, 26, -18);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(qCfg.shadowMapSize, qCfg.shadowMapSize);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = expandedArena ? 96 : 52;
  const shadowExtent = expandedArena ? 32 : 16;
  dirLight.shadow.camera.left = -shadowExtent;
  dirLight.shadow.camera.right = shadowExtent;
  dirLight.shadow.camera.top = shadowExtent;
  dirLight.shadow.camera.bottom = -shadowExtent;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.028;
  scene.add(dirLight);

  const neonLights = [];
  const addPointLight = (hex, intensity, distance, pos, flicker = null, decay = 2.0) => {
    const l = new THREE.PointLight(hex, intensity, distance, decay);
    l.position.set(...pos);
    scene.add(l);
    if (flicker) neonLights.push({ light: l, base: intensity, ...flicker });
    return l;
  };

  // 光随牌走、衰减自然：
  // 1) 「霓虹回响」下方偏前青色漫射光（避开牌面正中镜面高光）
  addPointLight(0x00dcf5, 13, 16, [-5.4, 3.2, -5.0], { speed: 5.2, amp: 0.05, phase: 0.2 }, 1.9);
  // 2) 「高压危险」下方暖琥珀/橙黄地面补光
  addPointLight(0xff8418, 16, 13.5, [-5.9, 1.45, -3.2], { speed: 8.6, amp: 0.07, phase: 1.7 }, 1.9);
  // 3) 「天台停机坪」下方洋红地面补光（适度克制，保留沥青表面质感）
  addPointLight(0xff2480, 11.0, 13.5, [-3.6, 1.55, -7.7], { speed: 4.1, amp: 0.05, phase: 3.1 }, 1.95);
  // 右侧空调与配电工业区暖琥珀钠灯
  addPointLight(0xff9630, 14, 17, [7.6, 3.8, -4.0], null, 1.85);
  if (!expandedArena) {
    addPointLight(0x38c0f5, 7, 12, [7.4, 2.4, 2.0], null, 2.0);
    // 材质测试台均衡三点 Lookdev 雕塑光 + MAT-01 专属补光
    addPointLight(0x76d6ff, 10.5, 13, [-3.6, 2.75, 9.2], null, 1.85);
    addPointLight(0xff9842, 9.0, 13, [3.8, 2.75, 9.3], null, 1.85);
    addPointLight(0xa4dcff, 4.8, 11, [0.0, 3.5, 8.8], null, 1.9);
    addPointLight(0x98d8ff, 5.2, 6.2, [-3.25, 1.78, 7.85], null, 2.0);
    addPointLight(0xffb466, 3.2, 4.8, [-4.35, 1.65, 5.95], null, 2.0);
  }
  // 注：扩建模式下不再动态切换额外 PointLight，避免切换 TestBench 触发全场景着色器重编译卡顿

  // =========================================================================
  // 3. 天台主结构切片（扩建战区模式下无缝延展至 56m × 56m，保持同等地面 UV 精度）
  // =========================================================================
  const deckW = expandedArena ? 56 : 28;
  const deckD = expandedArena ? 56 : 28;
  const deckGeo = scaleUV(new THREE.BoxGeometry(deckW, 1.0, deckD), expandedArena ? 14 : 7, expandedArena ? 14 : 7);
  const deckMesh = new THREE.Mesh(deckGeo, matAsphaltFloor);
  deckMesh.position.set(0, -0.5, expandedArena ? -2.0 : -1.5);
  deckMesh.receiveShadow = true;
  scene.add(deckMesh);

  const helipadMat = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: helipadDecal,
      roughnessMap: pbr.asphalt.roughnessMap,
      normalMap: pbr.asphalt.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      transparent: true,
      opacity: 0.86,
      roughness: 0.76,
      metalness: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    {
      wetness: 0.9,
      puddleStrength: 0.85,
      puddleScale: 0.23,
      neonReflectStrength: 0.78,
    }
  );
  const helipadGeo = new THREE.PlaneGeometry(8.6, 8.6);
  helipadGeo.rotateX(-Math.PI / 2);
  const helipadMesh = new THREE.Mesh(helipadGeo, helipadMat);
  helipadMesh.position.set(0.4, 0.008, -2.6);
  helipadMesh.receiveShadow = true;
  scene.add(helipadMesh);

  // 四周混凝土女儿墙与护栏（仅在非扩建模式下生成 28m 围栏；扩建战区模式下由 level.js 统一生成 56m 外圈）
  if (!expandedArena) {
    const parapetPieces = [
      { pos: [0, 0.42, -15.3], scale: [28, 0.84, 0.46] },
      { pos: [0, 0.36, 12.3], scale: [28, 0.72, 0.46] },
      { pos: [-13.8, 0.42, -1.5], scale: [0.46, 0.84, 27.6] },
      { pos: [13.8, 0.42, -1.5], scale: [0.46, 0.84, 27.6] },
    ];
    scene.add(createInstanced(scaleUV(new THREE.BoxGeometry(1, 1, 1), 2, 1), matAsphaltSample, parapetPieces));

    const postTransforms = [];
    const railTransforms = [];
    for (let x = -12.5; x <= 12.5; x += 2.5) {
      postTransforms.push({ pos: [x, 1.24, -15.22], scale: [0.06, 0.84, 0.06] });
    }
    railTransforms.push({ pos: [0, 1.56, -15.22], scale: [25.6, 0.045, 0.045] });
    railTransforms.push({ pos: [0, 1.22, -15.22], scale: [25.6, 0.035, 0.035] });
    for (let z = -13.5; z <= 10.5; z += 2.4) {
      postTransforms.push({ pos: [13.72, 1.24, z], scale: [0.06, 0.84, 0.06] });
      postTransforms.push({ pos: [-13.72, 1.24, z], scale: [0.06, 0.84, 0.06] });
    }
    railTransforms.push({ pos: [13.72, 1.56, -1.5], scale: [0.045, 0.045, 24.4] });
    railTransforms.push({ pos: [13.72, 1.22, -1.5], scale: [0.035, 0.035, 24.4] });
    railTransforms.push({ pos: [-13.72, 1.56, -1.5], scale: [0.045, 0.045, 24.4] });
    railTransforms.push({ pos: [-13.72, 1.22, -1.5], scale: [0.035, 0.035, 24.4] });

    scene.add(createInstanced(new THREE.BoxGeometry(1, 1, 1), matDarkTrim, postTransforms, { castShadow: false }));
    scene.add(createInstanced(new THREE.BoxGeometry(1, 1, 1), matBrushedSteel, railTransforms, { castShadow: false }));
  }

  // 左侧机械机房、高压变电间与右侧值班雨棚（按相同材质合批为 2 个静态网格，视觉 100% 一致，立省 6 Draw Calls）
  const gPenthouseMain = scaleUV(new THREE.BoxGeometry(4.8, 4.2, 8.6), 2.5, 1.6);
  gPenthouseMain.translate(-10.4, 2.1, -4.6);
  const gKioskRoof = scaleUV(new THREE.BoxGeometry(3.9, 0.28, 5.4), 1.8, 2.2);
  gKioskRoof.translate(10.6, 3.14, 0.6);
  const corrugatedBuildings = new THREE.Mesh(mergeParts([gPenthouseMain, gKioskRoof]), matCorrugated);
  corrugatedBuildings.castShadow = true;
  corrugatedBuildings.receiveShadow = true;
  scene.add(corrugatedBuildings);

  const gPenthouseRoof = scaleUV(new THREE.BoxGeometry(5.2, 0.32, 9.0), 2.0, 3.0);
  gPenthouseRoof.translate(-10.4, 4.36, -4.6);
  const gNorthBulkhead = scaleUV(new THREE.BoxGeometry(4.4, 5.4, 3.6), 2.0, 2.2);
  gNorthBulkhead.translate(-9.4, 2.7, -10.8);
  const gKioskBase = scaleUV(new THREE.BoxGeometry(3.4, 1.05, 4.8), 1.6, 1.0);
  gKioskBase.translate(10.6, 0.525, 0.6);
  // 观察亭内部暗色值班操控台与机柜轮廓（合批入 steelBuildings，0 额外 Draw Call，彻底消除纯蓝方块违和感）
  const gKioskConsole = scaleUV(new THREE.BoxGeometry(1.75, 1.25, 3.2), 1.2, 1.0);
  gKioskConsole.translate(10.95, 1.68, 0.6);
  const gKioskColumn1 = scaleUV(new THREE.BoxGeometry(0.16, 2.0, 0.16), 0.5, 1.2);
  gKioskColumn1.translate(8.98, 2.04, -1.72);
  const gKioskColumn2 = scaleUV(new THREE.BoxGeometry(0.16, 2.0, 0.16), 0.5, 1.2);
  gKioskColumn2.translate(8.98, 2.04, 2.86);
  const steelBuildings = new THREE.Mesh(
    mergeParts([gPenthouseRoof, gNorthBulkhead, gKioskBase, gKioskConsole, gKioskColumn1, gKioskColumn2]),
    matBrushedSteel
  );
  steelBuildings.castShadow = true;
  steelBuildings.receiveShadow = true;
  scene.add(steelBuildings);

  // 观察亭内低调内嵌终端屏幕微光灯带（透过磨砂雨滴玻璃散发克制层次，而非实心荧光蓝块）
  const kioskInnerGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.34, 2.35),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x1688a8).multiplyScalar(0.85) })
  );
  kioskInnerGlow.position.set(10.02, 2.18, 0.6);
  scene.add(kioskInnerGlow);

  // 合并观察亭两块磨砂玻璃为一个 Mesh 节省 Draw Call
  const gWest = scaleUV(new THREE.PlaneGeometry(4.4, 1.92), 2.0, 1.0);
  gWest.rotateY(-Math.PI / 2);
  gWest.translate(8.92, 2.02, 0.6);
  const gNorth = scaleUV(new THREE.PlaneGeometry(3.1, 1.92), 1.5, 1.0);
  gNorth.rotateY(Math.PI);
  gNorth.translate(10.6, 2.02, -1.78);
  scene.add(new THREE.Mesh(mergeParts([gWest, gNorth]), matFrostedGlass));

  // =========================================================================
  // 4. 高密度重复工业设施（全 InstancedMesh）
  // =========================================================================
  const acBodyTransforms = [];
  const acFanTransforms = [];
  const acFrameTransforms = [];
  const acPositions = [
    [9.4, 0.62, -9.8], [9.4, 0.62, -7.8], [9.4, 0.62, -5.8], [9.4, 0.62, -3.8],
    [9.4, 1.98, -9.8], [9.4, 1.98, -7.8], [9.4, 1.98, -5.8], [9.4, 1.98, -3.8],
    [-7.3, 0.62, 1.2], [-7.3, 0.62, 3.1],
  ];
  for (const [ax, ay, az] of acPositions) {
    const faceSign = ax > 0 ? -1 : 1;
    acBodyTransforms.push({ pos: [ax, ay, az], scale: [1.15, 1.05, 1.48] });
    acFanTransforms.push({
      pos: [ax + faceSign * 0.59, ay + 0.04, az],
      rot: [0, 0, Math.PI / 2],
      scale: [0.38, 0.08, 0.38],
    });
    acFrameTransforms.push({ pos: [ax, ay - 0.56, az - 0.56], scale: [1.28, 0.1, 0.1] });
    acFrameTransforms.push({ pos: [ax, ay - 0.56, az + 0.56], scale: [1.28, 0.1, 0.1] });
  }
  for (const zP of [-10.7, -8.8, -6.8, -4.8, -2.9]) {
    acFrameTransforms.push({ pos: [8.75, 1.42, zP], scale: [0.09, 2.84, 0.09] });
    acFrameTransforms.push({ pos: [10.05, 1.42, zP], scale: [0.09, 2.84, 0.09] });
  }

  // 排风方管（与灯箱外壳同属 matBrushedSteel，下文合并为单一 InstancedMesh）
  const ductTransforms = [
    { pos: [10.6, 3.15, -6.8], scale: [0.85, 0.72, 9.2] },
    { pos: [10.6, 1.9, -11.3], scale: [0.85, 3.2, 0.78] },
    { pos: [-10.4, 4.92, -4.4], scale: [0.92, 0.78, 7.6] },
    { pos: [-9.2, 4.92, -0.35], scale: [2.4, 0.65, 0.65] },
    { pos: [-8.3, 2.45, -0.35], scale: [0.65, 4.9, 0.65] },
    { pos: [2.2, 0.45, -13.8], scale: [11.5, 0.58, 0.62] },
  ];

  // 压力管路、排汽烟囱与空调风扇（共享同一 matDarkTrim Cylinder InstancedMesh）
  const pipeTransforms = [
    { pos: [8.35, 3.45, -6.6], rot: [Math.PI / 2, 0, 0], scale: [0.14, 8.8, 0.14] },
    { pos: [8.35, 3.12, -6.6], rot: [Math.PI / 2, 0, 0], scale: [0.09, 8.8, 0.09] },
    { pos: [-7.96, 2.86, -2.65], rot: [Math.PI / 2, 0, 0], scale: [0.09, 4.5, 0.09] },
    { pos: [5.4, 1.35, -13.2], scale: [0.36, 2.7, 0.36] },
    { pos: [-5.8, 1.25, -13.0], scale: [0.34, 2.5, 0.34] },
  ];
  scene.add(
    createInstanced(
      new THREE.CylinderGeometry(1, 1, 1, 18),
      matDarkTrim,
      [...acFanTransforms, ...pipeTransforms],
      { castShadow: false }
    )
  );

  // 空调外机与配电箱（共享同一 matPaintedMetal Box InstancedMesh）
  const elecBoxTransforms = [
    { pos: [-7.5, 0.85, -1.2], scale: [0.85, 1.7, 1.1] },
    { pos: [-7.55, 0.72, -3.5], scale: [0.75, 1.44, 1.35] },
    { pos: [7.8, 0.82, -1.6], scale: [0.78, 1.64, 0.95] },
    { pos: [4.2, 0.56, -12.6], scale: [1.3, 1.12, 0.82] },
  ];
  scene.add(
    createInstanced(
      scaleUV(new THREE.BoxGeometry(1, 1, 1), 1, 1),
      matPaintedMetal,
      [...acBodyTransforms, ...elecBoxTransforms],
      { castShadow: !expandedArena }
    )
  );

  const bollardTransforms = [
    { pos: [-6.15, 0.44, -4.6], scale: [0.11, 0.88, 0.11] },
    { pos: [-6.15, 0.44, -2.4], scale: [0.11, 0.88, 0.11] },
    { pos: [-6.15, 0.44, -0.2], scale: [0.11, 0.88, 0.11] },
    { pos: [6.8, 0.44, -9.8], scale: [0.11, 0.88, 0.11] },
    { pos: [6.8, 0.44, -6.2], scale: [0.11, 0.88, 0.11] },
    { pos: [6.8, 0.44, -2.6], scale: [0.11, 0.88, 0.11] },
  ];
  scene.add(createInstanced(new THREE.CylinderGeometry(1, 1.15, 1, 12), matHazardYellow, bollardTransforms, { castShadow: false }));

  // 停机坪地灯与青色霓虹边框灯管共享同一 beaconMatCyan Cylinder InstancedMesh
  const padBeacons = [
    { pos: [-3.9, 0.05, -6.9], scale: [0.20, 0.08, 0.20] },
    { pos: [4.7, 0.05, -6.9], scale: [0.20, 0.08, 0.20] },
    { pos: [-3.9, 0.05, 1.7], scale: [0.20, 0.08, 0.20] },
    { pos: [4.7, 0.05, 1.7], scale: [0.20, 0.08, 0.20] },
    { pos: [0.4, 0.05, -7.2], scale: [0.24, 0.08, 0.15] },
    { pos: [0.4, 0.05, 2.0], scale: [0.24, 0.08, 0.15] },
  ];

  const stripLightsAmber = [
    { pos: [8.45, 3.42, -6.8], scale: [0.08, 0.09, 5.2] },
    { pos: [8.62, 3.04, 0.6], scale: [0.08, 0.09, 3.6] },
  ];
  scene.add(createInstanced(new THREE.BoxGeometry(1, 1, 1), beaconMatAmber, stripLightsAmber, { castShadow: false, receiveShadow: false }));

  // =========================================================================
  // 5. 3 块无遮挡中英文赛博霓虹灯牌（背部钢架 + 合并实例外框与 3D 发光灯管，大幅削减 Draw Calls）
  // =========================================================================
  const signDefs = [
    {
      texture: signs.neonEcho,
      width: 4.5,
      height: 1.68,
      pos: [-6.8, 4.38, -6.2],
      ry: 0.56,
      primaryTube: 'cyan',
      secondaryTube: 'magenta',
      emissiveStrength: 1.08,
      hasLegs: true,
    },
    {
      texture: signs.highVoltage,
      width: 2.65,
      height: 1.08,
      pos: [-7.65, 2.05, -3.5],
      ry: 1.34,
      primaryTube: 'amber',
      secondaryTube: 'amber',
      emissiveStrength: 1.06,
      hasLegs: false,
    },
    {
      texture: signs.helipad,
      width: 3.05,
      height: 1.18,
      pos: [-4.1, 2.55, -8.9],
      ry: 0.42,
      primaryTube: 'magenta',
      secondaryTube: 'cyan',
      emissiveStrength: 1.08,
      hasLegs: true,
    },
  ];

  const signBackingBoxes = [];
  const signDarkHardware = [...acFrameTransforms]; // 复用同一个 matDarkTrim InstancedMesh 节省 Draw Call!
  const signFlangeCollars = []; // 灯牌立柱落地金属法兰底座与配重块
  const tubesByColor = { cyan: [], magenta: [], amber: [] };

  const localToWorld = (center, ry, lx, ly, lz) => {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    return [
      center[0] + lx * c + lz * s,
      center[1] + ly,
      center[2] - lx * s + lz * c,
    ];
  };

  for (const def of signDefs) {
    // 1) 招牌正面发光面板（磨砂抗眩表面 roughness=0.82 杜绝点光源在文字正中产生白斑过曝，同时压低 emissive 保持笔画锐利！）
    const faceMat = new THREE.MeshStandardMaterial({
      map: def.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: def.texture,
      emissiveIntensity: def.emissiveStrength,
      roughness: 0.82,
      metalness: 0.04,
      envMapIntensity: 0.25,
    });
    const faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(def.width, def.height), faceMat);
    faceMesh.position.set(...localToWorld(def.pos, def.ry, 0, 0, 0.015));
    faceMesh.rotation.y = def.ry;
    scene.add(faceMesh);

    // 2) 暗钢灯箱外壳
    signBackingBoxes.push({
      pos: localToWorld(def.pos, def.ry, 0, 0, -0.13),
      rot: [0, def.ry, 0],
      scale: [def.width + 0.24, def.height + 0.24, 0.24],
    });

    // 3) 顶部防雨檐 + 严格位于灯箱背部的双落地钢架 + 底部金属法兰底座与配重块
    signDarkHardware.push({
      pos: localToWorld(def.pos, def.ry, 0, def.height / 2 + 0.14, 0.02),
      rot: [0, def.ry, 0],
      scale: [def.width + 0.34, 0.08, 0.40],
    });

    if (def.hasLegs) {
      const legH = def.pos[1] + def.height * 0.42;
      const legX = def.width * 0.36;
      const legZ = -0.34;
      for (const side of [-1, 1]) {
        const lx = side * legX;
        // 立柱本体
        signDarkHardware.push({
          pos: localToWorld(def.pos, def.ry, lx, -def.pos[1] + legH * 0.5, legZ),
          rot: [0, def.ry, 0],
          scale: [0.16, legH, 0.16],
        });
        // 落地重型钢配重块 (0.46 x 0.14 x 0.46)
        signDarkHardware.push({
          pos: localToWorld(def.pos, def.ry, lx, -def.pos[1] + 0.07, legZ),
          rot: [0, def.ry, 0],
          scale: [0.46, 0.14, 0.46],
        });
        // 上层金属法兰连接盘 + 四角螺栓感台阶 (0.34 x 0.08 x 0.34)
        signFlangeCollars.push({
          pos: localToWorld(def.pos, def.ry, lx, -def.pos[1] + 0.18, legZ),
          rot: [0, def.ry, 0],
          scale: [0.32, 0.09, 0.32],
        });
      }
      // 背部水平横梁连接两根立柱
      signDarkHardware.push({
        pos: localToWorld(def.pos, def.ry, 0, def.height * 0.32, legZ),
        rot: [0, def.ry, 0],
        scale: [def.width * 0.82, 0.12, 0.12],
      });
      signDarkHardware.push({
        pos: localToWorld(def.pos, def.ry, 0, -def.height * 0.32, legZ),
        rot: [0, def.ry, 0],
        scale: [def.width * 0.82, 0.12, 0.12],
      });
    }

    // 4) 四周边框 3D 发光玻璃灯管（辉光主要集中在外框灯管上）
    const rTube = 0.024;
    tubesByColor[def.primaryTube].push({
      pos: localToWorld(def.pos, def.ry, 0, def.height / 2 + 0.07, 0.055),
      rot: [0, def.ry, Math.PI / 2],
      scale: [rTube, def.width + 0.18, rTube],
    });
    tubesByColor[def.secondaryTube].push({
      pos: localToWorld(def.pos, def.ry, 0, -def.height / 2 - 0.07, 0.055),
      rot: [0, def.ry, Math.PI / 2],
      scale: [rTube, def.width + 0.18, rTube],
    });
    tubesByColor[def.primaryTube].push({
      pos: localToWorld(def.pos, def.ry, -def.width / 2 - 0.07, 0, 0.055),
      rot: [0, def.ry, 0],
      scale: [rTube, def.height + 0.16, rTube],
    });
    tubesByColor[def.primaryTube].push({
      pos: localToWorld(def.pos, def.ry, def.width / 2 + 0.07, 0, 0.055),
      rot: [0, def.ry, 0],
      scale: [rTube, def.height + 0.16, rTube],
    });
  }

  scene.add(
    createInstanced(
      scaleUV(new THREE.BoxGeometry(1, 1, 1), 1.4, 0.9),
      matBrushedSteel,
      [...ductTransforms, ...signBackingBoxes, ...signFlangeCollars],
      { castShadow: !expandedArena }
    )
  );
  scene.add(createInstanced(new THREE.BoxGeometry(1, 1, 1), matDarkTrim, signDarkHardware, { castShadow: !expandedArena }));

  // 合并全部 3 色霓虹玻璃灯管与停机坪地灯至单一 instanceColor InstancedMesh（3 DC -> 1 DC）
  const tubeGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  const allBeacons = [
    ...padBeacons.map((t) => ({ ...t, hex: 0x00e6ff, intensity: 2.15 })),
    ...tubesByColor.cyan.map((t) => ({ ...t, hex: 0x00e6ff, intensity: 2.15 })),
    ...tubesByColor.magenta.map((t) => ({ ...t, hex: 0xff227d, intensity: 2.20 })),
    ...tubesByColor.amber.map((t) => ({ ...t, hex: 0xff861a, intensity: 2.25 })),
  ];
  const mergedTubeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
  const mergedTubeInst = createInstanced(tubeGeo, mergedTubeMat, allBeacons, {
    castShadow: false,
    receiveShadow: false,
  });
  const tmpTubeCol = new THREE.Color();
  for (let i = 0; i < allBeacons.length; i += 1) {
    tmpTubeCol.setHex(allBeacons[i].hex).multiplyScalar(allBeacons[i].intensity);
    mergedTubeInst.setColorAt(i, tmpTubeCol);
  }
  if (mergedTubeInst.instanceColor) mergedTubeInst.instanceColor.needsUpdate = true;
  scene.add(mergedTubeInst);

  // =========================================================================
  // 6. 5 套 GPU 烘焙 PBR 材质测试台（100% 完整入画、零悬浮托架、合并几何体仅 5 Draw Calls）
  // =========================================================================
  const testBenchGroup = new THREE.Group();
  // 扩建模式下落在 Z = 18.0（机位 2 在 Z = 23.95，完全处于南侧女儿墙 Z=25.55 内侧且 100% 无遮挡！）
  const benchZOffset = expandedArena ? 11.8 : 0;
  testBenchGroup.position.set(0, 0, benchZOffset);
  if (expandedArena) {
    testBenchGroup.visible = false;
  }
  scene.add(testBenchGroup);

  function setTestBenchVisible(visible) {
    testBenchGroup.visible = Boolean(visible);
  }

  const benchBase = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(8.6, 0.14, 2.0), 4, 1), matBrushedSteel);
  benchBase.position.set(0, 0.07, 6.2);
  benchBase.receiveShadow = true;
  benchBase.castShadow = true;
  testBenchGroup.add(benchBase);

  const benchGlowTrim = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.03, 0.035), benchTrimMat);
  benchGlowTrim.position.set(0, 0.15, 7.18);
  testBenchGroup.add(benchGlowTrim);

  // 后沿低矮深钢挡光唇边并入底座 matDarkTrim InstancedMesh，节省 Draw Call
  const plinthTransforms = [{ pos: [0, 0.26, 5.26], scale: [8.6, 0.24, 0.12] }];
  const collarTransforms = [];
  const cradleTransforms = [];

  // 紧凑对称间距（总跨度 6.0m），确保机位 2 将 5 个试块与 5 块铭牌 100% 完整收纳于视野内
  const sampleSpecs = [
    { x: -3.0, mat: matAsphaltSample, name: '湿滑沥青混凝土', uvScale: 1.4, backlit: false },
    { x: -1.5, mat: matBrushedSteel, name: '深色拉丝工业钢', uvScale: 1.3, backlit: false },
    { x: 0.0, mat: matPaintedMetal, name: '做旧喷漆空调金属', uvScale: 1.25, backlit: false },
    { x: 1.5, mat: matCorrugated, name: '工业瓦楞板', uvScale: 1.35, backlit: false },
    { x: 3.0, mat: matFrostedGlass, name: '磨砂雨滴半透材质', uvScale: 1.25, backlit: true },
  ];

  const specimenMeshes = [];

  sampleSpecs.forEach((spec, idx) => {
    plinthTransforms.push({ pos: [spec.x, 0.40, 6.2], scale: [1.22, 0.52, 1.22] });
    collarTransforms.push({ pos: [spec.x, 0.70, 6.2], scale: [0.46, 0.09, 0.46] });
    // 稳固机械底座承托柱（将着色球直接锚定于底座上，彻底消除“漂浮感”）
    cradleTransforms.push({ pos: [spec.x, 0.83, 6.2], scale: [0.16, 0.22, 0.16] });

    // 合并高细节复合试块（球体 + 斜向工业切削环 + 背后立式平板）为单一 Geometry（仅 1 Draw Call！）
    const sphereGeo = scaleUV(new THREE.SphereGeometry(0.41, 44, 32), spec.uvScale, spec.uvScale);
    const ringGeo = scaleUV(new THREE.TorusGeometry(0.49, 0.064, 18, 44), 3.0, 1.0);
    ringGeo.rotateX(Math.PI * 0.34);
    ringGeo.rotateY(Math.PI * 0.18);
    const slabGeo = scaleUV(new THREE.BoxGeometry(0.68, 0.56, 0.08), 1.0, 1.0);
    slabGeo.translate(0, 0.02, -0.52);

    const compoundGeo = mergeParts([sphereGeo, ringGeo, slabGeo]);
    const specimenMesh = new THREE.Mesh(compoundGeo, spec.mat);
    specimenMesh.position.set(spec.x, 1.24, 6.2);
    specimenMesh.castShadow = !spec.backlit;
    specimenMesh.receiveShadow = true;
    testBenchGroup.add(specimenMesh);
    specimenMeshes.push(specimenMesh);

    // 第 5 号磨砂雨滴半透材质：精细暗钢框内嵌双色细长灯条，清晰呈现磨砂透光与水珠高光折射
    if (spec.backlit) {
      const innerHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.54, 14), matDarkTrim);
      innerHousing.position.set(spec.x, 1.24, 6.2);
      testBenchGroup.add(innerHousing);

      const barCyan = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.075, 0.04), beaconMatCyan);
      barCyan.position.set(spec.x, 1.36, 5.56);
      testBenchGroup.add(barCyan);

      const barAmber = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.075, 0.04), beaconMatAmber);
      barAmber.position.set(spec.x, 1.12, 5.56);
      testBenchGroup.add(barAmber);

      const coreGlowRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 10, 24), beaconMatMagenta);
      coreGlowRing.position.set(spec.x, 1.24, 6.2);
      coreGlowRing.rotation.x = Math.PI / 2;
      testBenchGroup.add(coreGlowRing);
    }

    // 底座正面倾斜铭牌（宽度适配紧凑间距，无裁切）
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: plaques[idx],
      emissive: 0xffffff,
      emissiveMap: plaques[idx],
      emissiveIntensity: 0.48,
      roughness: 0.34,
      metalness: 0.32,
    });
    const plaqueMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.10, 0.31), plaqueMat);
    plaqueMesh.position.set(spec.x, 0.42, 6.83);
    plaqueMesh.rotation.x = -0.18;
    testBenchGroup.add(plaqueMesh);
  });

  testBenchGroup.add(createInstanced(scaleUV(new THREE.BoxGeometry(1, 1, 1), 1, 1), matDarkTrim, plinthTransforms));
  testBenchGroup.add(createInstanced(new THREE.CylinderGeometry(1, 1.12, 1, 24), matBrushedSteel, collarTransforms, { castShadow: false }));
  testBenchGroup.add(createInstanced(new THREE.CylinderGeometry(0.85, 1.15, 1, 16), matBrushedSteel, cradleTransforms, { castShadow: false }));

  // =========================================================================
  // 7. 远处核心视觉地标：压迫感升级版全息巨塔（完整入画 + 内部能量核 + 错落光环 + 冲天塔尖光束）
  // =========================================================================
  const megatowerGroup = new THREE.Group();
  // Z = -94，基座 Y = -18，顶信标世界高度 +51.5m（在机位 0 上部完整露出塔尖与冲天光束！）
  megatowerGroup.position.set(0.5, -18, -94);
  scene.add(megatowerGroup);

  const towerCoreMat = new THREE.MeshStandardMaterial({
    color: 0x08101c,
    roughnessMap: pbr.brushedSteel.roughnessMap,
    emissive: new THREE.Color(0x0b3248),
    emissiveMap: skyscraperWindows,
    emissiveIntensity: 0.42,
    metalness: 0.80,
    roughness: 0.40,
    envMapIntensity: 1.0,
  });

  // 合并巨塔多级粗野派阶梯主体 + 左右双翼悬挑副塔（向下延伸至深渊，高空俯瞰绝不悬空！）
  const tBase = new THREE.BoxGeometry(16.0, 116, 15.0);
  tBase.translate(0, -32, 0);
  const tWingL = new THREE.BoxGeometry(4.2, 116, 8.6);
  tWingL.translate(-9.8, -22, -0.5);
  const tWingR = new THREE.BoxGeometry(4.2, 116, 8.6);
  tWingR.translate(9.8, -22, -0.5);
  // 中段双侧外骨架（左右夹持中央高亮能量核心柱，营造强剪影压迫感）
  const tMidL = new THREE.BoxGeometry(3.4, 24, 9.6);
  tMidL.translate(-3.9, 36, 0);
  const tMidR = new THREE.BoxGeometry(3.4, 24, 9.6);
  tMidR.translate(3.9, 36, 0);
  const tMidBack = new THREE.BoxGeometry(5.2, 24, 3.8);
  tMidBack.translate(0, 36, -3.2);
  // 阶梯收分冠部与双天线尖塔
  const tUpper = new THREE.BoxGeometry(7.2, 10, 7.2);
  tUpper.translate(0, 52, 0);
  const tCrown = new THREE.BoxGeometry(4.2, 5.5, 4.2);
  tCrown.translate(0, 59.5, 0);
  const tSpire = new THREE.CylinderGeometry(0.14, 0.62, 10.5, 10);
  tSpire.translate(0, 67.0, 0);
  const tSideAntL = new THREE.CylinderGeometry(0.08, 0.22, 7.0, 8);
  tSideAntL.translate(-2.4, 62.5, 0);
  const tSideAntR = new THREE.CylinderGeometry(0.08, 0.22, 7.0, 8);
  tSideAntR.translate(2.4, 62.5, 0);
  megatowerGroup.add(
    new THREE.Mesh(
      mergeParts([tBase, tWingL, tWingR, tMidL, tMidR, tMidBack, tUpper, tCrown, tSpire, tSideAntL, tSideAntR]),
      towerCoreMat
    )
  );

  // 内部高亮能量核心柱 + 两侧垂直数据流光条（合并为 1 Draw Call，透过中段骨架缝隙散发冷青核光）
  const innerCore = new THREE.CylinderGeometry(1.75, 2.1, 46, 16);
  innerCore.translate(0, 34, 0.4);
  const stripL1 = new THREE.BoxGeometry(0.45, 50, 0.45);
  stripL1.translate(-5.7, 34, 4.8);
  const stripR1 = new THREE.BoxGeometry(0.45, 50, 0.45);
  stripR1.translate(5.7, 34, 4.8);
  const stripWingL = new THREE.BoxGeometry(0.4, 30, 0.4);
  stripWingL.translate(-9.8, 20, 4.0);
  const stripWingR = new THREE.BoxGeometry(0.4, 30, 0.4);
  stripWingR.translate(9.8, 20, 4.0);
  const towerCoreGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x00e6ff).multiplyScalar(1.95),
    fog: true,
  });
  megatowerGroup.add(
    new THREE.Mesh(
      mergeParts([innerCore, stripL1, stripR1, stripWingL, stripWingR]),
      towerCoreGlowMat
    )
  );

  // 顶部信标球 + 直指午夜天空的信标光束柱
  const spireBeaconMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff2480).multiplyScalar(2.8),
    fog: false,
  });
  const spireBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), spireBeaconMat);
  spireBeacon.position.y = 72.5;
  megatowerGroup.add(spireBeacon);

  // 合并静止全息外罩 + 冲天信标光束为 1 Draw Call；合并同色旋转光环为 2 Draw Calls
  const gSkyBeam = new THREE.CylinderGeometry(0.35, 1.35, 42, 16, 1, true);
  gSkyBeam.translate(0, 92.5, 0);
  const gHoloSheath = new THREE.CylinderGeometry(6.8, 8.8, 34, 32, 1, true);
  gHoloSheath.translate(0, 39, 0);
  const holoSheathMat = createHologramVeilMaterial(0x00e4ff, 0xff2480, 0.42);
  megatowerGroup.add(new THREE.Mesh(mergeParts([gSkyBeam, gHoloSheath]), holoSheathMat));

  // 阶段 4 胜利信号恢复巨型脉冲光束（初始隐藏，全部干扰塔摧毁时直冲天际！）
  const restoreBeamMat = createHologramVeilMaterial(0x00f6ff, 0x86ffff, 0.0);
  const restoreBeamGeo = new THREE.CylinderGeometry(2.6, 5.2, 140, 28, 1, true);
  restoreBeamGeo.translate(0, 72, 0);
  const restoreBeamMesh = new THREE.Mesh(restoreBeamGeo, restoreBeamMat);
  restoreBeamMesh.visible = false;
  megatowerGroup.add(restoreBeamMesh);

  const holoRingMatCyan = createHologramVeilMaterial(0x00ecff, 0x62f5ff, 0.64);
  const holoRingMatMag = createHologramVeilMaterial(0xff2480, 0xff7bb8, 0.62);

  const gRing1 = new THREE.CylinderGeometry(16.2, 16.2, 1.4, 48, 1, true);
  gRing1.translate(0, 31, 0);
  const gRing3 = new THREE.CylinderGeometry(10.2, 10.2, 1.3, 48, 1, true);
  gRing3.rotateZ(-0.06);
  gRing3.translate(0, 53, 0);
  const holoRingsCyan = new THREE.Mesh(mergeParts([gRing1, gRing3]), holoRingMatCyan);
  megatowerGroup.add(holoRingsCyan);

  const gRing2 = new THREE.CylinderGeometry(12.8, 12.8, 1.8, 48, 1, true);
  gRing2.rotateZ(0.09);
  gRing2.translate(0, 43, 0);
  const gRing4 = new THREE.CylinderGeometry(6.6, 6.6, 1.1, 36, 1, true);
  gRing4.translate(0, 62, 0);
  const holoRingsMag = new THREE.Mesh(mergeParts([gRing2, gRing4]), holoRingMatMag);
  megatowerGroup.add(holoRingsMag);

  // 天际线高楼剪影 + 红色航空障碍灯（全 InstancedMesh）
  const buildingTransforms = [];
  const redBeaconTransforms = [];

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 48; i++) {
    const angle = -Math.PI * 0.96 + (i / 47) * Math.PI * 1.92;
    const dist = (expandedArena ? 62 : 52) + rand() * 82;
    const bx = Math.sin(angle) * dist;
    const bz = -Math.cos(angle) * dist - 6;
    // 保留 56m 天台外围安全净空与全息巨塔中央视觉走廊畅通无阻
    if (expandedArena && Math.abs(bx) < 38 && bz > -42 && bz < 38) continue;
    if (Math.abs(bx - 0.4) < 18 && bz < -35 && bz > -115) continue;

    const bw = 6.5 + rand() * 12;
    const bd = 6.5 + rand() * 12;
    const bh = 28 + rand() * 68;
    const topY = -28 + bh;
    const bottomY = -132;
    const fullBh = topY - bottomY;
    const baseY = bottomY + fullBh * 0.5;
    buildingTransforms.push({ pos: [bx, baseY, bz], scale: [bw, fullBh, bd] });

    if (bh > 58) {
      redBeaconTransforms.push({
        pos: [bx, topY + 1.0, bz],
        scale: [0.42, 0.42, 0.42],
      });
    }
  }

  scene.add(createInstanced(scaleUV(new THREE.BoxGeometry(1, 1, 1), 1, 3.8), matSkyscraper, buildingTransforms, { castShadow: false, receiveShadow: false }));
  scene.add(
    createInstanced(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2845).multiplyScalar(2.4) }),
      redBeaconTransforms,
      { castShadow: false, receiveShadow: false }
    )
  );

  // =========================================================================
  // 8. 大气蒸汽薄雾层 & GPU 驱动飘落雨丝粒子（InstancedMesh）
  // =========================================================================
  // 合并 4 片大气排风蒸汽层为单一 Mesh（顶点色携带各自色彩与透明度，节省 3 Draw Calls）
  const steamConfigs = [
    { pos: [5.4, 3.6, -13.1], size: [3.2, 4.2], rotY: 0.15, color: 0x5caed0, opacity: 0.16 },
    { pos: [-5.8, 3.5, -12.9], size: [3.0, 4.0], rotY: -0.22, color: 0x9e5aa8, opacity: 0.15 },
    { pos: [8.4, 2.2, -5.8], size: [3.6, 3.4], rotY: -1.1, color: 0xd0925c, opacity: 0.13 },
    { pos: [0.5, 4.8, -17.5], size: [12.0, 6.0], rotY: 0.0, color: 0x2f6c8f, opacity: 0.15 },
  ];
  const steamGeos = [];
  const tmpCol = new THREE.Color();
  for (const s of steamConfigs) {
    const pg = new THREE.PlaneGeometry(s.size[0], s.size[1]).toNonIndexed();
    pg.rotateY(s.rotY);
    pg.translate(s.pos[0], s.pos[1], s.pos[2]);
    tmpCol.setHex(s.color);
    const vCount = pg.attributes.position.count;
    const tintArr = new Float32Array(vCount * 4);
    for (let vi = 0; vi < vCount; vi++) {
      tintArr[vi * 4 + 0] = tmpCol.r;
      tintArr[vi * 4 + 1] = tmpCol.g;
      tintArr[vi * 4 + 2] = tmpCol.b;
      tintArr[vi * 4 + 3] = s.opacity;
    }
    pg.setAttribute('aPlumeTint', new THREE.BufferAttribute(tintArr, 4));
    steamGeos.push(pg);
  }
  scene.add(new THREE.Mesh(mergeParts(steamGeos), createSteamPlumeMaterial(0xffffff, 0.16, true)));

  const MAX_RAIN = QUALITY_PRESETS.high.rainCount;
  const rainBaseGeo = new THREE.PlaneGeometry(0.015, 0.70);
  const rainParamsArray = new Float32Array(MAX_RAIN * 4);
  const rainMat = createRainStreakMaterial();
  const rainMesh = new THREE.InstancedMesh(rainBaseGeo, rainMat, MAX_RAIN);
  rainMesh.frustumCulled = false;

  const dummyRain = new THREE.Object3D();
  for (let i = 0; i < MAX_RAIN; i++) {
    const rx = (rand() - 0.5) * 32;
    const rz = (rand() - 0.5) * 32 - 1.5;
    dummyRain.position.set(rx, 0, rz);
    dummyRain.updateMatrix();
    rainMesh.setMatrixAt(i, dummyRain.matrix);

    rainParamsArray[i * 4 + 0] = 15.0 + rand() * 8.5;
    rainParamsArray[i * 4 + 1] = rand();
    rainParamsArray[i * 4 + 2] = 14.5 + rand() * 4;
    rainParamsArray[i * 4 + 3] = 0.45 + rand() * 0.55;
  }
  rainMesh.instanceMatrix.needsUpdate = true;
  rainBaseGeo.setAttribute('aRainParams', new THREE.InstancedBufferAttribute(rainParamsArray, 4));
  rainMesh.count = qCfg.rainCount;
  scene.add(rainMesh);

  // =========================================================================
  // 9. 5 个精调无遮挡高清验收机位
  // =========================================================================
  const cameraPresets = [
    {
      index: 0,
      id: 'hero-rooftop',
      name: '天台全貌 + 远处全息巨塔英雄构图',
      position: [4.2, 2.35, 4.5],
      target: [-0.8, 6.2, -18.0],
      fov: 52,
    },
    {
      index: 1,
      id: 'puddle-reflection',
      name: '低机位湿滑积水地面霓虹倒影特写',
      position: [2.15, 0.44, 2.65],
      target: [-3.1, 1.25, -8.5],
      fov: 48,
    },
    {
      index: 2,
      id: 'pbr-testbench',
      name: '5 套 GPU 烘焙 PBR 材质测试台近景特写',
      position: [0.0, 1.48, 12.15 + benchZOffset],
      target: [0.0, 1.02, 6.2 + benchZOffset],
      fov: 46,
    },
    {
      index: 3,
      id: 'neon-signs-bloom',
      name: '3 块中英文霓虹灯牌与 Bloom 辉光细节特写',
      position: [-0.2, 2.85, -0.35],
      target: [-6.1, 3.02, -6.1],
      fov: 52,
    },
    {
      index: 4,
      id: 'aerial-industrial',
      name: '高角俯瞰天台工业密度与灯光层次',
      position: [11.6, 10.4, 10.6],
      target: [-1.2, 1.2, -3.4],
      fov: 48,
    },
  ];

  // =========================================================================
  // 10. 动态更新与画质联动
  // =========================================================================
  function applyQuality(tier) {
    const q = QUALITY_PRESETS[tier] || QUALITY_PRESETS.high;
    rainMesh.count = q.rainCount;
    if (dirLight.shadow.mapSize.width !== q.shadowMapSize) {
      dirLight.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      dirLight.shadow.map?.dispose();
      dirLight.shadow.map = null;
    }
    scene.environmentIntensity = q.envIntensity;
  }

  scene.environmentIntensity = qCfg.envIntensity;

  let towerRestoredTarget = 0;
  let towerRestoredCurrent = 0;
  const colMag = new THREE.Color(0xff2480);
  const colCyanBright = new THREE.Color(0x00f6ff);
  const colWhiteCyan = new THREE.Color(0x98ffff);

  function setTowerRestored(level, immediate = false) {
    towerRestoredTarget = Math.max(0, Math.min(1, level));
    if (immediate) {
      towerRestoredCurrent = towerRestoredTarget;
      applyTowerRestoreVisual(0);
    }
  }

  function applyTowerRestoreVisual(elapsed) {
    const r = towerRestoredCurrent;
    const pulse = 0.85 + 0.15 * Math.sin(elapsed * 5.2);
    towerCoreGlowMat.color.setHex(0x00e6ff).multiplyScalar(1.95 + r * 1.45 * pulse);
    spireBeaconMat.color.copy(colMag).lerp(colWhiteCyan, r).multiplyScalar(2.8 + r * 0.9);
    holoSheathMat.uniforms.uAccent.value.copy(colMag).lerp(colCyanBright, r);
    holoSheathMat.uniforms.uOpacity.value = 0.42 + r * 0.28;
    holoRingMatMag.uniforms.uColor.value.copy(colMag).lerp(colCyanBright, r);
    holoRingMatMag.uniforms.uAccent.value.setHex(0xff7bb8).lerp(colWhiteCyan, r);

    restoreBeamMesh.visible = r > 0.02;
    if (restoreBeamMesh.visible) {
      restoreBeamMat.uniforms.uOpacity.value = r * (0.52 + 0.14 * Math.sin(elapsed * 4.0));
      const scaleXZ = 0.65 + r * 0.55 + Math.sin(elapsed * 6.5) * 0.06;
      restoreBeamMesh.scale.set(scaleXZ, 1.0, scaleXZ);
    }
  }

  function update(dt, elapsed) {
    wetShaderUniforms.uTime.value = elapsed;

    if (Math.abs(towerRestoredTarget - towerRestoredCurrent) > 0.001) {
      towerRestoredCurrent += (towerRestoredTarget - towerRestoredCurrent) * Math.min(1, dt * 2.2);
    }
    applyTowerRestoreVisual(elapsed);

    const spinBoost = 1.0 + towerRestoredCurrent * 2.1;
    holoRingsCyan.rotation.y += dt * 0.14 * spinBoost;
    holoRingsMag.rotation.y -= dt * 0.22 * spinBoost;

    // 柔和呼吸微幅自转，便于肉眼检视法线凹凸与高光流动
    for (let i = 0; i < specimenMeshes.length; i++) {
      specimenMeshes[i].rotation.y = Math.sin(elapsed * 0.35 + i * 0.8) * 0.18;
    }

    for (const item of neonLights) {
      const wave = Math.sin(elapsed * item.speed + item.phase) * Math.sin(elapsed * item.speed * 0.37);
      item.light.intensity = item.base * (1.0 + wave * item.amp);
    }
  }

  return {
    scene,
    cameraPresets,
    applyQuality,
    update,
    setTowerRestored,
    setTestBenchVisible,
    addPointLight,
    dirLight,
    testBenchGroup,
    megatowerGroup,
    materials: {
      matAsphaltFloor,
      matAsphaltSample,
      matBrushedSteel,
      matPaintedMetal,
      matCorrugated,
      matFrostedGlass,
      matDarkTrim,
      matHazardYellow,
      beaconMatCyan,
      beaconMatAmber,
      beaconMatMagenta,
    },
  };
}
