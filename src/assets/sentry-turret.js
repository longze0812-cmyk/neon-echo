import * as THREE from 'three';
import {
  PartCollector,
  createCableTube,
  createExtrudedProfile,
  createLaserBeamMaterial,
  createLathePart,
  createStencilDecalTexture,
  mergeNormalizedGeometries,
} from './asset-kit.js';

/**
 * 辅助：沿任意两点 (a -> b) 摆放带倒角连杆或圆柱活塞
 */
function addStrutBetween(collector, materialKey, type, a, b, radiusOrW, h = radiusOrW, opts = {}) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);

  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.clone().normalize()
  );
  const euler = new THREE.Euler().setFromQuaternion(quat, 'XYZ');

  if (type === 'cyl') {
    collector.addCyl(materialKey, radiusOrW, h, len, opts.segs ?? 14, {
      pos: [mid.x, mid.y, mid.z],
      rot: [euler.x, euler.y, euler.z],
      uvScale: opts.uvScale ?? 3.2,
    });
  } else {
    collector.addBox(materialKey, radiusOrW, len, h, {
      pos: [mid.x, mid.y, mid.z],
      rot: [euler.x, euler.y, euler.z],
      bevel: opts.bevel ?? Math.min(radiusOrW, h) * 0.16,
      uvScale: opts.uvScale ?? 2.8,
    });
  }
}

/**
 * 构建工业重装自动哨戒炮 BASTION MK-III（高约 1.58m，三脚跨度 1.48m，枪口默认朝 +Z）
 * 严格分层：baseGroup（重装三脚液压底座）-> yawGroup（水平旋转炮塔台）-> pitchGroup（俯仰双联武器舱 + 弹链箱 + 顶部雷达与红色锁定灯）
 */
