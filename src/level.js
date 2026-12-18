import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSteamPlumeMaterial, wetShaderUniforms } from './shaders.js';

function scaleUV(geo, su, sv = su) {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  uv.needsUpdate = true;
  return geo;
}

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
  if (!transforms.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < transforms.length; i += 1) {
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
 * 将 3 块扩建战区巨型中英文灯牌合批渲染至单张 1024×1024 图集（仅 1 Draw Call + 1 纹理！）
 */
function createDistrictSignAtlasTexture(signList) {
  const w = 1024;
  const slotH = 340;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#070f1a';
  ctx.fillRect(0, 0, w, h);

  signList.forEach((s, idx) => {
    const oy = idx * slotH;
    ctx.save();
    ctx.translate(0, oy);
    ctx.fillStyle = s.bg || '#070f1a';
    ctx.fillRect(0, 0, w, slotH);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let y = 0; y < slotH; y += 8) {
      ctx.fillRect(0, y, w, 2);
    }

    ctx.strokeStyle = s.primary;
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, w - 28, slotH - 28);
    ctx.strokeStyle = s.secondary;
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, w - 56, slotH - 56);

    ctx.fillStyle = s.secondary;
    ctx.fillRect(46, 44, 16, slotH - 88);

    ctx.textBaseline = 'middle';
    ctx.font = '700 26px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = s.secondary;
    ctx.fillText(s.kicker, 88, 72);

    ctx.save();
    ctx.shadowColor = s.primary;
    ctx.shadowBlur = 18;
    ctx.font = '900 116px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = '#f2fbff';
    ctx.fillText(s.zh, 84, 174);
    ctx.restore();

    ctx.font = '700 42px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = s.primary;
    ctx.fillText(s.en, 88, 272);
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 信号干扰塔冲天脉冲光柱着色器（裸 ShaderMaterial 仅用于全息能量柱，符合铁律 #3）
 */
function createJammerBeaconMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColorA: { value: new THREE.Color(0xff6e18) },
      uColorB: { value: new THREE.Color(0xff1e78) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        #else
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
        #endif
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;

      void main() {
        if (uIntensity <= 0.01) discard;
        float center = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float core = pow(center, 1.65);
        float verticalFade = smoothstep(0.0, 0.07, vUv.y) * pow(1.0 - vUv.y, 1.25);
        float pulseUp = smoothstep(0.68, 0.99, sin(vUv.y * 28.0 - uTime * 5.4));
        float fineScan = 0.78 + 0.22 * sin(vUv.y * 95.0 - uTime * 9.0);
        float shimmer = 0.86 + 0.14 * sin(uTime * 3.6 + vUv.x * 12.56);

        vec3 col = mix(uColorA, uColorB, clamp(vUv.y * 0.7 + pulseUp * 0.45, 0.0, 1.0));
        col = mix(col, vec3(1.9, 1.45, 1.1), core * pulseUp * 0.55);

        float alpha = (core * 0.62 + pulseUp * 0.34) * verticalFade * fineScan * shimmer * uIntensity * 0.62;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * (1.2 + pulseUp * 0.75) * uIntensity, clamp(alpha, 0.0, 0.85));
      }
    `,
  });
}

/**
 * 构建阶段 4 紧凑高密度 56m × 56m 立体天台战区 + 可行走钢格栅高台/斜坡 + 稳固物理碰撞
 */
export function createExpandedLevel(stage1) {
  const { scene, materials, addPointLight } = stage1;
  const {
    matAsphaltSample,
    matBrushedSteel,
    matPaintedMetal,
    matCorrugated,
    matDarkTrim,
    matHazardYellow,
    beaconMatCyan,
    beaconMatAmber,
    beaconMatMagenta,
  } = materials;

  const levelRoot = new THREE.Group();
  levelRoot.name = 'Stage4_ExpandedRooftopLevel';
  scene.add(levelRoot);

  // =========================================================================
  // 1. 权威碰撞体表（AABB 掩体 + 可行走高台/斜坡支撑面）
  // =========================================================================
  const ARENA_BOUNDS = {
    minX: -27.2,
    maxX: 27.2,
    minZ: -29.2,
    maxZ: 25.2,
  };

  const solidBoxes = [];
  const walkableSurfaces = [];

  function addSolidBox(cx, cy, cz, sx, sy, sz, tag = 'cover') {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    solidBoxes.push({
      minX: cx - hx,
      maxX: cx + hx,
      minY: cy - hy,
      maxY: cy + hy,
      minZ: cz - hz,
      maxZ: cz + hz,
      tag,
    });
  }

  function addWalkableDeck(minX, maxX, minZ, maxZ, y, isMetal = true) {
    walkableSurfaces.push({
      type: 'deck',
      minX,
      maxX,
      minZ,
      maxZ,
      y,
      isMetal,
    });
  }

  function addWalkableRamp({ minX, maxX, minZ, maxZ, axis, startCoord, endCoord, startY, endY, isMetal = true }) {
    walkableSurfaces.push({
      type: 'ramp',
      minX,
      maxX,
      minZ,
      maxZ,
      axis,
      startCoord,
      endCoord,
      startY,
      endY,
      isMetal,
    });
  }

  // 注册 stage1-scene.js 中央保留建筑的精确碰撞盒（保证绝不穿模！）
  addSolidBox(-10.4, 2.1, -4.6, 5.0, 4.4, 8.8, 'penthouse'); // 西侧机械机房
  addSolidBox(-9.4, 2.7, -10.8, 4.5, 5.4, 3.7, 'bulkhead'); // 西北配电塔
  addSolidBox(10.6, 1.6, 0.6, 3.6, 3.2, 5.0, 'kiosk'); // 东观察亭
  addSolidBox(9.4, 1.4, -6.8, 1.5, 2.8, 8.0, 'ac-rack-east'); // 东空调架
  addSolidBox(-7.4, 0.9, -2.35, 1.1, 1.8, 3.8, 'elec-west-core'); // 西配电箱组
  addSolidBox(-7.3, 0.65, 2.15, 1.3, 1.3, 3.6, 'ac-west-core'); // 西南空调机
  addSolidBox(7.8, 0.82, -1.6, 0.95, 1.65, 1.1, 'elec-east-core');
  addSolidBox(2.2, 0.45, -13.8, 11.6, 0.9, 0.75, 'duct-north-core'); // 北停机坪排风矮管
  addSolidBox(4.2, 0.56, -12.6, 1.4, 1.12, 0.95, 'elec-north-core');
  addSolidBox(0.0, 0.85, 21.8, 8.8, 1.7, 2.3, 'testbench-south'); // 移至南侧的 TestBench

  // 合并实例数组（极低 Draw Calls）
  const concreteBoxes = [];
  const darkTrimBoxes = [];
  const brushedSteelBoxes = [];
  const paintedMetalBoxes = [];
  const corrugatedBoxes = [];
  const hazardCyls = [];
  const cyanBeacons = [];
  const amberBeacons = [];
  const magentaBeacons = [];
  const steamSites = [];

  // =========================================================================
  // 2. 56m × 56m 天台四周重型混凝土女儿墙 + 工业安全护栏
  // =========================================================================
  concreteBoxes.push(
    { pos: [0, 0.48, -29.65], scale: [56.0, 0.96, 0.6] },
    { pos: [0, 0.44, 25.65], scale: [56.0, 0.88, 0.6] },
    { pos: [-27.7, 0.48, -2.0], scale: [0.6, 0.96, 55.2] },
    { pos: [27.7, 0.48, -2.0], scale: [0.6, 0.96, 55.2] }
  );

  // 四周金属安全护栏立柱与横杆
  for (let x = -26.5; x <= 26.5; x += 3.3) {
    darkTrimBoxes.push({ pos: [x, 1.32, -29.55], scale: [0.08, 0.92, 0.08] });
    darkTrimBoxes.push({ pos: [x, 1.28, 25.55], scale: [0.08, 0.90, 0.08] });
  }
  for (let z = -28.0; z <= 24.0; z += 3.25) {
    darkTrimBoxes.push({ pos: [-27.6, 1.32, z], scale: [0.08, 0.92, 0.08] });
    darkTrimBoxes.push({ pos: [27.6, 1.32, z], scale: [0.08, 0.92, 0.08] });
  }
  brushedSteelBoxes.push(
    { pos: [0, 1.72, -29.55], scale: [55.2, 0.055, 0.055] },
    { pos: [0, 1.34, -29.55], scale: [55.2, 0.04, 0.04] },
    { pos: [0, 1.68, 25.55], scale: [55.2, 0.055, 0.055] },
    { pos: [-27.6, 1.72, -2.0], scale: [0.055, 0.055, 54.6] },
    { pos: [-27.6, 1.34, -2.0], scale: [0.04, 0.04, 54.6] },
    { pos: [27.6, 1.72, -2.0], scale: [0.055, 0.055, 54.6] },
    { pos: [27.6, 1.34, -2.0], scale: [0.04, 0.04, 54.6] }
  );

  // =========================================================================
  // 3. 区域 B：东侧机电钢格栅高台（Y = 2.60m）与双斜坡立体通道
  // =========================================================================
  const eastDeckY = 2.60;
  // 高台主台面：X ∈ [15.5, 25.5] (w=10), Z ∈ [-14.0, 2.0] (d=16)
  brushedSteelBoxes.push({ pos: [20.5, eastDeckY - 0.14, -6.0], scale: [10.0, 0.28, 16.0] });
  // 高台下侧工字钢边梁与 8 根重型承重钢立柱（下方保持镂空可观感，内芯放机房箱体防卡死）
  darkTrimBoxes.push(
    { pos: [15.6, eastDeckY - 0.34, -6.0], scale: [0.24, 0.24, 15.8] },
    { pos: [25.4, eastDeckY - 0.34, -6.0], scale: [0.24, 0.24, 15.8] },
    { pos: [20.5, eastDeckY - 0.34, 1.9], scale: [9.8, 0.24, 0.24] },
    { pos: [20.5, eastDeckY - 0.34, -13.9], scale: [9.8, 0.24, 0.24] }
  );
  for (const px of [15.8, 20.5, 25.2]) {
    for (const pz of [-13.6, -6.0, 1.6]) {
      darkTrimBoxes.push({ pos: [px, (eastDeckY - 0.28) * 0.5, pz], scale: [0.34, eastDeckY - 0.28, 0.34] });
    }
  }
  // 高台下方机电配电基座箱体（既丰富立面又作可靠实体阻挡，避免玩家钻到台底卡视角）
  corrugatedBoxes.push({ pos: [20.6, 1.18, -6.0], scale: [9.2, 2.36, 14.8] });
  addSolidBox(20.6, 1.18, -6.0, 9.5, 2.36, 15.2, 'east-mezzanine-base');
  addWalkableDeck(15.4, 25.6, -14.1, 2.1, eastDeckY, true);

  // 高台边缘发光导引灯条（远距即可清晰识别可走上去的高台结构）
  amberBeacons.push(
    { pos: [15.48, eastDeckY - 0.04, -5.0], scale: [0.06, 0.08, 10.6] },
    { pos: [20.5, eastDeckY - 0.04, 2.02], scale: [9.6, 0.08, 0.06] }
  );

  // 东高台防护矮栏（在两处斜坡入口留出宽敞缺口！）
  // 西侧边沿护栏仅覆盖 Z ∈ [-9.6, 1.5]（北段 Z ∈ [-13.5, -10.5] 留给西北斜坡）
  for (let z = -9.4; z <= 1.6; z += 2.2) {
    darkTrimBoxes.push({ pos: [15.65, eastDeckY + 0.52, z], scale: [0.07, 1.04, 0.07] });
  }
  brushedSteelBoxes.push(
    { pos: [15.65, eastDeckY + 0.98, -3.9], scale: [0.05, 0.05, 11.2] },
    { pos: [15.65, eastDeckY + 0.54, -3.9], scale: [0.04, 0.04, 11.2] }
  );
  // 东高台西沿低矮半掩体，方便玩家在高台居高临下架枪
  concreteBoxes.push({ pos: [15.9, eastDeckY + 0.45, -4.5], scale: [0.42, 0.9, 5.2] });
  addSolidBox(15.9, eastDeckY + 0.45, -4.5, 0.48, 0.95, 5.2, 'east-platform-parapet');

  // 斜坡 1（南向主登高斜坡）：X ∈ [16.6, 20.6] (w=4.0), Z ∈ [2.0, 9.0] (run=7.0, rise=2.60)
  const ramp1Run = 7.0;
  const ramp1Len = Math.hypot(ramp1Run, eastDeckY);
  const ramp1Pitch = Math.atan2(eastDeckY, ramp1Run); // ~0.355 rad (~20.4°)
  brushedSteelBoxes.push({
    pos: [18.6, eastDeckY * 0.5 - 0.09, 5.5],
    rot: [ramp1Pitch, 0, 0],
    scale: [4.0, 0.18, ramp1Len],
  });
  // 斜坡两侧扶手与青色导引光条
  for (const sx of [16.65, 20.55]) {
    darkTrimBoxes.push({
      pos: [sx, eastDeckY * 0.5 + 0.55, 5.5],
      rot: [ramp1Pitch, 0, 0],
      scale: [0.08, 0.10, ramp1Len],
    });
    cyanBeacons.push({
      pos: [sx, eastDeckY * 0.5 + 0.06, 5.5],
      rot: [ramp1Pitch, 0, 0],
      scale: [0.05, 0.06, ramp1Len * 0.96],
    });
  }
  addWalkableRamp({
    minX: 16.5,
    maxX: 20.7,
    minZ: 2.0,
    maxZ: 9.0,
    axis: 'z',
    startCoord: 9.0,
    endCoord: 2.0,
    startY: 0.0,
    endY: eastDeckY,
    isMetal: true,
  });

  // 斜坡 2（西北侧快速连接斜坡）：X ∈ [9.8, 15.5] (run=5.7), Z ∈ [-13.6, -10.4] (w=3.2)
  const ramp2Run = 5.7;
  const ramp2Len = Math.hypot(ramp2Run, eastDeckY);
  const ramp2Roll = Math.atan2(eastDeckY, ramp2Run); // 绕 Z 轴正旋：+X 抬高
  brushedSteelBoxes.push({
    pos: [12.65, eastDeckY * 0.5 - 0.09, -12.0],
    rot: [0, 0, ramp2Roll],
    scale: [ramp2Len, 0.18, 3.2],
  });
  for (const sz of [-13.55, -10.45]) {
    cyanBeacons.push({
      pos: [12.65, eastDeckY * 0.5 + 0.06, sz],
      rot: [0, 0, ramp2Roll],
      scale: [ramp2Len * 0.95, 0.06, 0.05],
    });
  }
  addWalkableRamp({
    minX: 9.8,
    maxX: 15.5,
    minZ: -13.7,
    maxZ: -10.3,
    axis: 'x',
    startCoord: 9.8,
    endCoord: 15.5,
    startY: 0.0,
    endY: eastDeckY,
    isMetal: true,
  });

  // 东高台顶部工业冷却机组、大型风管与战术低掩体
  paintedMetalBoxes.push(
    { pos: [24.2, eastDeckY + 1.1, -11.4], scale: [1.8, 2.2, 2.6] },
    { pos: [24.2, eastDeckY + 1.1, -8.2], scale: [1.8, 2.2, 2.4] },
    { pos: [18.4, eastDeckY + 0.58, -9.2], scale: [1.6, 1.16, 0.9] },
    { pos: [23.8, eastDeckY + 0.65, -0.6], scale: [1.7, 1.3, 1.9] }
  );
  addSolidBox(24.2, eastDeckY + 1.1, -9.8, 1.9, 2.2, 6.0, 'east-cooling-towers');
  addSolidBox(18.4, eastDeckY + 0.58, -9.2, 1.65, 1.2, 0.95, 'east-top-cover');
  addSolidBox(23.8, eastDeckY + 0.65, -0.6, 1.75, 1.3, 1.95, 'east-top-elec');

  // 东侧巨型架空排风管道（贯通南北形成天台立体天际剪影）
  brushedSteelBoxes.push(
    { pos: [25.6, eastDeckY + 2.8, -6.0], scale: [1.1, 0.95, 15.6] },
    { pos: [25.6, eastDeckY + 1.4, -13.4], scale: [1.1, 2.8, 1.0] }
  );

  // 东区东南空地额外空调外机阵列掩体
  const eastSouthACs = [
    [16.2, 0.65, 14.2, 1.5, 1.3, 1.9],
    [18.8, 0.65, 14.2, 1.5, 1.3, 1.9],
    [22.6, 0.95, 11.4, 2.0, 1.9, 2.4],
    [22.6, 0.95, 7.6, 2.0, 1.9, 2.2],
  ];
  for (const [x, y, z, w, h, d] of eastSouthACs) {
    paintedMetalBoxes.push({ pos: [x, y, z], scale: [w, h, d] });
    addSolidBox(x, y, z, w + 0.08, h, d + 0.08, 'east-south-ac');
  }

  // =========================================================================
  // 4. 区域 C：西侧霓虹招牌回廊 + 西北观景钢格栅高台（Y = 2.00m）
  // =========================================================================
  const westDeckY = 2.00;
  // 西北观景钢格栅高台：X ∈ [-25.0, -16.2] (w=8.8), Z ∈ [-24.0, -15.8] (d=8.2)
  brushedSteelBoxes.push({ pos: [-20.6, westDeckY - 0.14, -19.9], scale: [8.8, 0.28, 8.2] });
  corrugatedBoxes.push({ pos: [-20.6, 0.90, -19.9], scale: [8.2, 1.80, 7.6] });
  addSolidBox(-20.6, 0.90, -19.9, 8.4, 1.80, 7.8, 'west-platform-base');
  addWalkableDeck(-25.1, -16.1, -24.1, -15.7, westDeckY, true);

  magentaBeacons.push(
    { pos: [-16.18, westDeckY - 0.04, -19.9], scale: [0.06, 0.08, 8.0] },
    { pos: [-20.6, westDeckY - 0.04, -15.78], scale: [8.6, 0.08, 0.06] }
  );

  // 西北高台南向斜坡：X ∈ [-22.6, -19.0] (w=3.6), Z ∈ [-15.8, -10.4] (run=5.4, rise=2.0)
  const wRampRun = 5.4;
  const wRampLen = Math.hypot(wRampRun, westDeckY);
  const wRampPitch = Math.atan2(westDeckY, wRampRun);
  brushedSteelBoxes.push({
    pos: [-20.8, westDeckY * 0.5 - 0.09, -13.1],
    rot: [wRampPitch, 0, 0],
    scale: [3.6, 0.18, wRampLen],
  });
  for (const sx of [-22.55, -19.05]) {
    magentaBeacons.push({
      pos: [sx, westDeckY * 0.5 + 0.06, -13.1],
      rot: [wRampPitch, 0, 0],
      scale: [0.05, 0.06, wRampLen * 0.94],
    });
  }
  addWalkableRamp({
    minX: -22.7,
    maxX: -18.9,
    minZ: -15.8,
    maxZ: -10.4,
    axis: 'z',
    startCoord: -10.4,
    endCoord: -15.8,
    startY: 0.0,
    endY: westDeckY,
    isMetal: true,
  });

  // 西北高台矮掩体
  concreteBoxes.push({ pos: [-23.2, westDeckY + 0.48, -21.2], scale: [1.4, 0.96, 2.8] });
  addSolidBox(-23.2, westDeckY + 0.48, -21.2, 1.45, 1.0, 2.85, 'west-top-cover');

  // 西侧外墙机电廊屋（烘托赛博霓虹回廊封闭纵深感，悬挂巨型霓虹灯牌！）
  corrugatedBoxes.push(
    { pos: [-25.6, 2.4, -3.5], scale: [2.8, 4.8, 12.6] },
    { pos: [-25.2, 1.9, 9.2], scale: [3.2, 3.8, 7.6] }
  );
  addSolidBox(-25.6, 2.4, -3.5, 2.9, 4.8, 12.8, 'west-arcade-wall');
  addSolidBox(-25.2, 1.9, 9.2, 3.3, 3.8, 7.8, 'west-south-room');

  // 西侧回廊跨空大型排风通道桥梁（从中央西机房横跨到西墙，营造强赛博廊道层次！）
  brushedSteelBoxes.push(
    { pos: [-18.2, 4.35, -3.5], scale: [12.4, 0.85, 1.2] },
    { pos: [-18.2, 4.35, 3.6], scale: [12.4, 0.68, 0.88] }
  );
  cyanBeacons.push({ pos: [-18.2, 3.88, -3.5], scale: [10.6, 0.07, 0.08] });

  // 西侧回廊与西南区战术配电箱 + 蒸汽矮掩体阵列
  const westCovers = [
    { pos: [-15.8, 0.62, -6.2], scale: [1.3, 1.24, 2.4], mat: 'painted', steam: true },
    { pos: [-16.0, 0.56, 0.4], scale: [1.2, 1.12, 2.5], mat: 'concrete', steam: false },
    { pos: [-21.0, 0.65, 3.8], scale: [2.4, 1.30, 1.25], mat: 'painted', steam: true },
    { pos: [-15.2, 0.62, 8.8], scale: [2.4, 1.24, 1.2], mat: 'painted', steam: false },
    { pos: [-19.4, 0.55, 13.8], scale: [2.8, 1.10, 1.1], mat: 'concrete', steam: false },
  ];
  for (const c of westCovers) {
    if (c.mat === 'painted') paintedMetalBoxes.push({ pos: c.pos, scale: c.scale });
    else concreteBoxes.push({ pos: c.pos, scale: c.scale });
    addSolidBox(c.pos[0], c.pos[1], c.pos[2], c.scale[0] + 0.08, c.scale[1], c.scale[2] + 0.08, 'west-cover');
    if (c.steam) {
      steamSites.push({ pos: [c.pos[0], c.pos[1] + c.scale[1] * 0.5 + 1.0, c.pos[2]], color: 0x6ac8e8, size: [2.2, 2.4], opacity: 0.16 });
    }
  }

  // =========================================================================
  // 5. 中央停机坪外围战术矮掩体（带蒸汽喷口）+ 北侧观景走廊掩体 + 南侧空降缓冲掩体
  // =========================================================================
  const centralAndPerimeterCovers = [
    // 南侧空降推进掩体（玩家开局往前冲的 3 个天然胸墙掩体，绝不挡视线！）
    { pos: [-5.2, 0.54, 10.6], scale: [2.8, 1.08, 0.92], mat: 'concrete', steam: false },
    { pos: [5.4, 0.54, 10.2], scale: [2.8, 1.08, 0.92], mat: 'concrete', steam: false },
    { pos: [0.2, 0.52, 6.4], scale: [2.6, 1.04, 0.88], mat: 'painted', steam: true },
    // 停机坪东西通道侧翼低掩体
    { pos: [-5.4, 0.56, 3.2], scale: [1.1, 1.12, 2.2], mat: 'painted', steam: true },
    { pos: [6.4, 0.56, 4.6], scale: [1.2, 1.12, 2.4], mat: 'painted', steam: false },
    // 北侧观景走廊掩体群（直面巨塔，连接东西两翼高台）
    { pos: [-9.2, 0.62, -20.6], scale: [3.2, 1.24, 1.05], mat: 'concrete', steam: false },
    { pos: [0.4, 0.58, -19.8], scale: [3.8, 1.16, 1.1], mat: 'painted', steam: true },
    { pos: [9.8, 0.62, -21.2], scale: [3.2, 1.24, 1.05], mat: 'concrete', steam: false },
    { pos: [19.4, 0.78, -22.2], scale: [2.8, 1.56, 2.2], mat: 'painted', steam: true },
    { pos: [0.5, 0.48, -26.4], scale: [12.0, 0.96, 0.85], mat: 'brushed', steam: false },
    // 南侧角落工业配电堆
    { pos: [-11.5, 0.72, 17.6], scale: [2.2, 1.44, 1.6], mat: 'painted', steam: false },
    { pos: [11.6, 0.72, 17.4], scale: [2.2, 1.44, 1.6], mat: 'painted', steam: false },
  ];

  for (const c of centralAndPerimeterCovers) {
    if (c.mat === 'painted') paintedMetalBoxes.push({ pos: c.pos, scale: c.scale });
    else if (c.mat === 'brushed') brushedSteelBoxes.push({ pos: c.pos, scale: c.scale });
    else concreteBoxes.push({ pos: c.pos, scale: c.scale });
    addSolidBox(c.pos[0], c.pos[1], c.pos[2], c.scale[0] + 0.08, c.scale[1], c.scale[2] + 0.08, 'tactical-cover');
    if (c.steam) {
      steamSites.push({
        pos: [c.pos[0], c.pos[1] + c.scale[1] * 0.5 + 1.05, c.pos[2]],
        color: c.pos[0] > 8 ? 0xe0a262 : 0x62c4e2,
        size: [2.3, 2.5],
        opacity: 0.16,
      });
    }
  }

  // 警示防撞柱（引导斜坡入口与空降点边缘）
  const bollardCoords = [
    [16.2, 9.3], [21.0, 9.3],
    [9.4, -10.1], [9.4, -13.9],
    [-23.0, -10.1], [-18.6, -10.1],
    [-4.2, 16.5], [4.2, 16.5],
    [-14.2, -1.8], [-14.2, -5.8],
  ];
  for (const [bx, bz] of bollardCoords) {
    hazardCyls.push({ pos: [bx, 0.44, bz], scale: [0.11, 0.88, 0.11] });
  }

  // 空降坪及战区主干道青/琥珀导引灯条（复用 InstancedMesh，0 额外 DC，显著提升高空辨识与动线引导）
  cyanBeacons.push(
    { pos: [-3.4, 0.03, 15.8], scale: [0.10, 0.06, 3.8] },
    { pos: [3.4, 0.03, 15.8], scale: [0.10, 0.06, 3.8] },
    { pos: [0.0, 0.03, 13.8], scale: [5.4, 0.06, 0.10] },
    { pos: [0.4, 0.03, -24.2], scale: [18.0, 0.06, 0.09] },
    { pos: [-14.4, 0.03, 12.2], scale: [0.09, 0.06, 8.8] }
  );
  amberBeacons.push(
    { pos: [14.2, 0.03, 12.4], scale: [0.09, 0.06, 6.2] },
    { pos: [-20.2, 0.03, 6.6], scale: [6.4, 0.06, 0.09] }
  );

  // =========================================================================
  // 6. 3 块扩建战区巨型中英文赛博霓虹灯牌（单张 1024² Atlas + 1 个合批 Mesh，仅 1 Draw Call！）
  // =========================================================================
  const districtSigns = [
    {
      zh: '东区机电',
      en: 'SECTOR-E // HVAC DECK',
      kicker: 'HIGH VOLTAGE // ELEVATION +2.6M',
      primary: '#ff9628',
      secondary: '#00e4ff',
      pos: [24.2, eastDeckY + 3.45, -6.0],
      rotY: -Math.PI * 0.5,
      size: [6.4, 2.25],
      tubeColor: 'amber',
    },
    {
      zh: '赛博回廊',
      en: 'WEST NEON ARCADE // 03',
      kicker: 'RESTRICTED ZONE // RELAY LINK',
      primary: '#ff2888',
      secondary: '#00e8ff',
      pos: [-24.05, 3.85, -3.5],
      rotY: Math.PI * 0.5,
      size: [6.2, 2.2],
      tubeColor: 'magenta',
    },
    {
      zh: '高压中枢',
      en: 'NORTH OVERLOOK // TOWER',
      kicker: 'SIGNAL CORRIDOR // SECTOR-N',
      primary: '#00e8ff',
      secondary: '#ff8c24',
      pos: [-23.4, 3.15, 9.2],
      rotY: Math.PI * 0.5,
      size: [4.6, 1.65],
      tubeColor: 'cyan',
    },
  ];

  const districtAtlasTex = createDistrictSignAtlasTexture(districtSigns);
  const districtFaceGeos = [];
  const slotFrac = 340 / 1024;

  districtSigns.forEach((s, idx) => {
    const g = new THREE.PlaneGeometry(s.size[0], s.size[1]);
    // 映射 UV 到 Atlas 对应行（注意 WebGL V=1 在顶部）
    const vTop = 1.0 - idx * slotFrac;
    const vBot = 1.0 - (idx + 1) * slotFrac;
    const uvAttr = g.attributes.uv;
    for (let vi = 0; vi < uvAttr.count; vi += 1) {
      const v = uvAttr.getY(vi);
      uvAttr.setY(vi, v > 0.5 ? vTop : vBot);
    }
    uvAttr.needsUpdate = true;
    g.rotateY(s.rotY);
    g.translate(s.pos[0], s.pos[1], s.pos[2]);
    districtFaceGeos.push(g);

    const c = Math.cos(s.rotY);
    const sn = Math.sin(s.rotY);
    const offsetWorld = (lx, ly, lz) => [
      s.pos[0] + lx * c + lz * sn,
      s.pos[1] + ly,
      s.pos[2] - lx * sn + lz * c,
    ];
    brushedSteelBoxes.push({
      pos: offsetWorld(0, 0, -0.15),
      rot: [0, s.rotY, 0],
      scale: [s.size[0] + 0.24, s.size[1] + 0.24, 0.24],
    });
    const targetBeaconList =
      s.tubeColor === 'amber' ? amberBeacons : s.tubeColor === 'magenta' ? magentaBeacons : cyanBeacons;
    targetBeaconList.push(
      {
        pos: offsetWorld(0, s.size[1] * 0.5 + 0.09, 0.05),
        rot: [0, s.rotY, 0],
        scale: [s.size[0] + 0.16, 0.055, 0.055],
      },
      {
        pos: offsetWorld(0, -s.size[1] * 0.5 - 0.09, 0.05),
        rot: [0, s.rotY, 0],
        scale: [s.size[0] + 0.16, 0.055, 0.055],
      }
    );
  });

  const districtFaceMat = new THREE.MeshStandardMaterial({
    map: districtAtlasTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: districtAtlasTex,
    emissiveIntensity: 1.08,
    roughness: 0.80,
    metalness: 0.05,
    envMapIntensity: 0.25,
  });
  levelRoot.add(new THREE.Mesh(mergeParts(districtFaceGeos), districtFaceMat));

  // =========================================================================
  // 7. 东西南北扩建战区均衡布光（照亮边缘回廊与高台，兼顾湿滑地面冷暖反光与 120+ FPS）
  // =========================================================================
  addPointLight(0xff9428, 38, 30, [19.8, eastDeckY + 4.8, -5.8], { speed: 4.5, amp: 0.04, phase: 0.6 }, 1.65);
  addPointLight(0x28d6ff, 26, 26, [18.2, 4.2, 8.8], null, 1.72);
  addPointLight(0xff2886, 38, 30, [-19.8, 4.8, -3.5], { speed: 5.8, amp: 0.06, phase: 1.9 }, 1.65);
  addPointLight(0x1ee2ff, 30, 28, [-19.5, westDeckY + 4.4, -17.5], null, 1.70);
  addPointLight(0x38b8ff, 30, 32, [0.4, 5.8, -21.5], null, 1.68);
  addPointLight(0x34ccff, 26, 28, [-4.0, 5.0, 14.5], null, 1.72);

  // =========================================================================
  // 8. 合批提交所有扩建工业结构（总计仅 10 Draw Calls，精细控制阴影投射压低 Shadow Pass DC！）
  // =========================================================================
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitBoxUV = scaleUV(new THREE.BoxGeometry(1, 1, 1), 1.5, 1.0);
  const unitCyl = new THREE.CylinderGeometry(1, 1.12, 1, 12);

  const instancedEntries = [
    createInstanced(unitBoxUV, matAsphaltSample, concreteBoxes, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBox, matDarkTrim, darkTrimBoxes, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBoxUV, matBrushedSteel, brushedSteelBoxes, { castShadow: true, receiveShadow: true }),
    createInstanced(unitBoxUV, matPaintedMetal, paintedMetalBoxes, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBoxUV, matCorrugated, corrugatedBoxes, { castShadow: true, receiveShadow: true }),
    createInstanced(unitCyl, matHazardYellow, hazardCyls, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBox, beaconMatCyan, cyanBeacons, { castShadow: false, receiveShadow: false }),
    createInstanced(unitBox, beaconMatAmber, amberBeacons, { castShadow: false, receiveShadow: false }),
    createInstanced(unitBox, beaconMatMagenta, magentaBeacons, { castShadow: false, receiveShadow: false }),
  ];
  for (const m of instancedEntries) {
    if (m) levelRoot.add(m);
  }

  // 合批扩建掩体蒸汽薄雾层（1 Draw Call）
  if (steamSites.length > 0) {
    const steamGeos = [];
    const tmpCol = new THREE.Color();
    for (let i = 0; i < steamSites.length; i += 1) {
      const s = steamSites[i];
      for (const rotY of [0.35 + i * 0.4, 1.92 + i * 0.4]) {
        const pg = new THREE.PlaneGeometry(s.size[0], s.size[1]).toNonIndexed();
        pg.rotateY(rotY);
        pg.translate(s.pos[0], s.pos[1], s.pos[2]);
        tmpCol.setHex(s.color);
        const vCount = pg.attributes.position.count;
        const tintArr = new Float32Array(vCount * 4);
        for (let vi = 0; vi < vCount; vi += 1) {
          tintArr[vi * 4 + 0] = tmpCol.r;
          tintArr[vi * 4 + 1] = tmpCol.g;
          tintArr[vi * 4 + 2] = tmpCol.b;
          tintArr[vi * 4 + 3] = s.opacity;
        }
        pg.setAttribute('aPlumeTint', new THREE.BufferAttribute(tintArr, 4));
        steamGeos.push(pg);
      }
    }
    const steamMesh = new THREE.Mesh(mergeParts(steamGeos), createSteamPlumeMaterial(0xffffff, 0.16, true));
    levelRoot.add(steamMesh);
  }

  // =========================================================================
  // 9. 三大战术区目标点、敌人部署与冲天脉冲光柱
  // =========================================================================
  const jammerSpawns = [
    {
      id: 'jammer-1',
      code: 'JAMMER-01',
      zoneName: '停机坪前区',
      position: [0.45, 0.0, -7.2],
      rotY: Math.PI / 3,
      beamHeight: 24,
    },
    {
      id: 'jammer-2',
      code: 'JAMMER-02',
      zoneName: '东侧机电高台',
      position: [21.0, eastDeckY, -6.2],
      rotY: -Math.PI * 0.42,
      beamHeight: 24,
    },
    {
      id: 'jammer-3',
      code: 'JAMMER-03',
      zoneName: '西侧霓虹回廊',
      position: [-20.2, 0.0, -4.6],
      rotY: Math.PI * 0.56,
      beamHeight: 24,
    },
  ];

  // 为 3 座干扰塔注册底座物理碰撞，避免玩家穿入塔内
  for (const j of jammerSpawns) {
    addSolidBox(j.position[0], j.position[1] + 1.85, j.position[2], 1.75, 3.7, 1.75, j.id);
  }

  // 3 道穿透雨雾的干扰塔脉冲光柱合并为单一 InstancedMesh（3 DC -> 1 DC，单塔摧毁可独立熄灭）
  const sharedBeaconGeo = new THREE.CylinderGeometry(0.18, 0.52, 24, 16, 1, true);
  sharedBeaconGeo.translate(0, 12.0, 0);
  const sharedBeaconMat = createJammerBeaconMaterial();
  const jammerBeaconInstanced = new THREE.InstancedMesh(sharedBeaconGeo, sharedBeaconMat, jammerSpawns.length);
  jammerBeaconInstanced.frustumCulled = false;
  levelRoot.add(jammerBeaconInstanced);

  const beaconActiveMats = jammerSpawns.map((j) => {
    const m = new THREE.Matrix4().makeTranslation(j.position[0], j.position[1] + 3.6, j.position[2]);
    return m;
  });
  const beaconZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < jammerSpawns.length; i += 1) {
    jammerBeaconInstanced.setMatrixAt(i, beaconActiveMats[i]);
  }
  jammerBeaconInstanced.instanceMatrix.needsUpdate = true;

  const turretSpawns = [
    {
      id: 'turret-1',
      zoneName: '停机坪东侧',
      position: [5.4, 0.0, -5.8],
      rotY: -0.45,
      guardJammer: 'jammer-1',
    },
    {
      id: 'turret-2',
      zoneName: '东侧高台入口',
      position: [17.4, eastDeckY, -1.6],
      rotY: -0.65,
      guardJammer: 'jammer-2',
    },
    {
      id: 'turret-3',
      zoneName: '西侧北高台',
      position: [-18.0, westDeckY, -16.8],
      rotY: 0.35,
      guardJammer: 'jammer-3',
    },
  ];

  for (const t of turretSpawns) {
    addSolidBox(t.position[0], t.position[1] + 0.72, t.position[2], 1.15, 1.44, 1.15, t.id);
  }

  const droneSpawns = [
    {
      id: 'drone-1',
      zoneName: '停机坪空域',
      position: [-2.8, 3.4, -2.5],
      waypoints: [
        [-4.2, 3.3, -1.2],
        [3.6, 3.8, -3.4],
        [2.4, 3.4, 2.8],
        [-4.6, 3.6, 1.6],
      ],
    },
    {
      id: 'drone-2',
      zoneName: '东侧高台空域',
      position: [16.2, 5.4, -6.0],
      waypoints: [
        [14.2, 5.2, -2.0],
        [21.6, 5.6, -11.5],
        [23.2, 5.2, -0.5],
        [14.0, 5.0, -9.8],
      ],
    },
    {
      id: 'drone-3',
      zoneName: '西侧回廊空域',
      position: [-16.6, 3.3, -1.5],
      waypoints: [
        [-16.2, 3.2, 2.2],
        [-21.2, 3.5, -8.5],
        [-15.2, 3.4, -9.4],
        [-19.5, 3.1, 4.5],
      ],
    },
    {
      id: 'drone-4',
      zoneName: '北侧机动支援',
      position: [0.5, 4.2, -16.8],
      waypoints: [
        [-7.5, 4.1, -17.2],
        [8.5, 4.4, -17.5],
        [6.0, 3.8, -11.0],
        [-5.2, 3.9, -12.5],
      ],
    },
  ];

  const playerSpawn = {
    position: new THREE.Vector3(0.0, 0.0, 16.8),
    yaw: 0.0, // 正对 -Z（停机坪、JAMMER-01 与远处全息巨塔）
    pitch: 0.03,
  };

  // =========================================================================
  // 10. 物理碰撞解析器（支撑面高度采样 + 3 遍圆-AABB 滑动 + 精确射线检测）
  // =========================================================================
  function sampleFloor(x, z, footY, radius = 0.36) {
    let bestY = 0.0;
    let isMetal = false;
    const stepUpAllowance = 0.62;

    for (let i = 0; i < walkableSurfaces.length; i += 1) {
      const s = walkableSurfaces[i];
      if (x + radius < s.minX || x - radius > s.maxX || z + radius < s.minZ || z - radius > s.maxZ) {
        continue;
      }
      let sy = 0;
      if (s.type === 'deck') {
        sy = s.y;
      } else {
        const coord = s.axis === 'z' ? z : x;
        const clamped = Math.max(Math.min(s.startCoord, s.endCoord), Math.min(Math.max(s.startCoord, s.endCoord), coord));
        const t = (clamped - s.startCoord) / (s.endCoord - s.startCoord);
        sy = s.startY + (s.endY - s.startY) * Math.max(0, Math.min(1, t));
      }
      if (sy <= footY + stepUpAllowance && sy >= bestY) {
        bestY = sy;
        isMetal = s.isMetal;
      }
    }

    // 玩家跳上低矮战术掩体顶面时也能稳稳站住不穿下去
    for (let i = 0; i < solidBoxes.length; i += 1) {
      const b = solidBoxes[i];
      if (b.maxY > 2.0) continue; // 只允许踩踏低矮掩体
      if (x + radius * 0.65 < b.minX || x - radius * 0.65 > b.maxX || z + radius * 0.65 < b.minZ || z - radius * 0.65 > b.maxZ) {
        continue;
      }
      if (b.maxY <= footY + 0.36 && b.maxY > bestY) {
        bestY = b.maxY;
        isMetal = true;
      }
    }

    return { y: bestY, isMetal };
  }

  function resolvePlayerHorizontal(pos, radius = 0.48, playerHeight = 1.72) {
    // 1. 天台外边界严格限位（绝不掉出天台）
    pos.x = Math.max(ARENA_BOUNDS.minX + radius, Math.min(ARENA_BOUNDS.maxX - radius, pos.x));
    pos.z = Math.max(ARENA_BOUNDS.minZ + radius, Math.min(ARENA_BOUNDS.maxZ - radius, pos.z));

    const bodyMinY = pos.y + 0.46;
    const bodyMaxY = pos.y + playerHeight;

    // 2. 迭代 3 次圆-AABB 推离，斜角墙面移动丝滑不卡死
    for (let iter = 0; iter < 3; iter += 1) {
      for (let i = 0; i < solidBoxes.length; i += 1) {
        const b = solidBoxes[i];
        if (bodyMaxY <= b.minY || bodyMinY >= b.maxY) continue;

        const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
        const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            pos.x += (dx / dist) * push;
            pos.z += (dz / dist) * push;
          } else {
            // 极端情况圆心已在盒内：沿最近边推出
            const penL = Math.abs(pos.x - b.minX);
            const penR = Math.abs(b.maxX - pos.x);
            const penN = Math.abs(pos.z - b.minZ);
            const penS = Math.abs(b.maxZ - pos.z);
            const m = Math.min(penL, penR, penN, penS);
            if (m === penL) pos.x = b.minX - radius;
            else if (m === penR) pos.x = b.maxX + radius;
            else if (m === penN) pos.z = b.minZ - radius;
            else pos.z = b.maxZ + radius;
          }
        }
      }
    }

    pos.x = Math.max(ARENA_BOUNDS.minX + radius, Math.min(ARENA_BOUNDS.maxX - radius, pos.x));
    pos.z = Math.max(ARENA_BOUNDS.minZ + radius, Math.min(ARENA_BOUNDS.maxZ - radius, pos.z));
  }

  /**
   * 精确射线与所有实体掩体/高台/地面的求交（供子弹、敌弹与敌人视线 LOS 检测共用）
   */
  function raycastSolid(origin, dir, maxDist = 80, ignoreTags = null) {
    let bestT = maxDist;
    let bestNormal = null;
    let bestTag = null;

    // 1. 检测地面 y = 0
    if (dir.y < -1e-5 && origin.y > 0) {
      const tG = -origin.y / dir.y;
      if (tG > 0.05 && tG < bestT) {
        const hx = origin.x + dir.x * tG;
        const hz = origin.z + dir.z * tG;
        if (hx >= -30 && hx <= 30 && hz >= -32 && hz <= 28) {
          bestT = tG;
          bestNormal = new THREE.Vector3(0, 1, 0);
          bestTag = 'ground';
        }
      }
    }

    // 2. 检测高台顶面（水平矩形平面）
    for (let i = 0; i < walkableSurfaces.length; i += 1) {
      const s = walkableSurfaces[i];
      if (s.type !== 'deck') continue;
      if (Math.abs(dir.y) < 1e-5) continue;
      const tD = (s.y - origin.y) / dir.y;
      if (tD > 0.05 && tD < bestT) {
        const hx = origin.x + dir.x * tD;
        const hz = origin.z + dir.z * tD;
        if (hx >= s.minX && hx <= s.maxX && hz >= s.minZ && hz <= s.maxZ) {
          bestT = tD;
          bestNormal = new THREE.Vector3(0, dir.y < 0 ? 1 : -1, 0);
          bestTag = 'deck';
        }
      }
    }

    // 3. 检测所有实体 AABB（Slab 算法，极快零 GC）
    const invX = Math.abs(dir.x) > 1e-8 ? 1 / dir.x : 1e9;
    const invY = Math.abs(dir.y) > 1e-8 ? 1 / dir.y : 1e9;
    const invZ = Math.abs(dir.z) > 1e-8 ? 1 / dir.z : 1e9;

    for (let i = 0; i < solidBoxes.length; i += 1) {
      const b = solidBoxes[i];
      if (ignoreTags && ignoreTags.has(b.tag)) continue;

      const t1 = (b.minX - origin.x) * invX;
      const t2 = (b.maxX - origin.x) * invX;
      const t3 = (b.minY - origin.y) * invY;
      const t4 = (b.maxY - origin.y) * invY;
      const t5 = (b.minZ - origin.z) * invZ;
      const t6 = (b.maxZ - origin.z) * invZ;

      const tminX = Math.min(t1, t2);
      const tmaxX = Math.max(t1, t2);
      const tminY = Math.min(t3, t4);
      const tmaxY = Math.max(t3, t4);
      const tminZ = Math.min(t5, t6);
      const tmaxZ = Math.max(t5, t6);

      const tEnter = Math.max(tminX, tminY, tminZ);
      const tExit = Math.min(tmaxX, tmaxY, tmaxZ);

      if (tExit >= Math.max(0.05, tEnter) && tEnter < bestT) {
        const tHit = tEnter > 0.05 ? tEnter : tExit;
        if (tHit < bestT) {
          bestT = tHit;
          bestTag = b.tag;
          if (tEnter === tminX) bestNormal = new THREE.Vector3(dir.x > 0 ? -1 : 1, 0, 0);
          else if (tEnter === tminY) bestNormal = new THREE.Vector3(0, dir.y > 0 ? -1 : 1, 0);
          else bestNormal = new THREE.Vector3(0, 0, dir.z > 0 ? -1 : 1);
        }
      }
    }

    if (!bestNormal) return null;
    return {
      distance: bestT,
      point: origin.clone().addScaledVector(dir, bestT),
      normal: bestNormal,
      tag: bestTag,
    };
  }

  function hasLineOfSight(fromPos, toPos, ignoreTags = null) {
    const delta = new THREE.Vector3().subVectors(toPos, fromPos);
    const dist = delta.length();
    if (dist < 0.05) return true;
    delta.divideScalar(dist);
    const hit = raycastSolid(fromPos, delta, dist - 0.12, ignoreTags);
    return !hit;
  }

  function setJammerBeaconActive(jammerId, active) {
    const idx = jammerSpawns.findIndex((j) => j.id === jammerId);
    if (idx < 0) return;
    jammerBeaconInstanced.setMatrixAt(idx, active ? beaconActiveMats[idx] : beaconZeroMat);
    jammerBeaconInstanced.instanceMatrix.needsUpdate = true;
  }

  function resetBeacons() {
    for (let i = 0; i < jammerSpawns.length; i += 1) {
      jammerBeaconInstanced.setMatrixAt(i, beaconActiveMats[i]);
    }
    jammerBeaconInstanced.instanceMatrix.needsUpdate = true;
  }

  // 俯瞰整个 56m×56m 立体天台战区与 3 座干扰塔 + 远处全息巨塔的高空黄金验收机位
  const aerialOverviewPreset = {
    position: [29.5, 22.0, 32.0],
    target: [-0.8, 6.2, -10.5],
    fov: 55,
  };

  return {
    root: levelRoot,
    bounds: ARENA_BOUNDS,
    playerSpawn,
    jammerSpawns,
    turretSpawns,
    droneSpawns,
    aerialOverviewPreset,
    collision: {
      solidBoxes,
      walkableSurfaces,
      sampleFloor,
      resolvePlayerHorizontal,
      raycastSolid,
      hasLineOfSight,
    },
    setJammerBeaconActive,
    resetBeacons,
    dispose() {
      districtAtlasTex.dispose();
      sharedBeaconGeo.dispose();
      sharedBeaconMat.dispose();
    },
  };
}
