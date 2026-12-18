import * as THREE from 'three';
import {
  PartCollector,
  createCableTube,
  createExtrudedProfile,
  createLathePart,
  createStencilDecalTexture,
  mergeNormalizedGeometries,
} from './asset-kit.js';

/**
 * 辅助：将 2D 侧视轮廓 (fwd -> -Z, up -> +Y) 沿 X 轴挤出成形
 */
function createSideProfile(ptsFwdUp, widthX, opts = {}) {
  const g = createExtrudedProfile(ptsFwdUp, widthX, {
    bevel: opts.bevel ?? 0.004,
    bevelSegments: opts.bevelSegments ?? 2,
    holes: opts.holes ?? [],
    uvScale: opts.uvScale ?? 4.5,
    centerZ: true,
  });
  // R_y(+PI/2): x' = z, z' = -x -> 2D X (fwd) 映射到 -Z，2D Y (up) 映射到 +Y，挤出深度映射到 X
  g.rotateY(Math.PI * 0.5);
  return g;
}

/**
 * Canvas 2D 微型数字弹药计数器 OLED 纹理（支持阶段 3 实时刷新弹药数）
 */
function createAmmoCounterDisplay() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  function draw(current = 32, max = 32) {
    const ratio = Math.max(0, Math.min(1, current / Math.max(1, max)));
    const low = ratio <= 0.25;
    const primary = low ? '#ff3a54' : '#00ecff';
    const glow = low ? '#ff6c80' : '#7ef6ff';

    ctx.fillStyle = '#040a12';
    ctx.fillRect(0, 0, 256, 128);

    // 微弱扫描线
    ctx.fillStyle = 'rgba(0, 236, 255, 0.05)';
    for (let y = 0; y < 128; y += 4) {
      ctx.fillRect(0, y, 256, 1);
    }

    // 外边框
    ctx.strokeStyle = primary;
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 120);

    // 顶部状态栏
    ctx.font = '700 16px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = '#7db2cc';
    ctx.textAlign = 'left';
    ctx.fillText('NX-77 // PULSE', 14, 25);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff9830';
    ctx.fillText('AUTO', 242, 25);

    // 主弹药数字 "32 / 32"
    ctx.textAlign = 'center';
    ctx.font = '700 54px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = primary;
    const label = `${String(current).padStart(2, '0')} / ${String(max).padStart(2, '0')}`;
    ctx.fillText(label, 128, 79);

    ctx.strokeStyle = glow;
    ctx.lineWidth = 1.2;
    ctx.strokeText(label, 128, 79);

    // 底部充能格条
    const segments = 16;
    const litSegments = Math.round(ratio * segments);
    const barX = 14;
    const barY = 96;
    const segW = 11;
    const gap = 3.5;
    for (let i = 0; i < segments; i++) {
      ctx.fillStyle = i < litSegments ? (i < 4 ? '#ff8c24' : primary) : 'rgba(255,255,255,0.12)';
      ctx.fillRect(barX + i * (segW + gap), barY, segW, 18);
    }

    tex.needsUpdate = true;
  }

  draw(32, 32);

  return {
    texture: tex,
    setAmmo: draw,
    dispose() {
      tex.dispose();
    },
  };
}

/**
 * Canvas 2D 全息反射瞄具镜片贴图（高分辨率 512px 100% 无框通透镜片 + 锐利开放式战术准星）
 */
function createHoloReticleTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // 镜片视区 100% 晶体级透明（无矩形边框溢光、无发白蒙层），完全不遮挡远距目标与弱点！
  const c = size / 2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(32, 246, 255, 0.90)';
  ctx.shadowColor = '#00e8ff';
  ctx.shadowBlur = 6;
  ctx.lineWidth = 2.8;

  // 四段大口径开放式弧形瞄准环（宽阔无遮挡中心视野）
  const arcs = [
    [0.26, 1.31],
    [1.83, 2.88],
    [3.40, 4.45],
    [4.97, 6.02],
  ];
  for (const [a0, a1] of arcs) {
    ctx.beginPath();
    ctx.arc(c, c, 98, a0, a1);
    ctx.stroke();
  }

  // 外侧纤细水平/垂直引导刻度
  ctx.lineWidth = 2.6;
  const ticks = [
    [c - 150, c, c - 110, c],
    [c + 110, c, c + 150, c],
    [c, c - 136, c, c - 110],
    [c, c + 110, c, c + 148],
  ];
  for (const [x0, y0, x1, y1] of ticks) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // 下方微细测距副点
  ctx.fillStyle = 'rgba(255, 76, 138, 0.90)';
  ctx.shadowColor = '#ff2a85';
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.arc(c, c + 46, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // 中心外青光晕 + 锐利纯白针尖焦点（亮暗背景下都清晰锁定弱点）
  ctx.fillStyle = 'rgba(0, 240, 255, 0.72)';
  ctx.shadowColor = '#00f2ff';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(c, c, 5.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.arc(c, c, 3.0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 构建第一人称脉冲步枪 NX-77 "NEON ECHO"（总长约 0.80m，枪口朝 -Z，顶部朝 +Y）
 * 严格预留：muzzlePoint / ejectPort / boltGroup / magazineGroup / ammoDisplay
 */
export function createPulseRifle(materials, options = {}) {
  const { castShadow = true, receiveShadow = true } = options;

  const root = new THREE.Group();
  root.name = 'PulseRifle_NX77';

  // 核心结构子组（为阶段 3 后坐力/枪口闪光/抛壳/换弹预留标准挂点）
  const receiverGroup = new THREE.Group();
  receiverGroup.name = 'receiverGroup';
  root.add(receiverGroup);

  const boltGroup = new THREE.Group();
  boltGroup.name = 'boltGroup';
  root.add(boltGroup);

  const magazineGroup = new THREE.Group();
  magazineGroup.name = 'magazineGroup';
  magazineGroup.position.set(0, -0.056, -0.088);
  root.add(magazineGroup);

  const opticGroup = new THREE.Group();
  opticGroup.name = 'opticGroup';
  opticGroup.position.set(0, 0.068, -0.032);
  root.add(opticGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'muzzlePoint';
  muzzlePoint.position.set(0, 0.022, -0.535);
  root.add(muzzlePoint);

  const ejectPort = new THREE.Object3D();
  ejectPort.name = 'ejectPort';
  ejectPort.position.set(0.029, 0.030, -0.072);
  root.add(ejectPort);

  const bodyCol = new PartCollector();

  // =========================================================================
  // 1. 分体式机匣主体（上机匣 + 下机匣 + 倾斜弹匣井 + 护弓 + 两侧装甲片）
  // =========================================================================
  const upperReceiverGeo = createSideProfile(
    [
      [-0.145, 0.002],
      [0.165, 0.002],
      [0.178, 0.020],
      [0.178, 0.054],
      [0.155, 0.060],
      [-0.130, 0.060],
      [-0.152, 0.044],
      [-0.152, 0.012],
    ],
    0.050,
    { bevel: 0.0045 }
  );
  bodyCol.add('gunmetal', upperReceiverGeo);

  // 下机匣及外扩弹匣井
  const lowerReceiverGeo = createSideProfile(
    [
      [-0.118, -0.028],
      [-0.015, -0.028],
      [0.015, -0.046],
      [0.048, -0.064],
      [0.128, -0.060],
      [0.145, -0.024],
      [0.155, 0.004],
      [-0.135, 0.004],
    ],
    0.046,
    { bevel: 0.004 }
  );
  bodyCol.add('gunmetal', lowerReceiverGeo);

  // 弹匣井底部扩口防撞裙（浅钛灰对比层）
  bodyCol.addBox('armorSlate', 0.054, 0.016, 0.092, {
    pos: [0, -0.058, -0.088],
    rot: [0.06, 0, 0],
    bevel: 0.003,
    uvScale: 5.0,
  });

  // 机匣左右侧外挂立体装甲颊板（打破平板轮廓，增加层次）
  const cheekPlatePts = [
    [-0.115, 0.006],
    [0.142, 0.006],
    [0.156, 0.024],
    [0.142, 0.046],
    [-0.102, 0.046],
    [-0.122, 0.026],
  ];
  bodyCol.add('armorLight', createSideProfile(cheekPlatePts, 0.011, { bevel: 0.0028 }), {
    pos: [-0.026, 0, 0],
  });
  // 右侧装甲板预留抛壳窗开口（分成前后两段，暴露抛壳口深腔与枪栓！）
  const rightCheekRear = createSideProfile(
    [
      [-0.115, 0.006],
      [0.025, 0.006],
      [0.032, 0.024],
      [0.020, 0.046],
      [-0.102, 0.046],
      [-0.122, 0.026],
    ],
    0.011,
    { bevel: 0.0025 }
  );
  bodyCol.add('armorLight', rightCheekRear, { pos: [0.026, 0, 0] });

  const rightCheekFront = createSideProfile(
    [
      [0.112, 0.006],
      [0.146, 0.006],
      [0.156, 0.024],
      [0.144, 0.046],
      [0.112, 0.046],
    ],
    0.011,
    { bevel: 0.0025 }
  );
  bodyCol.add('armorLight', rightCheekFront, { pos: [0.026, 0, 0] });

  // 抛壳窗深腔底板 + 斜角防抛壳偏转块
  bodyCol.addBox('polymerDark', 0.006, 0.026, 0.082, { pos: [0.023, 0.028, -0.072], bevel: 0.001 });
  bodyCol.addBox('gunmetal', 0.014, 0.022, 0.016, {
    pos: [0.031, 0.029, -0.026],
    rot: [0, 0.35, 0],
    bevel: 0.002,
  });

  // 两侧精密脉冲电容发光导槽（细长克制，点亮暗部边缘）
  bodyCol.addBox('emissiveCyan', 0.003, 0.0045, 0.145, { pos: [-0.032, 0.049, -0.068], bevel: 0.0005 });
  bodyCol.addBox('emissiveCyan', 0.003, 0.0045, 0.095, { pos: [0.032, 0.049, 0.042], bevel: 0.0005 });

  // 机匣两侧沉头钛银六角螺栓与分解销钉
  const boltCoords = [
    [-0.032, 0.016, 0.085],
    [-0.032, 0.016, -0.118],
    [-0.032, 0.040, -0.118],
    [-0.032, -0.014, -0.018],
    [-0.032, -0.014, -0.118],
    [0.032, 0.016, 0.085],
    [0.032, 0.016, -0.122],
    [0.032, -0.014, -0.018],
    [0.032, -0.014, -0.118],
  ];
  for (const [bx, by, bz] of boltCoords) {
    bodyCol.addCyl('titanium', 0.0042, 0.0042, 0.006, 6, {
      pos: [bx, by, bz],
      rot: [0, 0, Math.PI * 0.5],
      uvScale: 8.0,
    });
  }

  // 快慢机（保险/连发拨片 + 安全橙色标识点）
  bodyCol.addBox('titanium', 0.008, 0.009, 0.022, { pos: [-0.028, -0.012, 0.046], rot: [0.35, 0, 0], bevel: 0.0015 });
  bodyCol.addBox('accentOrange', 0.005, 0.006, 0.006, { pos: [-0.027, -0.002, 0.056], bevel: 0.001 });
  bodyCol.addBox('emissiveAmber', 0.004, 0.004, 0.004, { pos: [-0.032, 0.039, 0.084], bevel: 0.0005 });

  // =========================================================================
  // 2. 镂空散热护木（M-LOK 侧向散热窗 + 内部紫铜感应线圈 + 防滑护片）
  // =========================================================================
  // 护木上下龙骨
  bodyCol.addBox('armorSlate', 0.048, 0.020, 0.235, { pos: [0, 0.046, -0.285], bevel: 0.004, uvScale: 4.5 });
  bodyCol.addBox('gunmetal', 0.044, 0.018, 0.228, { pos: [0, -0.014, -0.282], bevel: 0.004, uvScale: 4.5 });

  // 带 4 格真实斜向镂空散热孔的护木侧甲
  const handguardHoles = [];
  for (let i = 0; i < 4; i++) {
    const f0 = 0.190 + i * 0.046;
    handguardHoles.push([
      [f0, 0.004],
      [f0 + 0.028, 0.004],
      [f0 + 0.036, 0.034],
      [f0 + 0.008, 0.034],
    ]);
  }
  const shroudSidePts = [
    [0.165, -0.014],
    [0.398, -0.008],
    [0.412, 0.012],
    [0.398, 0.046],
    [0.165, 0.048],
  ];
  for (const side of [-1, 1]) {
    bodyCol.add(
      'armorSlate',
      createSideProfile(shroudSidePts, 0.009, { bevel: 0.0022, holes: handguardHoles, uvScale: 5.0 }),
      { pos: [side * 0.026, 0, 0] }
    );
    // 护木斜切浅灰前护翼
    bodyCol.addBox('armorLight', 0.008, 0.015, 0.145, {
      pos: [side * 0.030, 0.039, -0.268],
      rot: [0, 0, side * -0.42],
      bevel: 0.002,
      uvScale: 5.5,
    });
    // 护木下方防滑握持纹路（6 道聚合物凸肋）
    for (let r = 0; r < 6; r++) {
      bodyCol.addBox('polymerDark', 0.007, 0.018, 0.012, {
        pos: [side * 0.027, -0.004, -0.205 - r * 0.022],
        bevel: 0.0015,
        uvScale: 8.0,
      });
    }
  }

  // 护木内部紫铜电磁脉冲感应线圈 + 内嵌脉冲能量导轨（透过散热孔隐约闪耀！）
  for (let c = 0; c < 6; c++) {
    const cz = -0.195 - c * 0.034;
    bodyCol.addCyl('copperCoil', 0.0175, 0.0175, 0.012, 16, {
      pos: [0, 0.022, cz],
      rot: [Math.PI * 0.5, 0, 0],
      uvScale: 7.0,
    });
  }
  bodyCol.addCyl('emissiveCyan', 0.0065, 0.0065, 0.21, 10, {
    pos: [0, 0.022, -0.282],
    rot: [Math.PI * 0.5, 0, 0],
  });

  // 前端护木封口环箍 + 枪背带扣环
  bodyCol.addBox('gunmetal', 0.056, 0.062, 0.016, { pos: [0, 0.018, -0.402], bevel: 0.003, uvScale: 5.0 });
  bodyCol.addCyl('titanium', 0.007, 0.007, 0.012, 12, {
    pos: [-0.033, 0.012, -0.388],
    rot: [0, 0, Math.PI * 0.5],
  });

  // =========================================================================
  // 3. 皮卡汀尼战术导轨（顶部全长 T 型基座 + 22 颗独立倒角导轨齿 + 底部短轨）
  // =========================================================================
  bodyCol.addBox('gunmetal', 0.022, 0.009, 0.515, { pos: [0, 0.062, -0.135], bevel: 0.002, uvScale: 5.5 });
  for (let i = 0; i < 22; i++) {
    const tz = 0.105 - i * 0.0225;
    bodyCol.addBox(i % 2 === 0 ? 'gunmetal' : 'titanium', 0.026, 0.0055, 0.0115, {
      pos: [0, 0.0675, tz],
      bevel: 0.0012,
      uvScale: 7.0,
    });
  }
  // 底部战术导轨（挂接手电/激光模块）
  bodyCol.addBox('gunmetal', 0.020, 0.007, 0.165, { pos: [0, -0.026, -0.295], bevel: 0.0015, uvScale: 6.0 });
  for (let i = 0; i < 7; i++) {
    bodyCol.addBox('titanium', 0.024, 0.004, 0.011, {
      pos: [0, -0.030, -0.228 - i * 0.022],
      bevel: 0.001,
    });
  }

  // 折叠收平式备用机械前准星（低矮卧倒于护木前端，开镜 ADS 时绝不遮挡全息视窗下沿）
  bodyCol.addBox('gunmetal', 0.022, 0.008, 0.028, { pos: [0, 0.072, -0.382], bevel: 0.0018 });
  bodyCol.addBox('titanium', 0.016, 0.0045, 0.016, { pos: [0, 0.077, -0.378], bevel: 0.001 });
  bodyCol.addBox('emissiveCyan', 0.0025, 0.003, 0.004, { pos: [0, 0.0785, -0.384], bevel: 0.0004 });

  // =========================================================================
  // 4. 精密车削重型枪管 + 下方导气管 + 多腔侧向制退器
  // =========================================================================
  const barrelProfile = [
    [0.0135, 0.0],
    [0.0135, 0.045],
    [0.0112, 0.052],
    [0.0112, 0.102],
    [0.0145, 0.106],
    [0.0145, 0.118],
    [0.0102, 0.122],
    [0.0102, 0.145],
  ];
  const barrelGeo = createLathePart(barrelProfile, 18, 6.0);
  barrelGeo.rotateX(-Math.PI * 0.5); // 使 +Y 指向 -Z
  bodyCol.add('gunmetal', barrelGeo, { pos: [0, 0.022, -0.345] });

  // 枪管中段钛银导气箍与下方并行导气杆
  bodyCol.addCyl('titanium', 0.0055, 0.0055, 0.16, 12, {
    pos: [0, 0.001, -0.395],
    rot: [Math.PI * 0.5, 0, 0],
  });
  bodyCol.addBox('armorSlate', 0.028, 0.036, 0.022, { pos: [0, 0.012, -0.435], bevel: 0.003 });

  // 多腔室制退器/补偿器（顶部与双侧泄气隔板）
  bodyCol.addBox('gunmetal', 0.025, 0.026, 0.068, { pos: [0, 0.022, -0.496], bevel: 0.004, uvScale: 6.5 });
  // 3 层机械泄气挡板（营造硬核消焰制退轮廓）
  for (let b = 0; b < 3; b++) {
    const bz = -0.474 - b * 0.020;
    bodyCol.addBox('titanium', 0.032, 0.030, 0.007, {
      pos: [0, 0.022, bz],
      bevel: 0.0016,
      uvScale: 7.5,
    });
  }
  // 枪口深孔内膛与钛银冠口环
  bodyCol.addCyl('polymerDark', 0.0075, 0.0075, 0.014, 14, {
    pos: [0, 0.022, -0.526],
    rot: [Math.PI * 0.5, 0, 0],
  });
  bodyCol.addCyl('copperCoil', 0.0125, 0.0135, 0.010, 16, {
    pos: [0, 0.022, -0.460],
    rot: [Math.PI * 0.5, 0, 0],
  });

  // =========================================================================
  // 5. 下挂战术手电 / 红点激光模块（PEQ/LAM 复合战术组件 + 弯曲压控线缆）
  // =========================================================================
  // 导轨夹具底座
  bodyCol.addBox('gunmetal', 0.032, 0.014, 0.088, { pos: [0, -0.038, -0.305], bevel: 0.0025 });
  // 主战术手电筒身（居中偏左）
  bodyCol.addCyl('armorSlate', 0.0145, 0.0135, 0.098, 16, {
    pos: [-0.006, -0.056, -0.312],
    rot: [Math.PI * 0.5, 0, 0],
    uvScale: 6.0,
  });
  // 手电前端锯齿破窗钛银压环 + 发光反射灯杯
  bodyCol.addCyl('titanium', 0.0165, 0.0155, 0.018, 14, {
    pos: [-0.006, -0.056, -0.365],
    rot: [Math.PI * 0.5, 0, 0],
  });
  bodyCol.addCyl('emissiveWarmWhite', 0.0115, 0.008, 0.006, 14, {
    pos: [-0.006, -0.056, -0.373],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // 右侧并列激光指示模块 + 红色激光发射孔
  bodyCol.addBox('gunmetal', 0.016, 0.020, 0.078, { pos: [0.014, -0.053, -0.304], bevel: 0.0025 });
  bodyCol.addCyl('titanium', 0.0065, 0.0065, 0.014, 12, {
    pos: [0.014, -0.053, -0.346],
    rot: [Math.PI * 0.5, 0, 0],
  });
  bodyCol.addCyl('emissiveRed', 0.0038, 0.0038, 0.004, 10, {
    pos: [0.014, -0.053, -0.353],
    rot: [Math.PI * 0.5, 0, 0],
  });
  // 压力开关柔性线缆（从模块尾部绕回护木左侧）
  bodyCol.add(
    'polymerDark',
    createCableTube(
      [
        [-0.010, -0.054, -0.262],
        [-0.028, -0.044, -0.244],
        [-0.034, -0.018, -0.238],
        [-0.030, 0.002, -0.245],
      ],
      0.0032,
      12,
      6
    )
  );

  // =========================================================================
  // 6. 人体工学握把 + 镂空护弓 + 扳机 + 骨架化战术可调枪托
  // =========================================================================
  // 护弓（带真实手指空间）
  bodyCol.addBox('gunmetal', 0.012, 0.006, 0.068, { pos: [0, -0.060, -0.006], bevel: 0.0015 });
  bodyCol.addBox('gunmetal', 0.012, 0.032, 0.007, { pos: [0, -0.045, -0.037], rot: [-0.24, 0, 0], bevel: 0.0015 });
  // 弯曲钛银扳机
  bodyCol.addBox('titanium', 0.005, 0.024, 0.006, { pos: [0, -0.040, -0.002], rot: [-0.28, 0, 0], bevel: 0.001 });

  // 倾斜战术手枪握把（多段收腰轮廓 + 防滑横纹 + 底部封盖）
  const gripGeo = createSideProfile(
    [
      [-0.035, -0.024],
      [-0.006, -0.024],
      [-0.030, -0.128],
      [-0.078, -0.122],
      [-0.068, -0.055],
      [-0.055, -0.024],
    ],
    0.034,
    { bevel: 0.005, uvScale: 6.0 }
  );
  bodyCol.add('polymerDark', gripGeo);
  // 握把侧饰板与底盖
  bodyCol.addBox('armorSlate', 0.038, 0.012, 0.052, {
    pos: [0, -0.128, 0.054],
    rot: [0.12, 0, 0],
    bevel: 0.0025,
  });
  for (let g = 0; g < 4; g++) {
    bodyCol.addBox('gunmetal', 0.036, 0.005, 0.008, {
      pos: [0, -0.048 - g * 0.018, 0.016 + g * 0.004],
      rot: [0.22, 0, 0],
      bevel: 0.001,
    });
  }

  // 缓冲管与骨架化战术枪托（带真实三角形镂空孔洞）
  bodyCol.addCyl('gunmetal', 0.016, 0.016, 0.145, 16, {
    pos: [0, 0.030, 0.195],
    rot: [Math.PI * 0.5, 0, 0],
    uvScale: 5.0,
  });
  const stockGeo = createSideProfile(
    [
      [-0.140, 0.048],
      [-0.285, 0.048],
      [-0.292, -0.066],
      [-0.256, -0.066],
      [-0.140, 0.006],
    ],
    0.032,
    {
      bevel: 0.004,
      holes: [
        [
          [-0.175, 0.018],
          [-0.262, 0.018],
          [-0.262, -0.040],
        ],
      ],
      uvScale: 5.0,
    }
  );
  bodyCol.add('armorSlate', stockGeo);

  // 枪托贴腮护垫（压暗为防滑碳黑哑光聚合物，彻底消除 FPS 视角右下角灰白亮块！）+ 尾部减震橡胶垫 + 橘色解锁拨片
  bodyCol.addBox('polymerDark', 0.040, 0.018, 0.105, { pos: [0, 0.052, 0.215], bevel: 0.005, uvScale: 5.0 });
  bodyCol.addBox('polymerDark', 0.036, 0.118, 0.018, { pos: [0, -0.009, 0.294], bevel: 0.004, uvScale: 6.0 });
  bodyCol.addBox('accentOrange', 0.014, 0.022, 0.024, { pos: [0, -0.022, 0.215], rot: [0.35, 0, 0], bevel: 0.002 });

  // 微型 OLED 弹药显示器 CNC 防护外壳（左后上肩 33° 外倾，FPS 与 3/4 特写双视角无裁切、无重复清晰可读！）
  const oledPodPos = [-0.045, 0.056, 0.068];
  const oledPodRot = [-0.14, -0.58, 0.06];
  bodyCol.addBox('gunmetal', 0.048, 0.028, 0.013, { pos: oledPodPos, rot: oledPodRot, bevel: 0.0025 });
  // CNC 支撑悬臂连接上机匣左侧
  bodyCol.addBox('titanium', 0.024, 0.011, 0.013, { pos: [-0.032, 0.050, 0.068], rot: [0, -0.25, 0.25], bevel: 0.002 });

  // 左侧前段散热电容槽与双色微状态指示条（替代多余的第二块屏幕）
  bodyCol.addBox('polymerDark', 0.005, 0.016, 0.054, { pos: [-0.032, 0.028, -0.042], bevel: 0.001 });
  bodyCol.addBox('emissiveCyan', 0.003, 0.004, 0.042, { pos: [-0.034, 0.028, -0.042], bevel: 0.0005 });

  // =========================================================================
  // 7. 宽视野全景全息反射瞄具（超薄短筒 CNC 护框 + 大口径通透视窗，ADS 视野宽阔清晰）
  // =========================================================================
  const opticOffset = [0, 0.068, -0.032];
  const opTemp = new PartCollector();
  // 快拆导轨底座 + 侧锁杆
  opTemp.addBox('gunmetal', 0.042, 0.012, 0.094, { pos: [0, 0.006, 0], bevel: 0.0022, uvScale: 6.0 });
  opTemp.addBox('titanium', 0.007, 0.009, 0.030, { pos: [-0.024, 0.006, 0.010], bevel: 0.0014 });
  opTemp.addBox('accentOrange', 0.005, 0.007, 0.009, { pos: [-0.025, 0.006, -0.020], bevel: 0.001 });

  // 超宽全景开放式装甲瞄具护框（极窄 2.6mm 边框 + 22mm 浅筒深，彻底告别隧道遮挡感）
  const hoodOuter = [
    [-0.0308, 0.010],
    [0.0308, 0.010],
    [0.0338, 0.052],
    [0.0248, 0.0638],
    [-0.0248, 0.0638],
    [-0.0338, 0.052],
  ];
  const hoodInner = [
    [-0.0278, 0.0140],
    [0.0278, 0.0140],
    [0.0308, 0.0512],
    [0.0228, 0.0612],
    [-0.0228, 0.0612],
    [-0.0308, 0.0512],
  ];
  opTemp.add(
    'gunmetal',
    createExtrudedProfile(hoodOuter, 0.022, { bevel: 0.0011, holes: [hoodInner], uvScale: 6.0 }),
    { pos: [0, 0, -0.006] }
  );
  // 瞄具顶部极薄钛灰防眩饰条 + 侧加强棱线
  opTemp.addBox('armorLight', 0.044, 0.0024, 0.025, { pos: [0, 0.0652, -0.0065], bevel: 0.0008, uvScale: 6.0 });
  opTemp.addBox('armorSlate', 0.0030, 0.018, 0.020, { pos: [-0.0336, 0.032, -0.006], bevel: 0.0007 });
  opTemp.addBox('armorSlate', 0.0030, 0.018, 0.020, { pos: [0.0336, 0.032, -0.006], bevel: 0.0007 });
  // 风偏/归零钛银旋钮（置于侧面与底座后端，不占视窗空间）
  opTemp.addCyl('titanium', 0.0050, 0.0050, 0.008, 12, {
    pos: [0.035, 0.032, -0.006],
    rot: [0, 0, Math.PI * 0.5],
  });
  opTemp.addCyl('titanium', 0.0048, 0.0048, 0.006, 12, {
    pos: [0.015, 0.013, 0.022],
  });
  opTemp.addBox('emissiveCyan', 0.010, 0.0025, 0.0025, { pos: [-0.015, 0.0135, 0.010], bevel: 0.0004 });

  for (const [bKey, geos] of opTemp.buckets.entries()) {
    for (const g of geos) {
      g.translate(opticOffset[0], opticOffset[1], opticOffset[2]);
      bodyCol.add(bKey, g);
    }
  }
  opTemp.buckets.clear();

  bodyCol.buildInto(receiverGroup, materials, { castShadow, receiveShadow, namePrefix: 'rifle_body' });

  // 合并光学镜片与全息发光准星为单 Draw Call（大口径匹配宽视窗，零倾斜视差畸变）
  const reticleTex = createHoloReticleTexture();
  const reticleMat = new THREE.MeshBasicMaterial({
    map: reticleTex,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const reticleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.043), reticleMat);
  reticleMesh.position.set(0, 0.03775, -0.006);
  opticGroup.add(reticleMesh);

  // =========================================================================
  // 8. 独立分组：枪栓与拉机柄（boltGroup —— 阶段 3 射击往复运动）
  // =========================================================================
  const boltCol = new PartCollector();
  boltCol.addBox('titanium', 0.010, 0.021, 0.074, { pos: [0.026, 0.028, -0.072], bevel: 0.0018, uvScale: 7.0 });
  boltCol.addBox('gunmetal', 0.004, 0.008, 0.036, { pos: [0.030, 0.028, -0.074], bevel: 0.0008 });
  // 左侧折叠战术拉机柄
  boltCol.addBox('titanium', 0.022, 0.009, 0.012, { pos: [-0.037, 0.036, -0.145], bevel: 0.002 });
  boltCol.addBox('polymerDark', 0.014, 0.011, 0.014, { pos: [-0.048, 0.036, -0.145], bevel: 0.0025 });
  boltCol.buildInto(boltGroup, materials, { castShadow, receiveShadow, namePrefix: 'rifle_bolt' });

  // =========================================================================
  // 9. 独立分组：可拆卸式倾斜弹匣（magazineGroup —— 阶段 3 换弹动作）
  // =========================================================================
  const magCol = new PartCollector();
  const magProfile = [
    [-0.032, 0.012],
    [0.034, 0.012],
    [0.052, -0.118],
    [-0.014, -0.126],
  ];
  magCol.add('polymerDark', createSideProfile(magProfile, 0.032, { bevel: 0.0035, uvScale: 6.0 }));
  // 弹匣前后加强钢脊 + 4 道横向抓握防滑肋
  magCol.addBox('gunmetal', 0.035, 0.112, 0.012, { pos: [0, -0.056, -0.040], rot: [0.14, 0, 0], bevel: 0.002 });
  for (let m = 0; m < 4; m++) {
    magCol.addBox('armorSlate', 0.036, 0.007, 0.052, {
      pos: [0, -0.028 - m * 0.022, -0.012 - m * 0.0032],
      rot: [0.14, 0, 0],
      bevel: 0.0014,
    });
  }
  // 弹匣两侧脉冲充能观察窗（微发光青色格条）
  for (const side of [-1, 1]) {
    magCol.addBox('emissiveCyan', 0.003, 0.058, 0.008, {
      pos: [side * 0.017, -0.062, -0.020],
      rot: [0.14, 0, 0],
      bevel: 0.0004,
    });
  }
  // 加厚防摔金属底盖 + 安全橙战术拉环
  magCol.addBox('titanium', 0.038, 0.016, 0.072, { pos: [0, -0.124, -0.020], rot: [0.12, 0, 0], bevel: 0.003 });
  magCol.addBox('accentOrange', 0.024, 0.009, 0.016, { pos: [0, -0.132, 0.008], bevel: 0.0015 });
  magCol.buildInto(magazineGroup, materials, { castShadow, receiveShadow, namePrefix: 'rifle_mag' });

  // =========================================================================
  // 10. Canvas 2D 微型发光数字弹药计数器屏幕 + 机匣侧面战术编号涂装贴花
  // =========================================================================
  const ammoDisplay = createAmmoCounterDisplay();
  const oledMat = new THREE.MeshStandardMaterial({
    map: ammoDisplay.texture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: ammoDisplay.texture,
    emissiveIntensity: 1.35,
    roughness: 0.22,
    metalness: 0.1,
  });
  const oledBackGeo = new THREE.PlaneGeometry(0.042, 0.022);
  oledBackGeo.translate(0, 0, 0.0072);
  const oledPodMat4 = new THREE.Matrix4().compose(
    new THREE.Vector3(...oledPodPos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...oledPodRot, 'XYZ')),
    new THREE.Vector3(1, 1, 1)
  );
  oledBackGeo.applyMatrix4(oledPodMat4);
  receiverGroup.add(new THREE.Mesh(oledBackGeo, oledMat));

  // 机匣两侧工业战术编号涂装贴花（合并双侧贴片为 1 Draw Call）
  const stencilTex = createStencilDecalTexture({
    width: 512,
    height: 144,
    bg: '#1c242e',
    border: '#00d8f0',
    accent: '#ff8c24',
    kicker: 'KINETIC-PULSE // NEON ECHO',
    title: 'NX-77 ECHO',
    sub: 'CAL 6.8MM HV · SN-0419-A',
    showHazardBar: true,
  });
  const stencilMat = new THREE.MeshStandardMaterial({
    map: stencilTex,
    roughnessMap: materials.armorLight.roughnessMap,
    normalMap: materials.armorLight.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    emissive: new THREE.Color(0x64d6ff),
    emissiveMap: stencilTex,
    emissiveIntensity: 0.24,
    roughness: 0.52,
    metalness: 0.35,
  });
  const stencilLeftGeo = new THREE.PlaneGeometry(0.118, 0.032);
  stencilLeftGeo.rotateY(-Math.PI * 0.5);
  stencilLeftGeo.translate(-0.0323, 0.024, 0.056);

  const stencilRightGeo = new THREE.PlaneGeometry(0.088, 0.024);
  stencilRightGeo.rotateY(Math.PI * 0.5);
  stencilRightGeo.translate(0.0323, 0.024, 0.062);
  receiverGroup.add(new THREE.Mesh(mergeNormalizedGeometries([stencilLeftGeo, stencilRightGeo]), stencilMat));

  function update(dt, elapsed) {
    // 瞄具全息准星极其细微的稳定呼吸（保持可读，不闪烁）
    reticleMat.opacity = 0.88 + 0.10 * Math.sin(elapsed * 4.5);
  }

  return {
    group: root,
    receiverGroup,
    opticGroup,
    boltGroup,
    magazineGroup,
    muzzlePoint,
    ejectPort,
    ammoDisplay,
    setAmmo: ammoDisplay.setAmmo,
    update,
    dispose() {
      ammoDisplay.dispose();
      reticleTex.dispose();
      stencilTex.dispose();
    },
  };
}
