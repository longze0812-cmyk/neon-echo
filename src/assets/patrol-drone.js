import * as THREE from 'three';
import {
  PartCollector,
  createCableTube,
  createExtrudedProfile,
  createLaserBeamMaterial,
  createLathePart,
  createStencilDecalTexture,
  createThrusterPlumeMaterial,
  mergeNormalizedGeometries,
} from './asset-kit.js';

/**
 * 构建悬浮巡逻无人机 AEGIS-04（宽约 1.18m × 长约 1.05m × 高约 0.68m，机头朝 +Z）
 * 结构：多面体装甲壳体 + 四向倾斜涵道推进器（发光涡流环 + 旋转涡扇 + 尾流）+ 底部脉冲炮挂架 + 正面独眼红光传感器与扫描预警激光
 */
export function createPatrolDrone(materials, options = {}) {
  const { castShadow = true, receiveShadow = true, includeChargeLight = true } = options;

  const root = new THREE.Group();
  root.name = 'PatrolDrone_Aegis04';

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'droneBodyPivot';
  root.add(bodyPivot);

  const chassisCol = new PartCollector();

  // =========================================================================
  // 1. 多面体赛博重工装甲主壳体（分层叠加 + 散热肋 + 天线 + 工业涂装）
  // =========================================================================
  // 内部暗黑结构龙骨底盘
  const coreHex = [
    [-0.22, -0.26],
    [0.22, -0.26],
    [0.29, -0.02],
    [0.20, 0.28],
    [-0.20, 0.28],
    [-0.29, -0.02],
  ];
  const coreChassis = createExtrudedProfile(coreHex, 0.16, { bevel: 0.018, uvScale: 2.6 });
  coreChassis.rotateX(Math.PI * 0.5);
  chassisCol.add('gunmetal', coreChassis, { pos: [0, 0.01, 0] });

  // 顶部阶梯多面体浅钛灰主甲壳（强硬表面切角）
  const topCarapace = [
    [-0.18, -0.24],
    [0.18, -0.24],
    [0.24, -0.04],
    [0.16, 0.26],
    [-0.16, 0.26],
    [-0.24, -0.04],
  ];
  const topShellGeo = createExtrudedProfile(topCarapace, 0.09, { bevel: 0.024, uvScale: 2.2 });
  topShellGeo.rotateX(Math.PI * 0.5);
  chassisCol.add('armorLight', topShellGeo, { pos: [0, 0.125, -0.01] });

  // 背部中央突起航电脊梁（深灰烤漆）
  chassisCol.addBox('armorSlate', 0.16, 0.075, 0.34, { pos: [0, 0.195, -0.04], bevel: 0.014, uvScale: 2.6 });
  chassisCol.addBox('titanium', 0.09, 0.022, 0.24, { pos: [0, 0.232, -0.03], bevel: 0.005 });

  // 左右侧倾斜重装甲腮板（前后分块制造真实机械缝隙）
  for (const side of [-1, 1]) {
    chassisCol.addBox('armorSlate', 0.075, 0.145, 0.28, {
      pos: [side * 0.245, 0.045, 0.08],
      rot: [0.06, side * -0.22, side * -0.24],
      bevel: 0.012,
      uvScale: 2.6,
    });
    chassisCol.addBox('armorLight', 0.055, 0.105, 0.21, {
      pos: [side * 0.235, 0.068, -0.14],
      rot: [-0.08, side * 0.26, side * -0.18],
      bevel: 0.010,
      uvScale: 2.6,
    });
    // 侧面窄青色状态识别光条 + 橙色锁扣
    chassisCol.addBox('emissiveCyan', 0.008, 0.012, 0.13, {
      pos: [side * 0.285, 0.058, 0.08],
      rot: [0.06, side * -0.22, side * -0.24],
      bevel: 0.001,
    });
    chassisCol.addBox('accentOrange', 0.018, 0.026, 0.045, {
      pos: [side * 0.255, 0.135, -0.01],
      rot: [0, 0, side * -0.35],
      bevel: 0.004,
    });
  }

  // 前额重装压低护眉 + 左右斜切棱角护颊（消除前脸平面盒感，打造凶悍安保机甲神态）
  chassisCol.addBox('armorSlate', 0.34, 0.052, 0.16, {
    pos: [0, 0.128, 0.268],
    rot: [0.22, 0, 0],
    bevel: 0.010,
    uvScale: 2.6,
  });
  chassisCol.addBox('hazardStripe', 0.25, 0.020, 0.032, {
    pos: [0, 0.148, 0.326],
    rot: [0.22, 0, 0],
    bevel: 0.003,
    uvScale: 3.5,
  });
  for (const side of [-1, 1]) {
    chassisCol.addBox('armorLight', 0.088, 0.115, 0.095, {
      pos: [side * 0.185, 0.032, 0.268],
      rot: [0.06, side * 0.38, side * -0.14],
      bevel: 0.010,
      uvScale: 3.0,
    });
    chassisCol.addBox('gunmetal', 0.055, 0.034, 0.065, {
      pos: [side * 0.145, -0.038, 0.292],
      rot: [0.16, side * 0.28, 0],
      bevel: 0.006,
    });
  }

  // 尾部散热格栅排风口 + 电池舱
  chassisCol.addBox('ribbedSteel', 0.28, 0.13, 0.11, { pos: [0, 0.05, -0.29], bevel: 0.010, uvScale: 3.0 });
  for (let fin = 0; fin < 5; fin++) {
    chassisCol.addBox('gunmetal', 0.22, 0.012, 0.055, { pos: [0, -0.005 + fin * 0.026, -0.342], bevel: 0.002 });
  }
  chassisCol.addBox('emissiveAmber', 0.16, 0.012, 0.012, { pos: [0, 0.118, -0.342], bevel: 0.002 });

  // 背部双后掠通讯天线与防撞信标
  for (const side of [-1, 1]) {
    chassisCol.addCyl('gunmetal', 0.012, 0.016, 0.045, 10, { pos: [side * 0.095, 0.22, -0.16] });
    chassisCol.addCyl('titanium', 0.003, 0.006, 0.26, 8, {
      pos: [side * 0.105, 0.34, -0.22],
      rot: [-0.42, 0, side * -0.10],
    });
  }
  chassisCol.addCyl('emissiveRed', 0.014, 0.016, 0.026, 12, { pos: [0, 0.252, -0.12] });

  // 机腹装甲底板
  chassisCol.addBox('polymerDark', 0.34, 0.055, 0.42, { pos: [0, -0.075, 0.01], bevel: 0.012, uvScale: 2.8 });

  // =========================================================================
  // 2. 四向倾斜涵道推进器悬臂 + 液压减震连杆 + 涵道装甲罩 + 涡流环
  // =========================================================================
  const thrusterConfigs = [
    { x: -0.44, y: 0.05, z: 0.31, pitch: 0.16, roll: -0.14, spinDir: 1 },
    { x: 0.44, y: 0.05, z: 0.31, pitch: 0.16, roll: 0.14, spinDir: -1 },
    { x: -0.44, y: 0.08, z: -0.32, pitch: -0.12, roll: -0.14, spinDir: -1 },
    { x: 0.44, y: 0.08, z: -0.32, pitch: -0.12, roll: 0.14, spinDir: 1 },
  ];

  // 共用高精度车削涵道外形截面
  const shroudProfile = [
    [0.142, 0.068],
    [0.162, 0.072],
    [0.184, 0.052],
    [0.188, -0.036],
    [0.166, -0.068],
    [0.136, -0.068],
    [0.128, -0.032],
    [0.128, 0.044],
    [0.142, 0.068],
  ];

  // 4 个涵道 5 叶涡扇转子使用单一 InstancedMesh 渲染（遵循铁律 #5，4 Draw Calls -> 1 Draw Call！）
  const rotorTemplateCol = new PartCollector();
  rotorTemplateCol.addCyl('titanium', 0.022, 0.034, 0.068, 14, { pos: [0, 0.018, 0] });
  for (let b = 0; b < 5; b++) {
    const ba = (b * Math.PI * 2) / 5;
    rotorTemplateCol.addBox('titanium', 0.038, 0.0065, 0.108, {
      pos: [Math.sin(ba) * 0.066, 0.018, Math.cos(ba) * 0.066],
      rot: [0, ba, 0.36],
      bevel: 0.001,
      uvScale: 6.0,
    });
  }
  const rotorBuckets = rotorTemplateCol.exportMergedBuckets();
  const rotorInstanced = new THREE.InstancedMesh(rotorBuckets[0].geometry, materials.heroPbr, thrusterConfigs.length);
  rotorInstanced.name = 'drone_rotors_instanced';
  rotorInstanced.castShadow = false;
  rotorInstanced.receiveShadow = false;
  bodyPivot.add(rotorInstanced);

  const rotorBaseMats = [];
  const rotorSpinMat = new THREE.Matrix4();
  const rotorFinalMat = new THREE.Matrix4();
  const rotorAngles = [0, 0.4, 0.9, 1.3];

  const plumeMat = createThrusterPlumeMaterial(0x00d8f8, 0.34);
  const plumeGeos = [];

  for (let i = 0; i < thrusterConfigs.length; i++) {
    const cfg = thrusterConfigs[i];
    const sx = Math.sign(cfg.x);
    const sz = Math.sign(cfg.z);

    // 悬臂双层加强桁架杆（连接机身到涵道）
    const armStart = new THREE.Vector3(sx * 0.20, 0.04, sz * 0.13);
    const armEnd = new THREE.Vector3(cfg.x - sx * 0.14, cfg.y, cfg.z - sz * 0.10);
    const armDir = new THREE.Vector3().subVectors(armEnd, armStart);
    const armLen = armDir.length();
    const armMid = new THREE.Vector3().addVectors(armStart, armEnd).multiplyScalar(0.5);
    const armYaw = Math.atan2(armDir.x, armDir.z);

    chassisCol.addBox('gunmetal', 0.048, 0.052, armLen + 0.06, {
      pos: [armMid.x, armMid.y, armMid.z],
      rot: [0, armYaw, 0],
      bevel: 0.008,
      uvScale: 3.2,
    });
    chassisCol.addCyl('titanium', 0.011, 0.011, armLen * 0.85, 10, {
      pos: [armMid.x, armMid.y + 0.045, armMid.z],
      rot: [Math.PI * 0.5, 0, -armYaw],
    });
    chassisCol.add(
      'polymerDark',
      createCableTube(
        [
          [sx * 0.21, -0.02, sz * 0.14],
          [armMid.x, armMid.y - 0.048, armMid.z],
          [cfg.x - sx * 0.15, cfg.y - 0.02, cfg.z - sz * 0.11],
        ],
        0.010,
        10,
        6
      )
    );

    const ductMat4 = new THREE.Matrix4().compose(
      new THREE.Vector3(cfg.x, cfg.y, cfg.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(cfg.pitch, 0, cfg.roll, 'XYZ')),
      new THREE.Vector3(1, 1, 1)
    );
    rotorBaseMats.push(ductMat4);

    const ductTemp = new PartCollector();
    ductTemp.add('armorSlate', createLathePart(shroudProfile, 24, 2.8));
    ductTemp.addBox('armorLight', 0.062, 0.095, 0.045, { pos: [sx * 0.175, 0, 0], bevel: 0.008 });
    ductTemp.addBox('accentOrange', 0.032, 0.022, 0.026, { pos: [sx * 0.186, 0.042, 0], bevel: 0.004 });
    for (let s = 0; s < 3; s++) {
      const ang = (s * Math.PI * 2) / 3;
      ductTemp.addBox('gunmetal', 0.014, 0.024, 0.125, {
        pos: [Math.sin(ang) * 0.065, -0.028, Math.cos(ang) * 0.065],
        rot: [0, ang, 0],
        bevel: 0.002,
      });
    }
    const vortexRingTop = new THREE.TorusGeometry(0.132, 0.0055, 10, 26);
    vortexRingTop.rotateX(Math.PI * 0.5);
    ductTemp.add('emissiveCyan', vortexRingTop, { pos: [0, 0.032, 0] });

    const vortexRingBot = new THREE.TorusGeometry(0.130, 0.0048, 8, 26);
    vortexRingBot.rotateX(Math.PI * 0.5);
    ductTemp.add('emissiveCyan', vortexRingBot, { pos: [0, -0.046, 0] });

    for (const [mKey, geos] of ductTemp.buckets.entries()) {
      for (const g of geos) {
        g.applyMatrix4(ductMat4);
        chassisCol.add(mKey, g);
      }
    }
    ductTemp.buckets.clear();

    const pGeo = new THREE.CylinderGeometry(0.105, 0.044, 0.30, 18, 1, true);
    pGeo.translate(0, -0.19, 0);
    pGeo.applyMatrix4(ductMat4);
    plumeGeos.push(pGeo);
  }

  const mergedPlumeGeo = mergeNormalizedGeometries(plumeGeos);
  const plumeMesh = new THREE.Mesh(mergedPlumeGeo, plumeMat);
  bodyPivot.add(plumeMesh);

  chassisCol.buildInto(bodyPivot, materials, { castShadow, receiveShadow, namePrefix: 'drone_chassis' });

  // 机身侧面工业编号涂装贴花（优先复用 heroMaterials 共享材质，省纹理与材质切换）
  let ownedStencilTex = null;
  let ownedStencilMat = null;
  let droneStencilMat = materials.droneStencil;
  if (!droneStencilMat) {
    ownedStencilTex = createStencilDecalTexture({
      width: 384,
      height: 128,
      bg: '#161f29',
      border: '#ff3450',
      accent: '#ff8c24',
      kicker: 'SECURITY UNIT // AUTONOMOUS',
      title: 'AEGIS-04',
      sub: 'PATROL · SECTOR 07',
      showHazardBar: true,
    });
    ownedStencilMat = new THREE.MeshStandardMaterial({
      map: ownedStencilTex,
      roughnessMap: materials.armorSlate.roughnessMap,
      normalMap: materials.armorSlate.normalMap,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: ownedStencilTex,
      emissiveIntensity: 0.28,
      roughness: 0.55,
      metalness: 0.35,
    });
    droneStencilMat = ownedStencilMat;
  }
  const stencilGeos = [];
  for (const side of [-1, 1]) {
    const pg = new THREE.PlaneGeometry(0.18, 0.06);
    const m4 = new THREE.Matrix4().compose(
      new THREE.Vector3(side * 0.285, 0.062, 0.085),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, side * (Math.PI * 0.5 - 0.22), side * -0.05)),
      new THREE.Vector3(1, 1, 1)
    );
    pg.applyMatrix4(m4);
    stencilGeos.push(pg);
  }
  bodyPivot.add(new THREE.Mesh(mergeNormalizedGeometries(stencilGeos), droneStencilMat));

  // =========================================================================
  // 3. 正面独眼红色光学传感器 + 扫描预警红线激光发射口
  // =========================================================================
  const eyeGroup = new THREE.Group();
  eyeGroup.name = 'droneOpticEye';
  eyeGroup.position.set(0, 0.032, 0.285);
  bodyPivot.add(eyeGroup);

  const eyeCol = new PartCollector();
  // 光学传感器保护罩环
  const lensBarrel = createLathePart(
    [
      [0.088, -0.035],
      [0.094, 0.015],
      [0.084, 0.048],
      [0.068, 0.052],
      [0.062, 0.025],
    ],
    22,
    4.5
  );
  lensBarrel.rotateX(Math.PI * 0.5);
  eyeCol.add('gunmetal', lensBarrel);

  // 钛银光学压圈 + 4 颗校准螺钉
  const bezelRing = new THREE.TorusGeometry(0.075, 0.008, 10, 24);
  eyeCol.add('titanium', bezelRing, { pos: [0, 0, 0.046] });

  // 深黑光学球面镜穹顶
  const domeGeo = new THREE.SphereGeometry(0.062, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
  domeGeo.rotateX(Math.PI * 0.5);
  eyeCol.add('darkLens', domeGeo, { pos: [0, 0, 0.008] });

  // 红色独眼内发光虹膜环 + 中心瞳孔焦点
  const irisRing = new THREE.TorusGeometry(0.036, 0.0075, 10, 24);
  eyeCol.add('emissiveRed', irisRing, { pos: [0, 0, 0.055] });
  eyeCol.add('emissiveRed', new THREE.SphereGeometry(0.016, 14, 10), { pos: [0, 0, 0.060] });

  // 外置精密激光测距/预警发射器吊舱（清晰探出于护颊外侧，红线激光严格由镜口中心射出！）
  const laserPodPos = [0.118, -0.020, 0.034];
  eyeCol.addBox('gunmetal', 0.044, 0.040, 0.066, { pos: laserPodPos, bevel: 0.005, uvScale: 5.5 });
  // 发射器顶檐遮光护罩 + 橙色警示环
  eyeCol.addBox('armorSlate', 0.046, 0.010, 0.042, { pos: [0.118, 0.002, 0.048], bevel: 0.002 });
  eyeCol.addCyl('accentOrange', 0.016, 0.016, 0.008, 14, {
    pos: [0.118, -0.020, 0.066],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // 阶梯车削钛银激光准直镜筒 + 深红发射晶状体镜口
  const laserLensBarrel = createLathePart(
    [
      [0.0165, 0.0],
      [0.0175, 0.016],
      [0.0145, 0.022],
      [0.0115, 0.022],
      [0.0105, 0.012],
    ],
    16,
    7.0
  );
  laserLensBarrel.rotateX(Math.PI * 0.5);
  eyeCol.add('titanium', laserLensBarrel, { pos: [0.118, -0.020, 0.056] });
  eyeCol.add('darkLens', new THREE.SphereGeometry(0.0105, 12, 10), { pos: [0.118, -0.020, 0.072] });
  eyeCol.add('emissiveRed', new THREE.SphereGeometry(0.0068, 12, 10), { pos: [0.118, -0.020, 0.077] });

  eyeCol.buildInto(eyeGroup, materials, { castShadow: false, receiveShadow, namePrefix: 'drone_eye' });

  // 预警红色扫描激光细束（起点精确锚定于激光准直镜口中心，纤细锐利无近景畸变！）
  const laserMat = createLaserBeamMaterial(0xff1634, 0.80);
  const laserGeo = new THREE.CylinderGeometry(0.0044, 0.0026, 4.4, 8, 1, true);
  laserGeo.rotateX(Math.PI * 0.5);
  laserGeo.translate(0, 0, 2.2);
  const laserBeam = new THREE.Mesh(laserGeo, laserMat);
  laserBeam.position.set(0.118, -0.020, 0.078);
  laserBeam.rotation.x = 0.16;
  eyeGroup.add(laserBeam);

  // 阶段 3：激光口红线预警充能星芒（仅在充能 level > 0.05 时显示，单 Draw Call）
  const chargeFlareMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCharge: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCharge;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float core = exp(-r * r * 20.0);
        float halo = exp(-r * r * 5.2) * 0.42;
        float horizStreak = exp(-abs(p.y) * 20.0) * exp(-abs(p.x) * 2.6) * 0.92;
        float vertStreak = exp(-abs(p.x) * 22.0) * exp(-abs(p.y) * 4.0) * 0.38;
        float glow = (core * 1.25 + halo + horizStreak + vertStreak) * uCharge;
        if (glow < 0.015) discard;
        vec3 col = mix(vec3(2.35, 0.08, 0.18), vec3(2.7, 0.85, 0.72), clamp(core * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col * glow, clamp(glow, 0.0, 0.95));
      }
    `,
  });
  const chargeFlareGeo = new THREE.PlaneGeometry(0.28, 0.16);
  const chargeFlare = new THREE.Mesh(chargeFlareGeo, chargeFlareMat);
  chargeFlare.position.set(0.118, -0.020, 0.092);
  chargeFlare.visible = false;
  eyeGroup.add(chargeFlare);

  let chargeLight = null;
  if (includeChargeLight) {
    chargeLight = new THREE.PointLight(0xff1432, 0, 3.6, 1.9);
    chargeLight.position.set(0.118, -0.015, 0.14);
    eyeGroup.add(chargeLight);
  }

  // =========================================================================
  // 4. 底部双轴挂架脉冲炮管（gunPodGroup —— 压暗顶部机壳防镜面过曝，清晰展现炮管与铜电容结构）
  // =========================================================================
  const gunPodGroup = new THREE.Group();
  gunPodGroup.name = 'droneGunPod';
  gunPodGroup.position.set(0, -0.145, 0.05);
  bodyPivot.add(gunPodGroup);

  const gunCol = new PartCollector();
  // 双叉悬挂云台底座
  gunCol.addCyl('gunmetal', 0.052, 0.058, 0.038, 16, { pos: [0, 0.032, 0] });
  gunCol.addBox('gunmetal', 0.022, 0.095, 0.056, { pos: [-0.072, -0.022, 0], bevel: 0.004 });
  gunCol.addBox('gunmetal', 0.022, 0.095, 0.056, { pos: [0.072, -0.022, 0], bevel: 0.004 });

  // 脉冲炮机匣（改用哑光碳黑聚合物顶护罩 + 深枪钢本体，彻底消除顶部白黄高光过曝！）
  gunCol.addBox('gunmetal', 0.115, 0.088, 0.24, { pos: [0, -0.072, 0.04], bevel: 0.010, uvScale: 3.4 });
  gunCol.addBox('polymerDark', 0.122, 0.022, 0.25, { pos: [0, -0.026, 0.04], bevel: 0.005, uvScale: 4.0 });
  gunCol.addCyl('copperCoil', 0.040, 0.040, 0.065, 16, {
    pos: [0, -0.078, -0.075],
    rot: [0, 0, Math.PI * 0.5],
  });
  gunCol.addBox('emissiveCyan', 0.007, 0.010, 0.11, { pos: [-0.060, -0.064, 0.05] });
  gunCol.addBox('emissiveCyan', 0.007, 0.010, 0.11, { pos: [0.060, -0.064, 0.05] });

  // 双联上下脉冲炮管 + 散热护套 + 制退器
  gunCol.addCyl('gunmetal', 0.018, 0.021, 0.28, 14, {
    pos: [0, -0.055, 0.25],
    rot: [Math.PI * 0.5, 0, 0],
  });
  gunCol.addCyl('titanium', 0.012, 0.013, 0.24, 12, {
    pos: [0, -0.088, 0.23],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // 炮管中段固定夹箍与前端制退嘴
  gunCol.addBox('armorSlate', 0.052, 0.068, 0.032, { pos: [0, -0.070, 0.25], bevel: 0.005 });
  gunCol.addBox('gunmetal', 0.042, 0.048, 0.045, { pos: [0, -0.055, 0.395], bevel: 0.006 });

  gunCol.buildInto(gunPodGroup, materials, { castShadow: false, receiveShadow, namePrefix: 'drone_gun' });

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'droneMuzzlePoint';
  muzzlePoint.position.set(0, -0.055, 0.425);
  gunPodGroup.add(muzzlePoint);

  let warningCharge = 0.0;
  let lockedScanYaw = null;
  let lockedLaserPitch = null;
  let laserLenScale = 1.0;
  let hitFlinchPitch = 0.0;
  let hitFlinchRoll = 0.0;
  let hitFlinchZ = 0.0;
  let hitShakeTimer = 0.0;

  function setWarningCharge(level, opts = {}) {
    warningCharge = Math.max(0, Math.min(1, level));
    if (opts.scanYaw !== undefined) {
      lockedScanYaw = opts.scanYaw;
      eyeGroup.rotation.y = lockedScanYaw;
      gunPodGroup.rotation.y = lockedScanYaw * 0.65;
    }
    if (opts.laserPitch !== undefined) {
      lockedLaserPitch = opts.laserPitch;
      laserBeam.rotation.x = lockedLaserPitch;
    }
    if (opts.beamLength !== undefined) {
      laserLenScale = Math.max(0.3, Math.min(8.5, opts.beamLength / 4.4));
    } else if (warningCharge < 0.02) {
      laserLenScale = 1.0;
    }
    laserMat.uniforms.uCharge.value = warningCharge;
    // 保持纤细锐利高能红线，随目标距离精准延展且绝不发胖
    const beamScale = 1.0 + warningCharge * 0.35;
    laserBeam.scale.set(beamScale, beamScale, laserLenScale);
    chargeFlareMat.uniforms.uCharge.value = warningCharge;
    chargeFlare.visible = warningCharge > 0.02;
    const flareScale = 0.65 + warningCharge * 0.62;
    chargeFlare.scale.set(flareScale, flareScale, 1);
    if (chargeLight) chargeLight.intensity = warningCharge * 4.8;
  }

  function clearLockOverride() {
    lockedScanYaw = null;
    lockedLaserPitch = null;
    laserLenScale = 1.0;
    laserBeam.scale.set(1.0, 1.0, 1.0);
  }

  function triggerHitImpulse(strength = 1.0) {
    hitFlinchPitch = -0.14 * strength;
    hitFlinchRoll = (Math.random() > 0.5 ? 1 : -1) * 0.11 * strength;
    hitFlinchZ = -0.08 * strength;
    hitShakeTimer = 0.24;
  }

  function update(dt, elapsed) {
    // 阻尼回稳受击抖动冲量
    const flinchDecay = Math.exp(-dt * 11.5);
    hitFlinchPitch *= flinchDecay;
    hitFlinchRoll *= flinchDecay;
    hitFlinchZ *= flinchDecay;
    if (hitShakeTimer > 0) hitShakeTimer = Math.max(0, hitShakeTimer - dt);
    const jitter = hitShakeTimer > 0 ? Math.sin(elapsed * 85.0) * hitShakeTimer * 0.065 : 0;

    // 悬浮微幅呼吸与姿态稳定晃动 + 受击反冲
    bodyPivot.position.y = Math.sin(elapsed * 2.1) * 0.048 + jitter * 0.35;
    bodyPivot.position.z = hitFlinchZ;
    bodyPivot.rotation.z = Math.sin(elapsed * 1.35) * 0.032 + hitFlinchRoll + jitter;
    bodyPivot.rotation.x = Math.cos(elapsed * 1.1) * 0.022 + hitFlinchPitch;

    // 4 个涵道涡扇高速顺逆旋转（单一 InstancedMesh 实时更新实例矩阵）
    for (let i = 0; i < thrusterConfigs.length; i++) {
      rotorAngles[i] += dt * (22.0 + warningCharge * 12.0) * thrusterConfigs[i].spinDir;
      rotorSpinMat.makeRotationY(rotorAngles[i]);
      rotorFinalMat.multiplyMatrices(rotorBaseMats[i], rotorSpinMat);
      rotorInstanced.setMatrixAt(i, rotorFinalMat);
    }
    rotorInstanced.instanceMatrix.needsUpdate = true;

    // 正面独眼与预警激光扫描（支持红线锁定定格角度覆盖）
    const scanYaw = lockedScanYaw !== null ? lockedScanYaw : Math.sin(elapsed * 0.95) * 0.22;
    eyeGroup.rotation.y = scanYaw;
    laserBeam.rotation.x = lockedLaserPitch !== null ? lockedLaserPitch : 0.16;
    gunPodGroup.rotation.y = scanYaw * 0.65;
    gunPodGroup.rotation.x = 0.08 + Math.sin(elapsed * 0.7) * 0.04;
  }

  return {
    group: root,
    bodyPivot,
    eyeGroup,
    gunPodGroup,
    rotorInstanced,
    muzzlePoint,
    laserBeam,
    setWarningCharge,
    clearLockOverride,
    triggerHitImpulse,
    update,
    dispose() {
      ownedStencilTex?.dispose();
      ownedStencilMat?.dispose();
      mergedPlumeGeo.dispose();
      plumeMat.dispose();
      laserGeo.dispose();
      laserMat.dispose();
      chargeFlareGeo.dispose();
      chargeFlareMat.dispose();
    },
  };
}
