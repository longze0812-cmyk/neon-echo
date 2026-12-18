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

  function addWalkableRamp({
    minX,
    maxX,
    minZ,
    maxZ,
    axis,
    startCoord,
    endCoord,
    startY,
    endY,
    railThickness = 0.14,
    railHeight = 0.96,
    isMetal = true,
  }) {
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
      railThickness,
      railHeight,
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
  // 注：扩建战区下南侧 TestBench 默认隐藏，不再注册静态空气墙碰撞盒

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

  /**
   * 统一构建重型工业斜坡（精确对齐顶面与碰撞、底面阶梯实心基座 + 两侧工业护栏，彻底杜绝穿模与悬空）
   */
  function buildIndustrialRamp({
    minX,
    maxX,
    minZ,
    maxZ,
    axis,
    startCoord,
    endCoord,
    startY,
    endY,
    beaconBucket,
    railHeight = 0.96,
  }) {
    const run = Math.abs(endCoord - startCoord);
    const rise = endY - startY;
    const len = Math.hypot(run, rise);
    const pitch = Math.atan2(rise, run);
    const thickness = 0.18;
    const halfT = thickness * 0.5;
    const dirSign = endCoord > startCoord ? 1 : -1;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const cyTopMid = (startY + endY) * 0.5;
    const width = axis === 'z' ? maxX - minX : maxZ - minZ;

    if (axis === 'z') {
      const rotX = -dirSign * pitch;
      const slabCz = cz + dirSign * halfT * Math.sin(pitch);
      const slabCy = cyTopMid - halfT * Math.cos(pitch);
      brushedSteelBoxes.push({
        pos: [cx, slabCy, slabCz],
        rot: [rotX, 0, 0],
        scale: [width, thickness, len],
      });
      for (const sx of [minX + 0.06, maxX - 0.06]) {
        darkTrimBoxes.push(
          {
            pos: [sx, cyTopMid + 0.62, cz],
            rot: [rotX, 0, 0],
            scale: [0.08, 0.085, len],
          },
          {
            pos: [sx, slabCy + 0.01, slabCz],
            rot: [rotX, 0, 0],
            scale: [0.10, 0.22, len],
          }
        );
        beaconBucket.push({
          pos: [sx, cyTopMid + 0.06, cz],
          rot: [rotX, 0, 0],
          scale: [0.05, 0.055, len * 0.96],
        });
        for (let p = 0; p <= 4; p += 1) {
          const frac = p / 4;
          const pz = startCoord + (endCoord - startCoord) * frac;
          const py = startY + rise * frac;
          darkTrimBoxes.push({
            pos: [sx, py + 0.31, pz],
            scale: [0.075, 0.62, 0.075],
          });
        }
      }
    } else {
      const rotZ = dirSign * pitch;
      const slabCx = cx + dirSign * halfT * Math.sin(pitch);
      const slabCy = cyTopMid - halfT * Math.cos(pitch);
      brushedSteelBoxes.push({
        pos: [slabCx, slabCy, cz],
        rot: [0, 0, rotZ],
        scale: [len, thickness, width],
      });
      for (const sz of [minZ + 0.06, maxZ - 0.06]) {
        darkTrimBoxes.push(
          {
            pos: [cx, cyTopMid + 0.62, sz],
            rot: [0, 0, rotZ],
            scale: [len, 0.085, 0.08],
          },
          {
            pos: [slabCx, slabCy + 0.01, sz],
            rot: [0, 0, rotZ],
            scale: [len, 0.22, 0.10],
          }
        );
        beaconBucket.push({
          pos: [cx, cyTopMid + 0.06, sz],
          rot: [0, 0, rotZ],
          scale: [len * 0.96, 0.055, 0.05],
        });
        for (let p = 0; p <= 3; p += 1) {
          const frac = p / 3;
          const px = startCoord + (endCoord - startCoord) * frac;
          const py = startY + rise * frac;
          darkTrimBoxes.push({
            pos: [px, py + 0.31, sz],
            scale: [0.075, 0.62, 0.075],
          });
        }
      }
    }

    // 斜坡下方阶梯式实心机电基座（视觉彻底消除悬空薄板，且射线检测严格阻挡子弹与敌方视线）
    const steps = 7;
    const segLen = run / steps;
    const undersideDrop = thickness / Math.cos(pitch);
    for (let k = 1; k < steps; k += 1) {
      const fLow = k / steps;
      const fHigh = (k + 1) / steps;
      const uLow = startCoord + (endCoord - startCoord) * fLow;
      const uHigh = startCoord + (endCoord - startCoord) * fHigh;
      const uMid = (uLow + uHigh) * 0.5;
      const yTopAtLow = startY + rise * fLow;
      const visualH = Math.max(0.08, yTopAtLow - undersideDrop + 0.06);
      const solidH = Math.max(0.06, yTopAtLow - undersideDrop - 0.02);
      if (visualH > 0.10) {
        if (axis === 'z') {
          corrugatedBoxes.push({
            pos: [cx, visualH * 0.5, uMid],
            scale: [width - 0.14, visualH, segLen + 0.02],
          });
          addSolidBox(cx, solidH * 0.5, uMid, width - 0.04, solidH, segLen, 'ramp-under');
        } else {
          corrugatedBoxes.push({
            pos: [uMid, visualH * 0.5, cz],
            scale: [segLen + 0.02, visualH, width - 0.14],
          });
          addSolidBox(uMid, solidH * 0.5, cz, segLen, solidH, width - 0.04, 'ramp-under');
        }
      }
    }

    addWalkableRamp({
      minX,
      maxX,
      minZ,
      maxZ,
      axis,
      startCoord,
      endCoord,
      startY,
      endY,
      railThickness: 0.14,
      railHeight,
      isMetal: true,
    });
  }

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
  // 高台下方机电配电基座箱体（紧贴台面边缘与立柱，杜绝地面视角穿入立柱或台沿底面）
  corrugatedBoxes.push({ pos: [20.5, 1.20, -6.0], scale: [9.5, 2.40, 15.2] });
  addSolidBox(20.5, 1.22, -6.0, 10.0, 2.44, 15.96, 'east-mezzanine-base');
  addWalkableDeck(15.5, 25.5, -14.0, 2.0, eastDeckY, true);

  // 高台边缘发光导引灯条（远距即可清晰识别可走上去的高台结构）
  amberBeacons.push(
    { pos: [15.48, eastDeckY - 0.04, -5.0], scale: [0.06, 0.08, 10.6] },
    { pos: [20.5, eastDeckY - 0.04, 2.02], scale: [9.6, 0.08, 0.06] }
  );

  // 东高台防护矮栏（在两处斜坡入口留出宽敞缺口，并补全精确碰撞防止直接穿栏杆掉落）
  // 西侧边沿护栏仅覆盖 Z ∈ [-9.6, 1.6]（北段 Z ∈ [-14.0, -11.1] 留给西北斜坡）
  for (let z = -9.4; z <= 1.6; z += 2.2) {
    darkTrimBoxes.push({ pos: [15.65, eastDeckY + 0.52, z], scale: [0.07, 1.04, 0.07] });
  }
  brushedSteelBoxes.push(
    { pos: [15.65, eastDeckY + 0.98, -3.9], scale: [0.05, 0.05, 11.2] },
    { pos: [15.65, eastDeckY + 0.54, -3.9], scale: [0.04, 0.04, 11.2] }
  );
  addSolidBox(15.65, eastDeckY + 0.50, -3.95, 0.16, 1.00, 11.3, 'railing');
  // 东高台西沿低矮半掩体，方便玩家在高台居高临下架枪
  concreteBoxes.push({ pos: [15.9, eastDeckY + 0.45, -4.5], scale: [0.42, 0.9, 5.2] });
  addSolidBox(15.9, eastDeckY + 0.45, -4.5, 0.48, 0.95, 5.2, 'east-platform-parapet');

  // 斜坡 1（南向主登高斜坡）：X ∈ [16.6, 20.6] (w=4.0), Z ∈ [2.0, 9.0] (run=7.0, rise=2.60)
  buildIndustrialRamp({
    minX: 16.6,
    maxX: 20.6,
    minZ: 2.0,
    maxZ: 9.0,
    axis: 'z',
    startCoord: 9.0,
    endCoord: 2.0,
    startY: 0.0,
    endY: eastDeckY,
    beaconBucket: cyanBeacons,
  });

  // 斜坡 2（西北侧快速连接斜坡，北移避开东空调架杜绝交叠穿模）：X ∈ [10.3, 15.5] (run=5.2), Z ∈ [-13.9, -11.1] (w=2.8)
  buildIndustrialRamp({
    minX: 10.3,
    maxX: 15.5,
    minZ: -13.9,
    maxZ: -11.1,
    axis: 'x',
    startCoord: 10.3,
    endCoord: 15.5,
    startY: 0.0,
    endY: eastDeckY,
    beaconBucket: cyanBeacons,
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

  // 东侧巨型架空排风管道（贯通南北并补齐两端与中段承重支撑立柱，零悬空穿帮）
  brushedSteelBoxes.push(
    { pos: [25.6, eastDeckY + 2.8, -6.0], scale: [1.1, 0.95, 15.6] },
    { pos: [25.6, eastDeckY + 1.4, -13.4], scale: [1.1, 2.8, 1.0] },
    { pos: [25.6, eastDeckY + 1.4, 1.4], scale: [1.1, 2.8, 1.0] },
    { pos: [25.6, eastDeckY + 1.4, -6.0], scale: [0.46, 2.8, 0.46] }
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
  corrugatedBoxes.push({ pos: [-20.6, 0.90, -19.9], scale: [8.5, 1.80, 7.9] });
  addSolidBox(-20.6, 0.92, -19.9, 8.8, 1.84, 8.16, 'west-platform-base');
  addWalkableDeck(-25.0, -16.2, -24.0, -15.8, westDeckY, true);

  magentaBeacons.push(
    { pos: [-16.18, westDeckY - 0.04, -19.9], scale: [0.06, 0.08, 8.0] },
    { pos: [-20.6, westDeckY - 0.04, -15.78], scale: [8.6, 0.08, 0.06] }
  );

  // 西北高台南向斜坡：X ∈ [-22.6, -19.0] (w=3.6), Z ∈ [-15.8, -10.4] (run=5.4, rise=2.0)
  buildIndustrialRamp({
    minX: -22.6,
    maxX: -19.0,
    minZ: -15.8,
    maxZ: -10.4,
    axis: 'z',
    startCoord: -10.4,
    endCoord: -15.8,
    startY: 0.0,
    endY: westDeckY,
    beaconBucket: magentaBeacons,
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

  // 西侧回廊与西南区战术配电箱 + 高位配电隔断（防止西南外围隔空点爆 JAMMER-03，引导深入霓虹回廊交战）
  const westCovers = [
    { pos: [-15.8, 0.62, -6.2], scale: [1.3, 1.24, 2.4], mat: 'painted', steam: true },
    { pos: [-16.0, 0.56, 0.4], scale: [1.2, 1.12, 2.5], mat: 'concrete', steam: false },
    { pos: [-20.6, 1.38, 4.2], scale: [2.7, 2.76, 1.35], mat: 'painted', steam: true },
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
    [10.45, -10.82], [10.0, -14.15],
    [-23.0, -10.1], [-18.6, -10.1],
    [-4.2, 16.5], [4.2, 16.5],
    [-14.2, -1.8], [-14.2, -5.8],
  ];
  for (const [bx, bz] of bollardCoords) {
    hazardCyls.push({ pos: [bx, 0.44, bz], scale: [0.11, 0.88, 0.11] });
  }

  // 空降坪及战区主干道克制嵌入式地面导引灯条（柔化亮度并避开出生镜头下沿 HUD）
  cyanBeacons.push(
    { pos: [-3.4, 0.025, 14.8], scale: [0.08, 0.04, 3.4], floor: true },
    { pos: [3.4, 0.025, 14.8], scale: [0.08, 0.04, 3.4], floor: true },
    { pos: [0.0, 0.025, 12.2], scale: [4.6, 0.04, 0.08], floor: true },
    { pos: [0.4, 0.025, -24.2], scale: [18.0, 0.04, 0.08], floor: true },
    { pos: [-14.4, 0.025, 12.2], scale: [0.08, 0.04, 8.4], floor: true }
  );
  amberBeacons.push(
    { pos: [14.2, 0.025, 12.4], scale: [0.08, 0.04, 6.0], floor: true },
    { pos: [-23.1, 0.025, 2.0], scale: [0.07, 0.04, 4.8], floor: true },
    { pos: [-14.7, 0.025, 2.0], scale: [0.07, 0.04, 4.8], floor: true }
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
      en: 'WEST SUBSTATION // 04',
      kicker: 'HIGH VOLTAGE // SECTOR-W',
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
  // 7. 东西北扩建战区精简布光（从 6 盏压至 3 盏，配合 shaders.js 解析灯牌水面倒影大幅降低片元点光循环开销）
  // =========================================================================
  addPointLight(0xff9428, 42, 34, [19.8, eastDeckY + 5.0, -5.8], { speed: 4.5, amp: 0.04, phase: 0.6 }, 1.62);
  addPointLight(0xff2886, 40, 34, [-19.8, 5.2, -3.5], { speed: 5.8, amp: 0.06, phase: 1.9 }, 1.62);
  addPointLight(0x30c6ff, 34, 38, [0.4, 6.2, -20.5], null, 1.60);

  // =========================================================================
  // 8. 合批提交所有扩建工业结构（使用标准 1×1 UV 配合着色器按实例真实世界尺寸自动缩放，彻底消除拉伸拉花！）
  // =========================================================================
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(1, 1.12, 1, 12);

  // 合并全部 3 色发光导引灯条为单一 instanceColor InstancedMesh（3 DC -> 1 DC，地面导引灯条柔化亮度防抢镜）
  const mergedBeacons = [
    ...cyanBeacons.map((t) => ({ ...t, hex: 0x00e6ff, intensity: t.floor ? 1.08 : 2.15 })),
    ...amberBeacons.map((t) => ({ ...t, hex: 0xff861a, intensity: t.floor ? 1.12 : 2.25 })),
    ...magentaBeacons.map((t) => ({ ...t, hex: 0xff227d, intensity: t.floor ? 1.08 : 2.20 })),
  ];
  const mergedBeaconMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
  const mergedBeaconMesh = createInstanced(unitBox, mergedBeaconMat, mergedBeacons, {
    castShadow: false,
    receiveShadow: false,
  });
  if (mergedBeaconMesh) {
    const tmpBCol = new THREE.Color();
    for (let i = 0; i < mergedBeacons.length; i += 1) {
      tmpBCol.setHex(mergedBeacons[i].hex).multiplyScalar(mergedBeacons[i].intensity);
      mergedBeaconMesh.setColorAt(i, tmpBCol);
    }
    if (mergedBeaconMesh.instanceColor) mergedBeaconMesh.instanceColor.needsUpdate = true;
  }

  const instancedEntries = [
    createInstanced(unitBox, matAsphaltSample, concreteBoxes, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBox, matDarkTrim, darkTrimBoxes, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBox, matBrushedSteel, brushedSteelBoxes, { castShadow: true, receiveShadow: true }),
    createInstanced(unitBox, matPaintedMetal, paintedMetalBoxes, { castShadow: false, receiveShadow: true }),
    createInstanced(unitBox, matCorrugated, corrugatedBoxes, { castShadow: true, receiveShadow: true }),
    createInstanced(unitCyl, matHazardYellow, hazardCyls, { castShadow: false, receiveShadow: true }),
    mergedBeaconMesh,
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
    const stepUpAllowance = 0.56;
    const surfPad = 0.05;

    for (let i = 0; i < walkableSurfaces.length; i += 1) {
      const s = walkableSurfaces[i];
      if (x + surfPad < s.minX || x - surfPad > s.maxX || z + surfPad < s.minZ || z - surfPad > s.maxZ) {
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

    // 玩家跳上平地或高台上的低矮战术掩体顶面时都能稳稳站住不穿下去（排除斜坡底基座与窄护栏）
    for (let i = 0; i < solidBoxes.length; i += 1) {
      const b = solidBoxes[i];
      if (b.tag === 'ramp-under' || b.tag === 'railing') continue;
      if (b.maxY - b.minY > 1.75) continue; // 按掩体自身高度判定，高台低掩体同样可攀跳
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

  function pushCircleOutAABB(pos, minX, maxX, minZ, maxZ, radius) {
    const closestX = Math.max(minX, Math.min(pos.x, maxX));
    const closestZ = Math.max(minZ, Math.min(pos.z, maxZ));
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
        const penL = Math.abs(pos.x - minX);
        const penR = Math.abs(maxX - pos.x);
        const penN = Math.abs(pos.z - minZ);
        const penS = Math.abs(maxZ - pos.z);
        const m = Math.min(penL, penR, penN, penS);
        if (m === penL) pos.x = minX - radius;
        else if (m === penR) pos.x = maxX + radius;
        else if (m === penN) pos.z = minZ - radius;
        else pos.z = maxZ + radius;
      }
    }
  }

  function resolvePlayerHorizontal(pos, radius = 0.48, playerHeight = 1.72) {
    // 1. 天台外边界严格限位（绝不掉出天台）
    pos.x = Math.max(ARENA_BOUNDS.minX + radius, Math.min(ARENA_BOUNDS.maxX - radius, pos.x));
    pos.z = Math.max(ARENA_BOUNDS.minZ + radius, Math.min(ARENA_BOUNDS.maxZ - radius, pos.z));

    const bodyMinY = pos.y + 0.46;
    const bodyMaxY = pos.y + playerHeight;

    // 2. 迭代 3 次圆-AABB 推离（实体建筑/掩体 + 高台底沿 + 斜坡侧面防穿模 + 斜坡护栏）
    for (let iter = 0; iter < 3; iter += 1) {
      for (let i = 0; i < solidBoxes.length; i += 1) {
        const b = solidBoxes[i];
        if (bodyMaxY <= b.minY || bodyMinY >= b.maxY) continue;
        pushCircleOutAABB(pos, b.minX, b.maxX, b.minZ, b.maxZ, radius);
      }

      for (let i = 0; i < walkableSurfaces.length; i += 1) {
        const s = walkableSurfaces[i];
        if (s.type === 'deck') {
          if (s.y > pos.y + 0.52 && bodyMaxY > s.y - 0.34) {
            pushCircleOutAABB(pos, s.minX, s.maxX, s.minZ, s.maxZ, radius);
          }
          continue;
        }

        // 斜坡本体防侧穿/底穿：仅允许从高度匹配的出入口平滑上下坡
        const closestX = Math.max(s.minX, Math.min(pos.x, s.maxX));
        const closestZ = Math.max(s.minZ, Math.min(pos.z, s.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        if (dx * dx + dz * dz < radius * radius) {
          const coord = s.axis === 'z' ? closestZ : closestX;
          const t = Math.max(0, Math.min(1, (coord - s.startCoord) / (s.endCoord - s.startCoord)));
          const sy = s.startY + (s.endY - s.startY) * t;
          if (sy > pos.y + 0.52) {
            pushCircleOutAABB(pos, s.minX, s.maxX, s.minZ, s.maxZ, radius);
          }
        }

        // 斜坡两侧护栏：从低端到高端全程阻挡横向穿栏，杜绝穿模与侧滑跌落
        const rt = s.railThickness || 0.14;
        const rh = s.railHeight || 0.96;
        if (s.axis === 'z') {
          for (let side = 0; side < 2; side += 1) {
            const rMinX = side === 0 ? s.minX : s.maxX - rt;
            const rMaxX = side === 0 ? s.minX + rt : s.maxX;
            const rz = Math.max(s.minZ, Math.min(pos.z, s.maxZ));
            const frac = Math.max(0, Math.min(1, (rz - s.startCoord) / (s.endCoord - s.startCoord)));
            const railTopY = s.startY + (s.endY - s.startY) * frac + rh;
            if (bodyMinY < railTopY) {
              pushCircleOutAABB(pos, rMinX, rMaxX, s.minZ, s.maxZ, radius);
            }
          }
        } else {
          for (let side = 0; side < 2; side += 1) {
            const rMinZ = side === 0 ? s.minZ : s.maxZ - rt;
            const rMaxZ = side === 0 ? s.minZ + rt : s.maxZ;
            const rx = Math.max(s.minX, Math.min(pos.x, s.maxX));
            const frac = Math.max(0, Math.min(1, (rx - s.startCoord) / (s.endCoord - s.startCoord)));
            const railTopY = s.startY + (s.endY - s.startY) * frac + rh;
            if (bodyMinY < railTopY) {
              pushCircleOutAABB(pos, s.minX, s.maxX, rMinZ, rMaxZ, radius);
            }
          }
        }
      }
    }

    pos.x = Math.max(ARENA_BOUNDS.minX + radius, Math.min(ARENA_BOUNDS.maxX - radius, pos.x));
    pos.z = Math.max(ARENA_BOUNDS.minZ + radius, Math.min(ARENA_BOUNDS.maxZ - radius, pos.z));
  }

  const tmpLosDelta = new THREE.Vector3();

  /**
   * 精确射线与所有实体掩体/高台/斜坡/地面的求交（供子弹、敌弹与敌人视线 LOS 检测共用）
   */
  function raycastSolid(origin, dir, maxDist = 80, ignoreTags = null) {
    let bestT = maxDist;
    let hasHit = false;
    let bestNx = 0;
    let bestNy = 1;
    let bestNz = 0;
    let bestTag = null;

    // 1. 检测地面 y = 0
    if (dir.y < -1e-5 && origin.y > 0) {
      const tG = -origin.y / dir.y;
      if (tG > 0.05 && tG < bestT) {
        const hx = origin.x + dir.x * tG;
        const hz = origin.z + dir.z * tG;
        if (hx >= -30 && hx <= 30 && hz >= -32 && hz <= 28) {
          bestT = tG;
          hasHit = true;
          bestNx = 0;
          bestNy = 1;
          bestNz = 0;
          bestTag = 'ground';
        }
      }
    }

    // 2. 检测高台顶面与 3 条金属斜坡（彻底杜绝子弹与敌方视线穿透斜坡）
    for (let i = 0; i < walkableSurfaces.length; i += 1) {
      const s = walkableSurfaces[i];
      if (s.type === 'deck') {
        if (Math.abs(dir.y) < 1e-5) continue;
        const tD = (s.y - origin.y) / dir.y;
        if (tD > 0.05 && tD < bestT) {
          const hx = origin.x + dir.x * tD;
          const hz = origin.z + dir.z * tD;
          if (hx >= s.minX && hx <= s.maxX && hz >= s.minZ && hz <= s.maxZ) {
            bestT = tD;
            hasHit = true;
            bestNx = 0;
            bestNy = dir.y < 0 ? 1 : -1;
            bestNz = 0;
            bestTag = 'deck';
          }
        }
      } else if (s.type === 'ramp') {
        const slope = (s.endY - s.startY) / (s.endCoord - s.startCoord);
        const origAxis = s.axis === 'z' ? origin.z : origin.x;
        const dirAxis = s.axis === 'z' ? dir.z : dir.x;
        const denom = dir.y - slope * dirAxis;
        if (Math.abs(denom) < 1e-5) continue;
        const tR = (s.startY - slope * s.startCoord - (origin.y - slope * origAxis)) / denom;
        if (tR > 0.05 && tR < bestT) {
          const hx = origin.x + dir.x * tR;
          const hz = origin.z + dir.z * tR;
          if (hx >= s.minX && hx <= s.maxX && hz >= s.minZ && hz <= s.maxZ) {
            bestT = tR;
            hasHit = true;
            const sign = denom < 0 ? 1 : -1;
            const invLen = 1 / Math.hypot(1, slope);
            bestNx = s.axis === 'x' ? -slope * invLen * sign : 0;
            bestNy = invLen * sign;
            bestNz = s.axis === 'z' ? -slope * invLen * sign : 0;
            bestTag = 'ramp';
          }
        }
      }
    }

    // 3. 检测所有实体 AABB（Slab 算法，零中间对象分配）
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
        const useEnter = tEnter > 0.05;
        const tHit = useEnter ? tEnter : tExit;
        if (tHit < bestT) {
          bestT = tHit;
          hasHit = true;
          bestTag = b.tag;
          if (useEnter) {
            if (tEnter === tminX) { bestNx = dir.x > 0 ? -1 : 1; bestNy = 0; bestNz = 0; }
            else if (tEnter === tminY) { bestNx = 0; bestNy = dir.y > 0 ? -1 : 1; bestNz = 0; }
            else { bestNx = 0; bestNy = 0; bestNz = dir.z > 0 ? -1 : 1; }
          } else {
            if (tExit === tmaxX) { bestNx = dir.x > 0 ? 1 : -1; bestNy = 0; bestNz = 0; }
            else if (tExit === tmaxY) { bestNx = 0; bestNy = dir.y > 0 ? 1 : -1; bestNz = 0; }
            else { bestNx = 0; bestNy = 0; bestNz = dir.z > 0 ? 1 : -1; }
          }
        }
      }
    }

    if (!hasHit) return null;
    return {
      distance: bestT,
      point: new THREE.Vector3(origin.x + dir.x * bestT, origin.y + dir.y * bestT, origin.z + dir.z * bestT),
      normal: new THREE.Vector3(bestNx, bestNy, bestNz),
      tag: bestTag,
    };
  }

  function hasLineOfSight(fromPos, toPos, ignoreTags = null) {
    tmpLosDelta.subVectors(toPos, fromPos);
    const dist = tmpLosDelta.length();
    if (dist < 0.05) return true;
    tmpLosDelta.divideScalar(dist);
    const hit = raycastSolid(fromPos, tmpLosDelta, dist - 0.12, ignoreTags);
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