export function createSentryTurret(materials, options = {}) {
  const { castShadow = true, receiveShadow = true } = options;

  const root = new THREE.Group();
  root.name = 'SentryTurret_BastionMK3';

  const baseGroup = new THREE.Group();
  baseGroup.name = 'baseGroup';
  root.add(baseGroup);

  const yawGroup = new THREE.Group();
  yawGroup.name = 'yawGroup';
  yawGroup.position.set(0, 0.86, 0);
  root.add(yawGroup);

  const pitchGroup = new THREE.Group();
  pitchGroup.name = 'pitchGroup';
  pitchGroup.position.set(0, 0.34, 0.02);
  yawGroup.add(pitchGroup);

  // =========================================================================
  // 1. 重装三脚液压底座（警示条纹护腿 + 镀铬液压缸 + 配重抓地脚垫，零悬空贴地 y=0）
  // =========================================================================
  const baseCol = new PartCollector();

  // 中央八角重型底座立柱与法兰座
  const pedestalProfile = [
    [0.14, 0.24],
    [0.24, 0.28],
    [0.24, 0.42],
    [0.21, 0.46],
    [0.21, 0.72],
    [0.26, 0.76],
    [0.26, 0.84],
    [0.22, 0.87],
  ];
  baseCol.add('gunmetal', createLathePart(pedestalProfile, 8, 2.2));
  baseCol.addCyl('armorSlate', 0.23, 0.25, 0.16, 8, { pos: [0, 0.56, 0], uvScale: 2.2 });
  baseCol.addCyl('copperCoil', 0.18, 0.18, 0.05, 16, { pos: [0, 0.35, 0] });

  // 水平方位角精密齿轮环（24 颗独立钛银齿牙）
  for (let t = 0; t < 24; t++) {
    const a = (t * Math.PI * 2) / 24;
    baseCol.addBox('titanium', 0.024, 0.036, 0.036, {
      pos: [Math.sin(a) * 0.258, 0.815, Math.cos(a) * 0.258],
      rot: [0, a, 0],
      bevel: 0.003,
    });
  }

  // 三条 120° 对称液压支撑腿（前左 58°、前右 -58°、后中 180°，正视图双前腿稳固张开）
  const legAngles = [Math.PI * 0.32, -Math.PI * 0.32, Math.PI];

  for (let i = 0; i < legAngles.length; i++) {
    const ang = legAngles[i];
    const dirX = Math.sin(ang);
    const dirZ = Math.cos(ang);
    const pt = (r, y) => [dirX * r, y, dirZ * r];

    // 肩部液压铰链座
    baseCol.addBox('gunmetal', 0.13, 0.15, 0.14, {
      pos: pt(0.21, 0.58),
      rot: [0, ang, 0],
      bevel: 0.012,
    });
    baseCol.addCyl('titanium', 0.032, 0.032, 0.165, 12, {
      pos: pt(0.24, 0.58),
      rot: [0, ang, Math.PI * 0.5],
    });

    // 上段大腿主梁 + 黑黄警示条纹装甲护套
    const hip = pt(0.23, 0.58);
    const knee = pt(0.55, 0.30);
    const ankle = pt(0.68, 0.10);

    addStrutBetween(baseCol, 'armorSlate', 'box', hip, knee, 0.105, 0.095, { bevel: 0.012, uvScale: 2.6 });
    // 警示条纹护板紧贴大腿上侧
    addStrutBetween(
      baseCol,
      'hazardStripe',
      'box',
      pt(0.28, 0.57),
      pt(0.51, 0.365),
      0.114,
      0.042,
      { bevel: 0.005, uvScale: 3.2 }
    );

    // 膝关节铸钢双耳夹 + 橙色警示锁销
    baseCol.addBox('gunmetal', 0.13, 0.115, 0.125, {
      pos: knee,
      rot: [0, ang, 0],
      bevel: 0.012,
    });
    baseCol.addCyl('accentOrange', 0.028, 0.028, 0.155, 12, {
      pos: knee,
      rot: [0, ang, Math.PI * 0.5],
    });

    // 下段锻钢胫骨支腿
    addStrutBetween(baseCol, 'gunmetal', 'box', knee, ankle, 0.088, 0.082, { bevel: 0.010, uvScale: 2.8 });

    // 下方主液压减震缸（外缸筒 + 高光钛银活塞杆）
    const hydBase = pt(0.16, 0.32);
    const hydMid = pt(0.35, 0.305);
    const hydKnee = pt(0.51, 0.295);
    addStrutBetween(baseCol, 'gunmetal', 'cyl', hydBase, hydMid, 0.036, 0.036, { segs: 14 });
    addStrutBetween(baseCol, 'titanium', 'cyl', hydMid, hydKnee, 0.022, 0.022, { segs: 14 });

    // 上方辅助拉杆阻尼器
    addStrutBetween(baseCol, 'titanium', 'cyl', pt(0.21, 0.72), pt(0.45, 0.42), 0.016, 0.016, { segs: 10 });

    // 弯曲液压高压油管（从中央座连到膝部作动筒）
    baseCol.add(
      'polymerDark',
      createCableTube(
        [pt(0.22, 0.45), pt(0.36, 0.40), pt(0.49, 0.33)],
        0.013,
        10,
        6
      )
    );

    // 宽厚重型配重防滑脚垫（严格贴合地面 y = 0.000）
    baseCol.addBox('polymerDark', 0.28, 0.048, 0.34, {
      pos: pt(0.70, 0.024),
      rot: [0, ang, 0],
      bevel: 0.008,
      uvScale: 3.5,
    });
    baseCol.addBox('armorLight', 0.23, 0.056, 0.26, {
      pos: pt(0.69, 0.072),
      rot: [0, ang, 0],
      bevel: 0.010,
      uvScale: 2.8,
    });
    // 脚垫前缘锚定抓地齿 + 接地状态琥珀灯
    baseCol.addBox('titanium', 0.14, 0.042, 0.065, {
      pos: pt(0.84, 0.022),
      rot: [0, ang, 0],
      bevel: 0.005,
    });
    baseCol.addBox('emissiveAmber', 0.065, 0.014, 0.016, {
      pos: pt(0.81, 0.082),
      rot: [0, ang, 0],
      bevel: 0.002,
    });
  }

  baseCol.buildInto(baseGroup, materials, { castShadow, receiveShadow, namePrefix: 'turret_base' });

  // =========================================================================
  // 2. 独立水平旋转炮塔台（yawGroup，位于 y = 0.86m）
  // =========================================================================
  const yawCol = new PartCollector();

  // 回转盘基座与防弹裙围
  yawCol.addCyl('gunmetal', 0.29, 0.31, 0.10, 12, { pos: [0, 0.05, 0], uvScale: 2.2 });
  yawCol.addCyl('armorLight', 0.26, 0.28, 0.05, 12, { pos: [0, 0.12, 0], uvScale: 2.4 });

  // 左右高强度耳轴双臂支架（侧视倒角轮廓）
  const yokeProfile = [
    [-0.20, 0.08],
    [0.18, 0.08],
    [0.14, 0.38],
    [0.04, 0.43],
    [-0.14, 0.40],
    [-0.23, 0.24],
  ];
  for (const side of [-1, 1]) {
    const yokeGeo = createExtrudedProfile(yokeProfile, 0.068, { bevel: 0.009, uvScale: 2.6 });
    yokeGeo.rotateY(Math.PI * 0.5);
    yawCol.add('armorSlate', yokeGeo, { pos: [side * 0.22, 0, 0] });

    // 俯仰主耳轴钛银轴承端盖
    yawCol.addCyl('titanium', 0.062, 0.068, 0.036, 16, {
      pos: [side * 0.265, 0.34, 0.02],
      rot: [0, 0, Math.PI * 0.5],
    });
    yawCol.addCyl('accentOrange', 0.028, 0.028, 0.044, 12, {
      pos: [side * 0.272, 0.34, 0.02],
      rot: [0, 0, Math.PI * 0.5],
    });
  }

  // 后部配重伺服电池箱 + 散热翅片 + 青色运行指示条
  yawCol.addBox('gunmetal', 0.36, 0.22, 0.20, { pos: [0, 0.21, -0.25], bevel: 0.014, uvScale: 2.6 });
  yawCol.addBox('ribbedSteel', 0.30, 0.14, 0.07, { pos: [0, 0.21, -0.35], bevel: 0.006, uvScale: 3.4 });
  yawCol.addBox('emissiveCyan', 0.22, 0.014, 0.012, { pos: [0, 0.29, -0.352], bevel: 0.002 });

  // 旋转台至底座柔性供电缆线
  yawCol.add(
    'polymerDark',
    createCableTube(
      [
        [-0.18, 0.22, -0.22],
        [-0.28, 0.12, -0.18],
        [-0.24, -0.02, -0.12],
      ],
      0.016,
      10,
      8
    )
  );

  yawCol.buildInto(yawGroup, materials, { castShadow: false, receiveShadow, namePrefix: 'turret_yaw' });

  // =========================================================================
  // 3. 独立俯仰武器舱（pitchGroup）：双联脉冲枪管 + 弹链箱 + 顶部雷达传感器 + 红色锁定指示灯
  // =========================================================================
  const pitchCol = new PartCollector();

  // 主武器舱装甲机匣（三层对比：深枪钢骨架 + 冷灰侧装甲 + 浅钛灰顶盖）
  const podProfile = [
    [-0.28, -0.11],
    [0.24, -0.11],
    [0.31, -0.04],
    [0.31, 0.09],
    [0.18, 0.14],
    [-0.22, 0.14],
    [-0.31, 0.06],
    [-0.31, -0.06],
  ];
  const podMainGeo = createExtrudedProfile(podProfile, 0.32, { bevel: 0.014, uvScale: 2.6 });
  podMainGeo.rotateY(Math.PI * 0.5);
  pitchCol.add('gunmetal', podMainGeo);

  // 顶部倒角浅钛灰重装甲顶盾
  pitchCol.addBox('armorLight', 0.34, 0.065, 0.48, { pos: [0, 0.128, -0.02], bevel: 0.012, uvScale: 2.5 });
  // 左右护颊板与警示斜纹前额
  for (const side of [-1, 1]) {
    pitchCol.addBox('armorSlate', 0.045, 0.165, 0.42, { pos: [side * 0.172, 0.01, -0.01], bevel: 0.009, uvScale: 2.8 });
    pitchCol.addBox('emissiveCyan', 0.008, 0.014, 0.20, { pos: [side * 0.197, 0.065, 0.04], bevel: 0.001 });
  }
  pitchCol.addBox('hazardStripe', 0.26, 0.042, 0.036, { pos: [0, 0.112, 0.235], rot: [0.35, 0, 0], bevel: 0.004, uvScale: 3.4 });

  // 尾部散热格栅与紫铜脉冲储能电容
  pitchCol.addBox('ribbedSteel', 0.24, 0.16, 0.08, { pos: [0, 0.01, -0.32], bevel: 0.008, uvScale: 3.2 });
  pitchCol.addCyl('copperCoil', 0.052, 0.052, 0.38, 16, {
    pos: [0, -0.045, -0.18],
    rot: [0, 0, Math.PI * 0.5],
  });

  // 双联装重型脉冲枪管（左右 x = ±0.086，总长 0.72m）
  const turretBarrelProfile = [
    [0.044, 0.0],
    [0.044, 0.14],
    [0.036, 0.155],
    [0.036, 0.44],
    [0.042, 0.455],
    [0.042, 0.485],
    [0.031, 0.495],
    [0.031, 0.65],
  ];

  for (const side of [-1, 1]) {
    const bx = side * 0.096;
    const bGeo = createLathePart(turretBarrelProfile, 18, 3.6);
    bGeo.rotateX(Math.PI * 0.5);
    pitchCol.add('gunmetal', bGeo, { pos: [bx, 0.012, 0.25] });

    // 并行下方钛银复进/散热滑轨管 + 顶侧亮银散热筋
    pitchCol.addCyl('titanium', 0.016, 0.016, 0.52, 12, {
      pos: [bx, -0.048, 0.52],
      rot: [Math.PI * 0.5, 0, 0],
    });
    pitchCol.addBox('titanium', 0.014, 0.014, 0.42, {
      pos: [bx, 0.058, 0.54],
      bevel: 0.002,
    });
    // 枪管穿孔散热外护套节段
    pitchCol.addCyl('armorLight', 0.050, 0.052, 0.24, 10, {
      pos: [bx, 0.012, 0.40],
      rot: [Math.PI * 0.5, 0, 0],
      uvScale: 3.5,
    });
    // 枪口多腔制退器
    pitchCol.addBox('gunmetal', 0.068, 0.068, 0.115, { pos: [bx, 0.012, 0.92], bevel: 0.008, uvScale: 4.5 });
    for (let k = 0; k < 3; k++) {
      pitchCol.addBox('titanium', 0.080, 0.074, 0.014, {
        pos: [bx, 0.012, 0.885 + k * 0.034],
        bevel: 0.002,
      });
    }
    // 枪口内膛深孔
    pitchCol.addCyl('polymerDark', 0.022, 0.022, 0.024, 12, {
      pos: [bx, 0.012, 0.972],
      rot: [Math.PI * 0.5, 0, 0],
    });
  }

  // 双枪管中央脉冲导流槽（微发光青线清晰分隔左右双管）
  pitchCol.addBox('emissiveCyan', 0.014, 0.014, 0.34, { pos: [0, 0.014, 0.62], bevel: 0.001 });

  // 双枪管联装锁紧横桥（前后两道强力连接桥，凸显双联重机枪工业结构）
  pitchCol.addBox('armorLight', 0.285, 0.125, 0.058, { pos: [0, -0.012, 0.50], bevel: 0.008, uvScale: 3.2 });
  pitchCol.addBox('gunmetal', 0.265, 0.095, 0.048, { pos: [0, -0.006, 0.76], bevel: 0.007, uvScale: 3.4 });
  pitchCol.addBox('accentOrange', 0.07, 0.024, 0.064, { pos: [0, 0.052, 0.50], bevel: 0.003 });

  // 右侧外挂重型弹链箱 + 装甲供弹柔性滑槽
  pitchCol.addBox('armorSlate', 0.155, 0.215, 0.245, { pos: [0.275, -0.035, 0.01], bevel: 0.012, uvScale: 2.8 });
  pitchCol.addBox('gunmetal', 0.165, 0.028, 0.258, { pos: [0.275, 0.075, 0.01], bevel: 0.005 });
  pitchCol.addBox('gunmetal', 0.165, 0.028, 0.258, { pos: [0.275, -0.140, 0.01], bevel: 0.005 });
  pitchCol.addBox('accentOrange', 0.024, 0.068, 0.042, { pos: [0.358, -0.015, 0.01], bevel: 0.004 });
  // 供弹槽（带 6 节金属链节肋）
  pitchCol.add(
    'polymerDark',
    createCableTube(
      [
        [0.27, 0.075, 0.02],
        [0.24, 0.115, 0.04],
        [0.16, 0.085, 0.05],
      ],
      0.032,
      10,
      8
    )
  );
  for (let l = 0; l < 5; l++) {
    pitchCol.addBox('titanium', 0.016, 0.046, 0.072, {
      pos: [0.265 - l * 0.022, 0.092 + Math.sin((l / 4) * Math.PI) * 0.026, 0.035],
      rot: [0, 0, 0.35 - l * 0.18],
      bevel: 0.003,
    });
  }

  // 顶部光电热成像瞄准盒 + 红色锁定指示灯簇
  pitchCol.addBox('gunmetal', 0.21, 0.115, 0.21, { pos: [-0.04, 0.218, 0.08], bevel: 0.010, uvScale: 3.4 });
  pitchCol.addBox('armorLight', 0.225, 0.032, 0.23, { pos: [-0.04, 0.278, 0.09], bevel: 0.006, uvScale: 3.4 });
  // 热成像主镜头
  pitchCol.addCyl('titanium', 0.042, 0.045, 0.038, 16, {
    pos: [-0.085, 0.218, 0.192],
    rot: [Math.PI * 0.5, 0, 0],
  });
  pitchCol.addCyl('darkLens', 0.033, 0.033, 0.014, 16, {
    pos: [-0.085, 0.218, 0.212],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // 红色光学锁定追踪眼 + 外环
  pitchCol.addCyl('titanium', 0.032, 0.036, 0.034, 16, {
    pos: [0.012, 0.218, 0.192],
    rot: [Math.PI * 0.5, 0, 0],
  });
  pitchCol.addCyl('emissiveRed', 0.022, 0.022, 0.012, 16, {
    pos: [0.012, 0.218, 0.210],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // 锁定警戒双红 LED 侧灯
  pitchCol.addBox('emissiveRed', 0.016, 0.026, 0.016, { pos: [-0.148, 0.235, 0.15] });
  pitchCol.addBox('emissiveRed', 0.016, 0.026, 0.016, { pos: [0.072, 0.235, 0.15] });

  pitchCol.buildInto(pitchGroup, materials, { castShadow, receiveShadow, namePrefix: 'turret_pitch' });

  // 顶部独立旋转毫米波雷达传感器（radarGroup）
  const radarGroup = new THREE.Group();
  radarGroup.name = 'turretRadar';
  radarGroup.position.set(0.085, 0.295, -0.09);
  pitchGroup.add(radarGroup);

  const radarCol = new PartCollector();
  radarCol.addCyl('gunmetal', 0.028, 0.034, 0.07, 12, { pos: [0, 0.025, 0] });
  radarCol.addBox('armorLight', 0.24, 0.056, 0.052, { pos: [0, 0.082, 0], bevel: 0.008, uvScale: 4.0 });
  radarCol.addBox('titanium', 0.20, 0.024, 0.014, { pos: [0, 0.082, 0.028], bevel: 0.002 });
  radarCol.addBox('emissiveRed', 0.024, 0.024, 0.024, { pos: [0, 0.122, 0], bevel: 0.003 });
  radarCol.buildInto(radarGroup, materials, { castShadow: false, receiveShadow, namePrefix: 'turret_radar' });

  // 弹链箱与武器舱侧面战术铭牌（优先复用 heroMaterials 共享材质，省纹理与材质切换）
  let ownedAmmoTex = null;
  let ownedAmmoMat = null;
  let ammoBoxMat = materials.turretAmmo;
  if (!ammoBoxMat) {
    ownedAmmoTex = createStencilDecalTexture({
      width: 384,
      height: 160,
      bg: '#18212b',
      border: '#ff8c24',
      accent: '#ff2a48',
      kicker: 'BASTION MK-III // AUTO-LOCK',
      title: '6.8MM · 400',
      sub: 'HIGH-VELOCITY PULSE BELT',
      showHazardBar: true,
    });
    ownedAmmoMat = new THREE.MeshStandardMaterial({
      map: ownedAmmoTex,
      roughnessMap: materials.armorSlate.roughnessMap,
      normalMap: materials.armorSlate.normalMap,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: ownedAmmoTex,
      emissiveIntensity: 0.22,
      roughness: 0.56,
      metalness: 0.34,
    });
    ammoBoxMat = ownedAmmoMat;
  }
  const ammoPlaqueGeo = new THREE.PlaneGeometry(0.18, 0.075);
  ammoPlaqueGeo.rotateY(Math.PI * 0.5);
  ammoPlaqueGeo.translate(0.354, -0.038, 0.01);

  const sidePlaqueGeo = new THREE.PlaneGeometry(0.22, 0.088);
  sidePlaqueGeo.rotateY(-Math.PI * 0.5);
  sidePlaqueGeo.translate(-0.197, 0.005, -0.03);
  pitchGroup.add(new THREE.Mesh(mergeNormalizedGeometries([ammoPlaqueGeo, sidePlaqueGeo]), ammoBoxMat));

  // 红色锁定预警激光细线（纤细锐利）
  const lockLaserMat = createLaserBeamMaterial(0xff1634, 0.80);
  const lockLaserGeo = new THREE.CylinderGeometry(0.0044, 0.0028, 4.2, 8, 1, true);
  lockLaserGeo.rotateX(Math.PI * 0.5);
  lockLaserGeo.translate(0, 0, 2.1);
  const lockLaser = new THREE.Mesh(lockLaserGeo, lockLaserMat);
  lockLaser.position.set(0.012, 0.218, 0.214);
  pitchGroup.add(lockLaser);

  // 预留双枪口挂点（阶段 3 交替枪口闪光）
  const muzzleLeft = new THREE.Object3D();
  muzzleLeft.name = 'muzzleLeft';
  muzzleLeft.position.set(-0.096, 0.012, 0.985);
  pitchGroup.add(muzzleLeft);

  const muzzleRight = new THREE.Object3D();
  muzzleRight.name = 'muzzleRight';
  muzzleRight.position.set(0.096, 0.012, 0.985);
  pitchGroup.add(muzzleRight);

  let hitShake = 0.0;
  let externalAim = false;
  let targetYaw = 0.0;
  let targetPitch = -0.04;
  let warningCharge = 0.0;
  let destroyed = false;

  function triggerHitImpulse(strength = 1.0) {
    hitShake = Math.min(1.0, Math.max(hitShake, strength));
  }

  function setAimOverride(yawRad, pitchRad) {
    externalAim = true;
    targetYaw = yawRad;
    targetPitch = Math.max(-0.55, Math.min(0.45, pitchRad));
  }

  function clearAimOverride() {
    externalAim = false;
  }

  function setWarningCharge(level, beamLength = 4.2) {
    warningCharge = Math.max(0, Math.min(1, level));
    lockLaserMat.uniforms.uCharge.value = warningCharge;
    lockLaser.visible = !destroyed;
    const widthScale = 1.0 + warningCharge * 0.36;
    const lenScale = Math.max(0.35, Math.min(8.5, beamLength / 4.2));
    lockLaser.scale.set(widthScale, widthScale, lenScale);
  }

  function setDestroyed(flag) {
    destroyed = Boolean(flag);
    lockLaser.visible = !destroyed;
    if (destroyed) {
      warningCharge = 0;
      lockLaserMat.uniforms.uCharge.value = 0;
    }
  }

  function update(dt, elapsed) {
    if (hitShake > 0) {
      hitShake = Math.max(0, hitShake - dt * 6.8);
    }

    if (destroyed) {
      pitchGroup.rotation.x += (0.48 - pitchGroup.rotation.x) * Math.min(1, dt * 6.0);
      return;
    }

    const shakeYaw = Math.sin(elapsed * 92.0) * hitShake * 0.042;
    const shakePitch = Math.cos(elapsed * 78.0) * hitShake * 0.036;

    if (externalAim) {
      yawGroup.rotation.y = targetYaw + shakeYaw;
      pitchGroup.rotation.x = targetPitch + shakePitch;
    } else {
      yawGroup.rotation.y = Math.sin(elapsed * 0.55) * 0.28 + shakeYaw;
      pitchGroup.rotation.x = -0.04 + Math.sin(elapsed * 0.85) * 0.045 + shakePitch;
    }
    radarGroup.rotation.y += dt * (1.9 + warningCharge * 4.5);
  }

  return {
    group: root,
    baseGroup,
    yawGroup,
    pitchGroup,
    radarGroup,
    muzzleLeft,
    muzzleRight,
    lockLaser,
    triggerHitImpulse,
    setAimOverride,
    clearAimOverride,
    setWarningCharge,
    setDestroyed,
    update,
    dispose() {
      ownedAmmoTex?.dispose();
      ownedAmmoMat?.dispose();
      lockLaserGeo.dispose();
      lockLaserMat.dispose();
    },
  };
}
