import * as THREE from 'three';
import { createHologramVeilMaterial } from '../shaders.js';
import {
  PartCollector,
  createBeveledBox,
  createCableTube,
  createExtrudedProfile,
  createJammerCoreMaterial,
  createLathePart,
  createStencilDecalTexture,
  mergeNormalizedGeometries,
} from './asset-kit.js';

/**
 * 构建可摧毁任务目标：信号干扰塔 ECHO-BREAKER MK-V（高约 3.85m，贴地 y=0）
 * 结构：重型底座配电模块 + 三面可展开镂空工业护甲鳍片 + 中心琥珀/洋红脉冲呼吸能量核心柱 + 顶部多段式信号发射天线阵列
 */
export function createSignalJammer(materials, options = {}) {
  const { castShadow = true, receiveShadow = true, code = 'JAMMER-01' } = options;

  const root = new THREE.Group();
  root.name = 'SignalJammer_EchoBreaker';

  const baseGroup = new THREE.Group();
  baseGroup.name = 'jammerBaseGroup';
  root.add(baseGroup);

  const coreGroup = new THREE.Group();
  coreGroup.name = 'jammerCoreGroup';
  root.add(coreGroup);

  const antennaGroup = new THREE.Group();
  antennaGroup.name = 'jammerAntennaGroup';
  antennaGroup.position.set(0, 2.74, 0);
  root.add(antennaGroup);

  // =========================================================================
  // 1. 重型底座配电模块（八角阶梯基座 + 6 组锚地锁爪 + 3 座高压变压器箱 + 铠装电缆）
  // =========================================================================
  const baseCol = new PartCollector();

  const plinthProfile = [
    [0.95, 0.0],
    [0.95, 0.14],
    [0.86, 0.24],
    [0.72, 0.26],
    [0.72, 0.44],
    [0.64, 0.52],
    [0.64, 0.72],
    [0.54, 0.80],
  ];
  baseCol.add('gunmetal', createLathePart(plinthProfile, 8, 1.4));

  // 基座中层黑黄警示条纹围裙
  baseCol.addCyl('hazardStripe', 0.745, 0.755, 0.16, 8, { pos: [0, 0.34, 0], uvScale: 2.2 });
  // 顶沿钛银配电连接法兰环
  baseCol.addCyl('titanium', 0.57, 0.59, 0.055, 16, { pos: [0, 0.77, 0], uvScale: 2.4 });

  // 6 组重型地面锁紧抓爪（贴合地面 y=0.0）
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI * 2) / 6 + Math.PI / 6;
    const cx = Math.sin(a);
    const cz = Math.cos(a);
    baseCol.addBox('armorSlate', 0.24, 0.18, 0.34, {
      pos: [cx * 0.90, 0.09, cz * 0.90],
      rot: [0, a, 0],
      bevel: 0.018,
      uvScale: 1.8,
    });
    baseCol.addBox('polymerDark', 0.28, 0.045, 0.38, {
      pos: [cx * 0.92, 0.0225, cz * 0.92],
      rot: [0, a, 0],
      bevel: 0.008,
    });
    baseCol.addCyl('titanium', 0.032, 0.032, 0.05, 6, {
      pos: [cx * 0.98, 0.195, cz * 0.98],
    });
  }

  // 3 座配电整流机柜（夹设于 3 片主护甲鳍片间隙 60°/180°/300°）
  const cabinetAngles = [Math.PI / 3, Math.PI, (Math.PI * 5) / 3];
  const plaquePositions = [];

  for (let i = 0; i < 3; i++) {
    const a = cabinetAngles[i];
    const cx = Math.sin(a);
    const cz = Math.cos(a);
    const tx = Math.cos(a);
    const tz = -Math.sin(a);

    baseCol.addBox('armorLight', 0.44, 0.50, 0.30, {
      pos: [cx * 0.72, 0.47, cz * 0.72],
      rot: [0, a, 0],
      bevel: 0.018,
      uvScale: 1.8,
    });
    baseCol.addBox('ribbedSteel', 0.36, 0.34, 0.07, {
      pos: [cx * 0.87, 0.46, cz * 0.87],
      rot: [0, a, 0],
      bevel: 0.008,
      uvScale: 2.6,
    });
    // 配电状态双色指示灯条
    baseCol.addBox('emissiveAmber', 0.14, 0.022, 0.018, {
      pos: [cx * 0.89 + tx * 0.08, 0.66, cz * 0.89 + tz * 0.08],
      rot: [0, a, 0],
    });
    baseCol.addBox('emissiveMagenta', 0.065, 0.022, 0.018, {
      pos: [cx * 0.89 - tx * 0.10, 0.66, cz * 0.89 - tz * 0.10],
      rot: [0, a, 0],
    });

    // 从配电柜侧面引出的粗壮铠装高压电缆（贴地延伸）
    baseCol.add(
      'polymerDark',
      createCableTube(
        [
          [cx * 0.74 + tx * 0.22, 0.52, cz * 0.74 + tz * 0.22],
          [cx * 0.88 + tx * 0.28, 0.28, cz * 0.88 + tz * 0.28],
          [cx * 0.96 + tx * 0.18, 0.06, cz * 0.96 + tz * 0.18],
          [cx * 0.84, 0.04, cz * 0.84],
        ],
        0.026,
        14,
        8
      )
    );
    // 铜制高压绝缘端子
    baseCol.addCyl('copperCoil', 0.042, 0.046, 0.12, 12, {
      pos: [cx * 0.68 - tx * 0.18, 0.76, cz * 0.68 - tz * 0.18],
    });

    plaquePositions.push({ pos: [cx * 0.912, 0.48, cz * 0.912], rotY: a });
  }

  // 3 组护甲鳍片底部铰链座与斜撑液压缸直接合批进 baseCol（减少 Draw Calls）
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const hMat = new THREE.Matrix4().makeRotationY(angle);
    const hTemp = new PartCollector();
    hTemp.addBox('gunmetal', 0.24, 0.16, 0.18, { pos: [0, 0.74, 0.52], bevel: 0.014 });
    hTemp.addCyl('titanium', 0.036, 0.036, 0.30, 12, {
      pos: [0, 0.78, 0.56],
      rot: [0, 0, Math.PI * 0.5],
    });
    hTemp.addCyl('titanium', 0.024, 0.026, 0.42, 12, {
      pos: [0, 0.96, 0.48],
      rot: [0.58, 0, 0],
    });
    for (const [mKey, geos] of hTemp.buckets.entries()) {
      for (const g of geos) {
        g.applyMatrix4(hMat);
        baseCol.add(mKey, g);
      }
    }
    hTemp.buckets.clear();
  }

  // =========================================================================
  // 2. 中心暴露的发光脉冲能量核心柱（静态电磁约束环 + 顶部静止天线阵列全部合批入 baseCol，立省 3 Draw Calls！）
  // =========================================================================
  const coreShaderMat = createJammerCoreMaterial();
  const coreColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.205, 1.98, 28, 1, false), coreShaderMat);
  coreColumn.position.set(0, 1.76, 0);
  coreGroup.add(coreColumn);

  // 外部半透约束玻璃防护管（保留湿润反光，透出核心脉动）
  const glassTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.265, 0.265, 1.92, 24, 1, true),
    materials.containmentGlass
  );
  glassTube.position.set(0, 1.76, 0);
  coreGroup.add(glassTube);

  // 核心柱骨架：5 层紫铜电磁约束环 + 3 根竖向高压导电母线（直接合批至 baseCol）
  const coilHeights = [0.98, 1.37, 1.76, 2.15, 2.54];
  for (let c = 0; c < coilHeights.length; c++) {
    const cy = coilHeights[c];
    const coilTorus = new THREE.TorusGeometry(0.285, 0.028, 12, 28);
    coilTorus.rotateX(Math.PI * 0.5);
    baseCol.add('copperCoil', coilTorus, { pos: [0, cy, 0], uvScale: 3.5 });

    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3 + Math.PI / 3;
      baseCol.addBox('gunmetal', 0.075, 0.085, 0.09, {
        pos: [Math.sin(a) * 0.295, cy, Math.cos(a) * 0.295],
        rot: [0, a, 0],
        bevel: 0.008,
      });
      baseCol.addBox(c % 2 === 0 ? 'emissiveAmber' : 'emissiveMagenta', 0.032, 0.032, 0.026, {
        pos: [Math.sin(a) * 0.342, cy, Math.cos(a) * 0.342],
        rot: [0, a, 0],
      });
    }
  }
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3 + Math.PI / 3;
    baseCol.addCyl('titanium', 0.020, 0.020, 1.94, 10, {
      pos: [Math.sin(a) * 0.305, 1.76, Math.cos(a) * 0.305],
    });
  }

  // 顶部静态多段式信号发射天线阵列（y 偏移 +2.74 直接合批至 baseCol，整座干扰塔静态骨架仅 1 Draw Call！）
  const antY = 2.74;
  const crownProfile = [
    [0.44, 0.0],
    [0.50, 0.06],
    [0.50, 0.18],
    [0.36, 0.26],
    [0.24, 0.28],
    [0.24, 0.38],
    [0.14, 0.44],
  ];
  baseCol.add('gunmetal', createLathePart(crownProfile, 8, 2.0), { pos: [0, antY, 0] });
  baseCol.addCyl('armorLight', 0.42, 0.46, 0.09, 8, { pos: [0, antY + 0.11, 0], uvScale: 2.0 });

  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3 + Math.PI / 3;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const podGeo = createBeveledBox(0.16, 0.14, 0.24, 0.012, 2, 2.4);
    podGeo.rotateX(-0.22);
    baseCol.add('armorSlate', podGeo, {
      pos: [dx * 0.46, antY + 0.14, dz * 0.46],
      rot: [0, a, 0],
    });
    const emitGeo = createBeveledBox(0.10, 0.055, 0.022, 0.003, 1, 2.4);
    emitGeo.rotateX(-0.22);
    baseCol.add('emissiveMagenta', emitGeo, {
      pos: [dx * 0.58, antY + 0.16, dz * 0.58],
      rot: [0, a, 0],
    });
  }

  baseCol.addCyl('gunmetal', 0.075, 0.105, 0.32, 14, { pos: [0, antY + 0.54, 0] });
  baseCol.addCyl('titanium', 0.048, 0.064, 0.34, 14, { pos: [0, antY + 0.80, 0] });
  baseCol.addCyl('titanium', 0.018, 0.032, 0.32, 12, { pos: [0, antY + 1.00, 0] });

  const crossTiers = [
    { y: 0.56, span: 0.72, rot: 0, glow: 'emissiveAmber' },
    { y: 0.76, span: 0.56, rot: Math.PI / 3, glow: 'emissiveMagenta' },
    { y: 0.94, span: 0.38, rot: (Math.PI * 2) / 3, glow: 'emissiveAmber' },
  ];
  for (const tier of crossTiers) {
    baseCol.addCyl('copperCoil', 0.088, 0.088, 0.045, 16, { pos: [0, antY + tier.y, 0] });
    for (let arm = 0; arm < 3; arm++) {
      const a = tier.rot + (arm * Math.PI * 2) / 3;
      const sx = Math.sin(a);
      const sz = Math.cos(a);
      baseCol.addCyl('titanium', 0.010, 0.014, tier.span * 0.5, 8, {
        pos: [sx * tier.span * 0.26, antY + tier.y, sz * tier.span * 0.26],
        rot: [Math.PI * 0.5, 0, -a],
      });
      baseCol.add(tier.glow, new THREE.SphereGeometry(0.022, 10, 8), {
        pos: [sx * tier.span * 0.51, antY + tier.y, sz * tier.span * 0.51],
      });
    }
  }
  baseCol.add('emissiveMagenta', new THREE.SphereGeometry(0.052, 14, 12), { pos: [0, antY + 1.14, 0] });

  baseCol.buildInto(baseGroup, materials, { castShadow, receiveShadow, namePrefix: 'jammer_structure' });

  // 配电模块正面高压警示工业铭牌（合并 3 块铭牌为 1 Draw Call）
  const jammerPlaqueTex = createStencilDecalTexture({
    width: 384,
    height: 160,
    bg: '#140c10',
    border: '#ff8c24',
    accent: '#ff2488',
    kicker: 'OBJECTIVE // ECHO-BREAKER',
    title: code,
    sub: 'HIGH RF OUTPUT · 12kV CORE',
    showHazardBar: true,
  });
  const jammerPlaqueMat = new THREE.MeshStandardMaterial({
    map: jammerPlaqueTex,
    roughnessMap: materials.armorLight.roughnessMap,
    normalMap: materials.armorLight.normalMap,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: jammerPlaqueTex,
    emissiveIntensity: 0.34,
    roughness: 0.48,
    metalness: 0.28,
  });
  const plaqueGeos = plaquePositions.map((p) => {
    const g = new THREE.PlaneGeometry(0.32, 0.135);
    g.rotateY(p.rotY);
    g.translate(p.pos[0], p.pos[1], p.pos[2]);
    return g;
  });
  baseGroup.add(new THREE.Mesh(mergeNormalizedGeometries(plaqueGeos), jammerPlaqueMat));

  // =========================================================================
  // 3. 三面可展开 / 镂空工业护甲鳍片（InstancedMesh 合并 3 面同构鳍片，省下 14 Draw Calls！）
  // =========================================================================
  const finOuterProfile = [
    [-0.27, 0.0],
    [0.27, 0.0],
    [0.31, 0.36],
    [0.26, 1.56],
    [0.16, 1.98],
    [-0.16, 1.98],
    [-0.26, 1.56],
    [-0.31, 0.36],
  ];
  // 3 个垂直阶梯镂空观察窗（让核心琥珀/洋红能量光直接透射出来！）
  const finHoles = [
    [
      [-0.15, 0.36],
      [0.15, 0.36],
      [0.14, 0.72],
      [-0.14, 0.72],
    ],
    [
      [-0.14, 0.88],
      [0.14, 0.88],
      [0.13, 1.24],
      [-0.13, 1.24],
    ],
    [
      [-0.12, 1.38],
      [0.12, 1.38],
      [0.09, 1.70],
      [-0.09, 1.70],
    ],
  ];

  // 构建单片护甲鳍片模板几何体，按材质实例化为 count=3 的 InstancedMesh
  const finCol = new PartCollector();
  finCol.add(
    'armorSlate',
    createExtrudedProfile(finOuterProfile, 0.11, {
      bevel: 0.016,
      holes: finHoles,
      uvScale: 1.5,
    }),
    { pos: [0, 0, 0] }
  );

  for (const side of [-1, 1]) {
    finCol.addBox('armorLight', 0.068, 1.62, 0.145, {
      pos: [side * 0.23, 0.96, 0.025],
      rot: [0, 0, side * 0.035],
      bevel: 0.012,
      uvScale: 1.8,
    });
    for (const by of [0.22, 0.80, 1.32, 1.78]) {
      finCol.addCyl('titanium', 0.018, 0.018, 0.032, 6, {
        pos: [side * 0.23, by, 0.10],
        rot: [Math.PI * 0.5, 0, 0],
      });
    }
  }

  finCol.addBox('hazardStripe', 0.46, 0.18, 0.045, { pos: [0, 0.16, 0.068], bevel: 0.006, uvScale: 2.6 });
  finCol.addBox('gunmetal', 0.34, 0.12, 0.16, { pos: [0, 1.94, 0.01], rot: [-0.22, 0, 0], bevel: 0.012 });
  finCol.addBox('accentOrange', 0.22, 0.042, 0.045, { pos: [0, 1.82, 0.078], bevel: 0.005 });
  finCol.addBox('emissiveAmber', 0.024, 0.44, 0.018, { pos: [-0.272, 1.05, 0.055], bevel: 0.002 });
  finCol.addBox('emissiveAmber', 0.024, 0.44, 0.018, { pos: [0.272, 1.05, 0.055], bevel: 0.002 });

  const finInstancedMeshes = [];
  for (const { key, geometry } of finCol.exportMergedBuckets()) {
    const mat = materials[key];
    if (!mat) {
      geometry.dispose();
      continue;
    }
    const inst = new THREE.InstancedMesh(geometry, mat, 3);
    inst.name = `jammer_fins_${key}`;
    inst.castShadow = castShadow && key === 'heroPbr';
    inst.receiveShadow = receiveShadow && key !== 'heroEmissive';
    root.add(inst);
    finInstancedMeshes.push(inst);
  }

  const finAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  const finSectorMat = new THREE.Matrix4();
  const finLocalMat = new THREE.Matrix4();
  const finFinalMat = new THREE.Matrix4();
  const finPosVec = new THREE.Vector3(0, 0.78, 0.56);
  const finScaleVec = new THREE.Vector3(1, 1, 1);
  const finQuat = new THREE.Quaternion();
  const finEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  function syncFinTransforms(splayRad) {
    finEuler.set(splayRad, 0, 0);
    finQuat.setFromEuler(finEuler);
    finLocalMat.compose(finPosVec, finQuat, finScaleVec);
    for (let i = 0; i < 3; i++) {
      finSectorMat.makeRotationY(finAngles[i]);
      finFinalMat.multiplyMatrices(finSectorMat, finLocalMat);
      for (const inst of finInstancedMeshes) {
        inst.setMatrixAt(i, finFinalMat);
      }
    }
    for (const inst of finInstancedMeshes) {
      inst.instanceMatrix.needsUpdate = true;
    }
  }

  // 默认处于半展开状态（露出中心脉冲能量核，并预留 setDeployProgress 给阶段 4）
  let baseDeployAngle = 0.20;
  function setDeployProgress(t) {
    const clamped = Math.max(0, Math.min(1, t));
    baseDeployAngle = 0.04 + clamped * 0.34;
    syncFinTransforms(baseDeployAngle);
  }
  setDeployProgress(0.58);

  // =========================================================================
  // 4. 顶部动态旋转相控阵干扰环（静态发射天线阵列已合批至 baseCol）
  // =========================================================================
  const emitterRingGroup = new THREE.Group();
  emitterRingGroup.name = 'jammerEmitterRing';
  emitterRingGroup.position.set(0, 0.34, 0);
  antennaGroup.add(emitterRingGroup);

  const ringCol = new PartCollector();
  const mainTorus = new THREE.TorusGeometry(0.46, 0.024, 10, 32);
  mainTorus.rotateX(Math.PI * 0.5);
  ringCol.add('gunmetal', mainTorus);
  const glowTorus = new THREE.TorusGeometry(0.495, 0.011, 8, 32);
  glowTorus.rotateX(Math.PI * 0.5);
  ringCol.add('emissiveAmber', glowTorus);
  for (let s = 0; s < 3; s++) {
    const a = (s * Math.PI * 2) / 3;
    ringCol.addBox('armorLight', 0.09, 0.14, 0.09, {
      pos: [Math.sin(a) * 0.46, 0.02, Math.cos(a) * 0.46],
      rot: [0, a, 0],
      bevel: 0.010,
    });
  }
  ringCol.buildInto(emitterRingGroup, materials, { castShadow: false, receiveShadow, namePrefix: 'jammer_ring' });

  // 顶冠克制全息脉冲干扰波环（ShaderMaterial，增强夜间远距辨识度且不糊化结构）
  const rfWaveMat = createHologramVeilMaterial(0xff7e18, 0xff1e82, 0.34);
  const rfWaveRing = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.24, 36, 1, true), rfWaveMat);
  rfWaveRing.position.set(0, 0.58, 0);
  antennaGroup.add(rfWaveRing);

  let hitFlash = 0.0;
  let hitShake = 0.0;
  let destroyed = false;
  let damagedRatio = 0.0;

  function triggerHitFlash(strength = 1.0) {
    if (destroyed) return;
    hitFlash = Math.min(1.0, Math.max(hitFlash, strength));
    hitShake = Math.min(1.0, Math.max(hitShake, strength));
    coreShaderMat.uniforms.uHitFlash.value = hitFlash;
  }

  function setHitFlashImmediate(val) {
    hitFlash = Math.max(0, Math.min(1, val));
    hitShake = hitFlash * 0.8;
    coreShaderMat.uniforms.uHitFlash.value = hitFlash;
  }

  function getHitFlash() {
    return hitFlash;
  }

  function setDamagedRatio(ratio) {
    damagedRatio = Math.max(0, Math.min(1, ratio));
  }

  function setDestroyed(flag) {
    destroyed = Boolean(flag);
    coreColumn.visible = !destroyed;
    rfWaveRing.visible = !destroyed;
    if (destroyed) {
      hitFlash = 0;
      hitShake = 0;
      coreShaderMat.uniforms.uHitFlash.value = 0;
      antennaGroup.rotation.set(0.24, 0.15, -0.32);
      setDeployProgress(1.0);
    } else {
      antennaGroup.rotation.set(0, 0, 0);
      setDeployProgress(0.58);
    }
  }

  function update(dt, elapsed) {
    if (destroyed) return;
    if (hitFlash > 0) {
      hitFlash = Math.max(0, hitFlash - dt * 5.8);
      coreShaderMat.uniforms.uHitFlash.value = hitFlash;
    }
    if (hitShake > 0) {
      hitShake = Math.max(0, hitShake - dt * 6.5);
    }

    const shakeAmp = hitShake * 0.018 + damagedRatio * 0.008;
    coreGroup.position.x = Math.sin(elapsed * 95.0) * shakeAmp;
    coreGroup.position.z = Math.cos(elapsed * 82.0) * shakeAmp;
    antennaGroup.rotation.z = Math.sin(elapsed * 88.0) * (hitShake * 0.032 + damagedRatio * 0.012);

    emitterRingGroup.rotation.y += dt * (0.65 + hitFlash * 1.4 + damagedRatio * 1.2);
    rfWaveRing.rotation.y -= dt * 0.9;
    rfWaveRing.position.y = 0.58 + Math.sin(elapsed * 2.2) * 0.06;

    // 3 片护甲鳍片随核心脉动与受击微抖张合
    const breath = Math.sin(elapsed * (2.8 + damagedRatio * 4.0)) * (0.018 + damagedRatio * 0.025) + hitShake * 0.038;
    syncFinTransforms(baseDeployAngle + breath);
  }

  return {
    group: root,
    baseGroup,
    coreGroup,
    coreColumn,
    coreShaderMat,
    finInstancedMeshes,
    antennaGroup,
    emitterRingGroup,
    setDeployProgress,
    triggerHitFlash,
    setHitFlashImmediate,
    getHitFlash,
    setDamagedRatio,
    setDestroyed,
    update,
    dispose() {
      jammerPlaqueTex.dispose();
      coreShaderMat.dispose();
      rfWaveMat.dispose();
    },
  };
}
