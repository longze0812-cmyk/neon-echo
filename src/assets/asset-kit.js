import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyWetSurfaceShader, wetShaderUniforms } from '../shaders.js';

/**
 * 为任意几何体执行三向盒式投影 UV（确保 ExtrudeGeometry 倒角、LatheGeometry 车削体与缩放构件无拉伸）
 */
export function boxProjectUV(geo, uvScale = 2.0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();

  const pos = g.attributes.position;
  const count = pos.count;
  const uvs = new Float32Array(count * 2);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  for (let i = 0; i < count; i += 3) {
    vA.fromBufferAttribute(pos, i);
    vB.fromBufferAttribute(pos, i + 1);
    vC.fromBufferAttribute(pos, i + 2);

    cb.subVectors(vC, vB);
    ab.subVectors(vA, vB);
    cb.cross(ab);

    const ax = Math.abs(cb.x);
    const ay = Math.abs(cb.y);
    const az = Math.abs(cb.z);

    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const x = pos.getX(idx);
      const y = pos.getY(idx);
      const z = pos.getZ(idx);

      let u = 0;
      let v = 0;
      if (ax >= ay && ax >= az) {
        u = z * uvScale;
        v = y * uvScale;
      } else if (ay >= ax && ay >= az) {
        u = x * uvScale;
        v = z * uvScale;
      } else {
        u = x * uvScale;
        v = y * uvScale;
      }
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (g !== geo) geo.dispose();
  return g;
}

/**
 * 为几何体写入统一线性顶点色与逐零件 PBR 金属度/粗糙度属性 (aMatProps)
 */
export function applyVertexColor(geo, rgb) {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const r = rgb[0];
  const g = rgb[1];
  const b = rgb[2];
  for (let i = 0; i < count; i++) {
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function applyMatProps(geo, metalness, roughness, emissiveFlag = 0.0, hazardFlag = 0.0) {
  const count = geo.attributes.position.count;
  const props = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    props[i * 4] = metalness;
    props[i * 4 + 1] = roughness;
    props[i * 4 + 2] = emissiveFlag;
    props[i * 4 + 3] = hazardFlag;
  }
  geo.setAttribute('aMatProps', new THREE.BufferAttribute(props, 4));
  return geo;
}

/**
 * 创建带真实硬表面倒角的长方体（中心位于原点）
 */
export function createBeveledBox(w, h, d, bevel = 0.008, bevelSegments = 2, uvScale = 2.2) {
  const b = Math.min(bevel, w * 0.28, h * 0.28, d * 0.34);
  const hw = Math.max(0.001, w * 0.5 - b);
  const hh = Math.max(0.001, h * 0.5 - b);
  const depth = Math.max(0.002, d - b * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: b > 0.0002,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  return boxProjectUV(geo, uvScale);
}

/**
 * 创建自定义 2D 轮廓挤出倒角零件（支持真实几何镂空 holes）
 */
export function createExtrudedProfile(
  outerPts,
  depth,
  {
    bevel = 0.006,
    bevelSegments = 2,
    holes = [],
    uvScale = 2.2,
    centerZ = true,
  } = {}
) {
  const shape = new THREE.Shape();
  outerPts.forEach(([x, y], idx) => {
    if (idx === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();

  for (const holePts of holes) {
    const hole = new THREE.Path();
    holePts.forEach(([x, y], idx) => {
      if (idx === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    });
    hole.closePath();
    shape.holes.push(hole);
  }

  const b = Math.min(bevel, depth * 0.35);
  const innerDepth = Math.max(0.002, depth - b * 2);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: b > 0.0002,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments,
    curveSegments: 2,
  });
  if (centerZ) {
    geo.translate(0, 0, -innerDepth * 0.5);
  }
  return boxProjectUV(geo, uvScale);
}

/**
 * 创建车削回转体（枪管台阶、制退器、涵道喷口、光学镜筒、液压缸套）
 */
export function createLathePart(profile, segments = 20, uvScale = 2.4) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  return boxProjectUV(geo, uvScale);
}

/**
 * 创建带真实弯曲路径的工业管线/电缆
 */
export function createCableTube(points3D, radius = 0.012, tubularSegments = 16, radialSegments = 8, uvScale = 4.0) {
  const curve = new THREE.CatmullRomCurve3(points3D.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return boxProjectUV(geo, uvScale);
}

/**
 * 统一合并同材质几何体（保留 position / normal / uv 以及可选的 color 属性）
 */
export function mergeNormalizedGeometries(geometries, keepColor = false, keepMatProps = false) {
  if (!geometries.length) return null;
  const prepared = [];
  for (const src of geometries) {
    const g = src.index ? src.toNonIndexed() : src.clone();
    src.dispose();

    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const uvArr = new Float32Array(g.attributes.position.count * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    }
    if (keepColor && !g.attributes.color) {
      applyVertexColor(g, [1, 1, 1]);
    }
    if (keepMatProps && !g.attributes.aMatProps) {
      applyMatProps(g, 0.5, 0.65, 0.0, 0.0);
    }

    for (const attrName of Object.keys(g.attributes)) {
      const allowed =
        attrName === 'position' ||
        attrName === 'normal' ||
        attrName === 'uv' ||
        (keepColor && attrName === 'color') ||
        (keepMatProps && attrName === 'aMatProps');
      if (!allowed) {
        g.deleteAttribute(attrName);
      }
    }
    prepared.push(g);
  }
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  return merged;
}

/**
 * 终极单 Draw Call 硬表面统一 PBR 路由表：
 * 将全部 15 种语义材质（枪钢/钛银/紫铜/烤漆/聚合物/黑黄警示条纹/5色HDR微发光灯）
 * 统一合批至单一 MeshStandardMaterial (heroPbr)，通过 aMatProps = vec4(metalness, roughness, emissiveFlag, hazardFlag)
 * 完整保留每颗零件的物理金属度、粗糙度、湿滑法线、斜纹警示与选择性 Bloom，每个刚体子装配仅耗 1 Draw Call！
 */
const HERO_STYLE_ROUTING = {
  gunmetal: { bucket: 'heroPbr', color: [0.96, 1.08, 1.22], pbr: [0.88, 0.56, 0.0, 0.0] },
  titanium: { bucket: 'heroPbr', color: [1.94, 2.08, 2.24], pbr: [0.94, 0.40, 0.0, 0.0] },
  copperCoil: { bucket: 'heroPbr', color: [2.38, 1.24, 0.56], pbr: [0.92, 0.44, 0.0, 0.0] },
  ribbedSteel: { bucket: 'heroPbr', color: [0.82, 0.92, 1.04], pbr: [0.80, 0.64, 0.0, 0.0] },
  armorSlate: { bucket: 'heroPbr', color: [1.20, 1.34, 1.50], pbr: [0.42, 0.64, 0.0, 0.0] },
  armorLight: { bucket: 'heroPbr', color: [1.76, 1.90, 2.04], pbr: [0.34, 0.58, 0.0, 0.0] },
  polymerDark: { bucket: 'heroPbr', color: [0.48, 0.54, 0.64], pbr: [0.16, 0.90, 0.0, 0.0] },
  accentOrange: { bucket: 'heroPbr', color: [2.45, 0.98, 0.16], pbr: [0.28, 0.60, 0.0, 0.0] },
  darkLens: { bucket: 'heroPbr', color: [0.05, 0.08, 0.13], pbr: [0.24, 0.12, 0.0, 0.0] },
  hazardStripe: { bucket: 'heroPbr', color: [1.0, 1.0, 1.0], pbr: [0.26, 0.64, 0.0, 1.0] },

  emissiveCyan: { bucket: 'heroPbr', color: [0.04, 1.55, 1.95], pbr: [0.0, 0.20, 1.0, 0.0] },
  emissiveRed: { bucket: 'heroPbr', color: [2.35, 0.14, 0.28], pbr: [0.0, 0.20, 1.0, 0.0] },
  emissiveAmber: { bucket: 'heroPbr', color: [2.15, 0.96, 0.12], pbr: [0.0, 0.20, 1.0, 0.0] },
  emissiveMagenta: { bucket: 'heroPbr', color: [2.18, 0.16, 1.05], pbr: [0.0, 0.20, 1.0, 0.0] },
  emissiveWarmWhite: { bucket: 'heroPbr', color: [2.05, 1.88, 1.52], pbr: [0.0, 0.20, 1.0, 0.0] },
};

/**
 * 刚体子装配几何体收集器：自动将语义零件按物理材质合批并烘焙顶点色与 PBR 属性，极大压缩 Draw Calls
 */
export class PartCollector {
  constructor() {
    this.buckets = new Map();
    this._mat = new THREE.Matrix4();
    this._pos = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._euler = new THREE.Euler();
    this._scale = new THREE.Vector3();
  }

  add(materialKey, geometry, { pos = null, rot = null, scale = null, uvScale = null } = {}) {
    let g = geometry;
    if (uvScale !== null) {
      g = boxProjectUV(g, uvScale);
    }
    if (pos || rot || scale) {
      this._pos.set(pos ? pos[0] : 0, pos ? pos[1] : 0, pos ? pos[2] : 0);
      this._euler.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0);
      this._quat.setFromEuler(this._euler);
      this._scale.set(scale ? scale[0] : 1, scale ? scale[1] : 1, scale ? scale[2] : 1);
      this._mat.compose(this._pos, this._quat, this._scale);
      g.applyMatrix4(this._mat);
    }

    const route = HERO_STYLE_ROUTING[materialKey];
    const bucketKey = route ? route.bucket : materialKey;
    if (route && route.color) {
      applyVertexColor(g, route.color);
    }
    if (route && route.pbr) {
      applyMatProps(g, route.pbr[0], route.pbr[1], route.pbr[2], route.pbr[3]);
    }

    if (!this.buckets.has(bucketKey)) {
      this.buckets.set(bucketKey, []);
    }
    this.buckets.get(bucketKey).push(g);
    return this;
  }

  addBox(materialKey, w, h, d, opts = {}) {
    const bevel = opts.bevel ?? Math.min(w, h, d) * 0.14;
    const g = createBeveledBox(w, h, d, bevel, opts.bevelSegments ?? 2, opts.uvScale ?? 2.4);
    return this.add(materialKey, g, opts);
  }

  addCyl(materialKey, rTop, rBot, h, segs = 16, opts = {}) {
    const g = boxProjectUV(new THREE.CylinderGeometry(rTop, rBot, h, segs), opts.uvScale ?? 2.6);
    return this.add(materialKey, g, opts);
  }

  exportMergedBuckets() {
    const out = [];
    for (const [key, geos] of this.buckets.entries()) {
      if (!geos.length) continue;
      const keepColor = key === 'heroPbr' || key === 'heroEmissive';
      const keepMatProps = key === 'heroPbr';
      const merged = mergeNormalizedGeometries(geos, keepColor, keepMatProps);
      if (merged) out.push({ key, geometry: merged });
    }
    this.buckets.clear();
    return out;
  }

  buildInto(parentGroup, materials, { castShadow = true, receiveShadow = true, namePrefix = 'part' } = {}) {
    const meshes = [];
    for (const { key, geometry } of this.exportMergedBuckets()) {
      const mat = materials[key];
      if (!mat) {
        geometry.dispose();
        continue;
      }
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.name = `${namePrefix}_${key}`;
      const isEmissive = key === 'heroEmissive' || key.includes('Glass');
      mesh.castShadow = castShadow && key === 'heroPbr';
      mesh.receiveShadow = receiveShadow && !isEmissive;
      parentGroup.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  }
}

/**
 * Canvas 2D 黑黄工业斜纹警示带纹理（带做旧磨损与细微边框）
 */
function createHazardStripeTexture(anisotropy = 4) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#181a1e';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#e69516';
  const step = 64;
  for (let x = -size; x < size * 2; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, size);
    ctx.lineTo(x + step * 0.48, size);
    ctx.lineTo(x + step * 0.48 + size, 0);
    ctx.lineTo(x + size, 0);
    ctx.closePath();
    ctx.fill();
  }

  for (let i = 0; i < 160; i++) {
    const sx = (i * 193) % size;
    const sy = (i * 317) % size;
    const sw = 6 + (i % 20);
    const sh = 2 + (i % 4);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(18, 22, 28, 0.36)' : 'rgba(255, 224, 165, 0.14)';
    ctx.fillRect(sx, sy, sw, sh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 创建工业编号与战术铭牌贴花（Canvas 2D 专用文字/编号纹理）
 */
export function createStencilDecalTexture({
  width = 512,
  height = 160,
  bg = '#151c24',
  border = '#00d8f0',
  accent = '#ff8c24',
  kicker = 'MIL-SPEC // NEON-ECHO',
  title = 'NX-77 PULSE',
  sub = 'CAL 6.8MM HV · SN-0419',
  showHazardBar = false,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let x = 20; x < width; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  if (showHazardBar) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(8, height - 24, width - 16, 16);
    ctx.clip();
    ctx.fillStyle = '#141210';
    ctx.fillRect(8, height - 24, width - 16, 16);
    ctx.fillStyle = accent;
    for (let sx = -20; sx < width + 20; sx += 24) {
      ctx.beginPath();
      ctx.moveTo(sx, height - 8);
      ctx.lineTo(sx + 10, height - 8);
      ctx.lineTo(sx + 20, height - 24);
      ctx.lineTo(sx + 10, height - 24);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.strokeStyle = border;
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, width - 10, height - 10);

  ctx.fillStyle = accent;
  ctx.fillRect(14, 16, 8, showHazardBar ? height - 48 : height - 32);

  ctx.font = '700 20px "Cascadia Code", Consolas, monospace';
  ctx.fillStyle = border;
  ctx.fillText(kicker, 34, 42);

  ctx.font = '700 42px "Cascadia Code", Consolas, "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#e8f4ff';
  ctx.fillText(title, 34, 92);

  ctx.font = '600 18px "Cascadia Code", Consolas, monospace';
  ctx.fillStyle = '#92b0c6';
  ctx.fillText(sub, 34, showHazardBar ? height - 34 : height - 22);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 4 类英雄资产共享合批湿滑 PBR 材质库
 * 全部主体均使用 MeshStandardMaterial + GPU 烘焙 PBR 贴图 + applyWetSurfaceShader
 */
export function createHeroMaterials(bakedAssets) {
  const { pbr } = bakedAssets;
  const hazardTex = createHazardStripeTexture(8);

  // 1. 统一湿滑 CNC 硬表面 PBR 材质（逐顶点 metalness + roughness + 线性色值，单 Draw Call 呈现全套金属/烤漆/聚合物层次）
  const heroPbr = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: pbr.brushedSteel.map,
      roughnessMap: pbr.brushedSteel.roughnessMap,
      normalMap: pbr.brushedSteel.normalMap,
      normalScale: new THREE.Vector2(0.50, 0.50),
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 1.58,
    }),
    { wetness: 0.64, rainStreakStrength: 0.15, splashHeight: 0.2, useVertexPbrProps: true }
  );

  // 2. 黑黄斜纹警示装甲（哨戒炮三脚液压腿、干扰塔基座裙板）
  const hazardStripe = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughnessMap: pbr.brushedSteel.roughnessMap,
      normalMap: pbr.brushedSteel.normalMap,
      normalScale: new THREE.Vector2(0.50, 0.50),
      metalness: 0.26,
      roughness: 0.64,
      envMapIntensity: 1.15,
    }),
    { wetness: 0.68, rainStreakStrength: 0.16, splashHeight: 0.3 }
  );

  // 3. 统一 HDR 顶点色微发光指示灯合批材质（单 Draw Call 呈现青/红/琥珀/洋红/暖白精准溢光）
  const heroEmissive = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    toneMapped: true,
  });

  // 4. 光学反射镜片 / 约束玻璃罩
  const opticGlass = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      color: 0x2688a8,
      roughnessMap: pbr.frostedGlass.roughnessMap,
      normalMap: pbr.frostedGlass.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      metalness: 0.12,
      roughness: 0.12,
      transparent: true,
      opacity: 0.30,
      envMapIntensity: 2.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    { wetness: 0.78, rainStreakStrength: 0.25, frostedGlass: true }
  );

  const containmentGlass = applyWetSurfaceShader(
    new THREE.MeshStandardMaterial({
      color: 0x6ab4cc,
      map: pbr.frostedGlass.map,
      roughnessMap: pbr.frostedGlass.roughnessMap,
      normalMap: pbr.frostedGlass.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      metalness: 0.1,
      roughness: 0.50,
      transparent: true,
      opacity: 0.34,
      envMapIntensity: 1.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    { wetness: 0.84, rainStreakStrength: 0.45, frostedGlass: true }
  );

  return {
    heroPbr,
    hazardStripe,
    heroEmissive,
    opticGlass,
    containmentGlass,
    armorLight: heroPbr,
    armorSlate: heroPbr,
    dispose() {
      hazardTex.dispose();
    },
  };
}

/**
 * 红色预警激光细束着色器（锐利纤细激光红线，符合铁律 #3）
 */
export function createLaserBeamMaterial(colorHex = 0xff1634, opacity = 0.72) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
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
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uCharge;
      varying vec2 vUv;
      void main() {
        float along = pow(1.0 - vUv.y, mix(1.85, 0.85, uCharge)) * smoothstep(0.0, 0.02, vUv.y);
        float freq = mix(42.0, 76.0, uCharge);
        float speed = mix(14.0, 38.0, uCharge);
        float pulse = mix(0.86, 0.78, uCharge) + mix(0.14, 0.32, uCharge) * sin(vUv.y * freq - uTime * speed);
        float alpha = along * pulse * min(0.95, uOpacity + uCharge * 0.25);
        if (alpha < 0.005) discard;
        // 充能时强化高饱和猩红激光，避免过曝发白成粉棒
        vec3 hotCol = mix(uColor * 1.65, vec3(2.55, 0.10, 0.20), uCharge * 0.88);
        gl_FragColor = vec4(hotCol * (1.0 + uCharge * 0.55), alpha);
      }
    `,
  });
}

/**
 * 无人机涵道推进等离子尾流着色器（自然柔和衰减，无硬边截断）
 */
export function createThrusterPlumeMaterial(colorHex = 0x00d8f8, opacity = 0.34) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float rim = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float fromNozzle = 1.0 - vUv.y;
        float fade = smoothstep(0.0, 0.14, fromNozzle) * pow(1.0 - fromNozzle, 2.35);
        float rings = 0.78 + 0.22 * sin(fromNozzle * 24.0 - uTime * 16.0);
        float alpha = fade * (0.30 + 0.70 * rim) * rings * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor * (1.15 + 0.45 * fade), alpha);
      }
    `,
  });
}

/**
 * 信号干扰塔高饱和琥珀/洋红脉冲呼吸能量核着色器
 */
export function createJammerCoreMaterial() {
  return new THREE.ShaderMaterial({
    transparent: false,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColorA: { value: new THREE.Color(0xff7208) },
      uColorB: { value: new THREE.Color(0xff147a) },
      uHitFlash: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPosW = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uHitFlash;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;

      void main() {
        vec3 V = normalize(cameraPosition - vPosW);
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), V)), 1.75);

        float breath = 0.82 + 0.22 * sin(uTime * 2.8);
        float wave1 = smoothstep(0.60, 0.99, sin(vUv.y * 26.0 - uTime * 4.4));
        float wave2 = smoothstep(0.78, 0.995, sin(vUv.y * 54.0 + uTime * 6.2));
        float spiral = 0.5 + 0.5 * sin(vUv.x * 18.8495 + vUv.y * 16.0 - uTime * 3.2);
        float cellGrid = smoothstep(0.84, 0.98, abs(sin(vUv.x * 37.699))) * 0.35;

        float blendFactor = clamp(0.30 + 0.46 * spiral + 0.38 * wave1, 0.0, 1.0);
        vec3 baseCol = mix(uColorA, uColorB, blendFactor);
        vec3 hotCore = vec3(1.0, 0.90, 0.65);

        vec3 col = mix(baseCol, hotCore, wave2 * 0.46 + fresnel * 0.28);
        float energy = (1.32 + wave1 * 0.92 + wave2 * 0.72 + fresnel * 0.80 + cellGrid) * breath;
        vec3 finalCol = col * energy;

        if (uHitFlash > 0.005) {
          float arc = 0.5 + 0.5 * sin(vUv.y * 74.0 + uTime * 36.0);
          vec3 flashCol = mix(vec3(0.45, 1.65, 2.15), vec3(2.25, 1.95, 1.55), 0.35 + 0.65 * arc);
          finalCol = mix(finalCol, flashCol * (0.95 + fresnel * 0.75), clamp(uHitFlash * 0.68, 0.0, 1.0));
        }

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}
