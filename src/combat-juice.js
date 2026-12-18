import * as THREE from 'three';
import { wetShaderUniforms } from './shaders.js';
import { createLathePart, mergeNormalizedGeometries } from './assets/asset-kit.js';

const MAX_SHELLS = 48;
const MAX_TRACERS = 18;
const MAX_SPARKS = 260;
const MAX_IMPACTS = 24;
const MAX_SMOKE = 72;
const MAX_ENEMY_BOLTS = 32;
const MAX_SHOCKWAVES = 14;
const MAX_DEBRIS = 64;

const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const UP_VEC = new THREE.Vector3(0, 1, 0);
const FWD_Z = new THREE.Vector3(0, 0, 1);
const NEG_Z = new THREE.Vector3(0, 0, -1);

/**
 * 构建 3D 立体交叉枪口能量焰几何体（前向 4 片交叉星瓣 + 左右制退器 4 片侧向泄气翼，合并为单 Draw Call）
 */
function buildMuzzleFlashGeometry() {
  const planes = [];

  // 1. 前向 4 片细长锐利交叉等离子枪火舌（绕 Z 轴 0°/45°/90°/135°）
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 4;
    const g = new THREE.PlaneGeometry(0.27, 0.068);
    g.translate(0.135, 0, 0);
    g.rotateY(Math.PI * 0.5);
    g.rotateZ(angle);
    planes.push(g);
  }

  // 2. 制退器左右双侧对称泄气焰翼（清晰凸显 NX-77 多腔侧向制退器高能喷射轮廓）
  for (const side of [-1, 1]) {
    for (const tilt of [-0.36, 0.36]) {
      const g = new THREE.PlaneGeometry(0.165, 0.044);
      g.translate(0.082, 0, 0);
      if (side < 0) {
        g.rotateY(Math.PI);
      }
      g.rotateY(side * 0.26);
      g.rotateX(tilt);
      g.translate(side * 0.015, 0.0, 0.024);
      planes.push(g);
    }
  }

  return mergeNormalizedGeometries(planes, false, false);
}

function createMuzzleFlashMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uIntensity: { value: 0.0 },
      uSeed: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      uniform float uSeed;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        if (uIntensity <= 0.01) discard;
        // vUv.x: 0(枪口根部) -> 1(火焰尖端), vUv.y: 0..1(火焰宽度)
        float along = vUv.x;
        float across = abs(vUv.y * 2.0 - 1.0);

        // 沿长度收缩成锐利锯齿等离子尖舌，杜绝白雾团糊边！
        float n1 = noise(vec2(along * 9.0 - uSeed * 5.0, vUv.y * 6.0 + uSeed * 11.0));
        float n2 = noise(vec2(along * 18.0 + uSeed * 3.0, vUv.y * 14.0));
        float taper = mix(0.76, 0.04, pow(along, 0.62));
        float widthMask = smoothstep(taper + n1 * 0.16, taper * 0.10, across);
        float lenMask = smoothstep(0.0, 0.05, along) * smoothstep(1.0, 0.22 + n2 * 0.22, along);

        float spine = exp(-along * 3.8) * exp(-across * across * 16.0);
        float flame = (widthMask * lenMask * (0.58 + 0.50 * n1) + spine * 1.15) * uIntensity;
        if (flame < 0.025) discard;

        // 高饱和电青外缘 -> 冰蓝中层 -> 极细炽白中脊（克制 HDR 峰值避免 Bloom 糊成大白球）
        vec3 outerCyan = vec3(0.04, 0.92, 1.75);
        vec3 midPlasma = vec3(0.32, 1.48, 2.05);
        vec3 whiteSpine = vec3(1.85, 2.15, 2.35);
        vec3 col = mix(outerCyan, midPlasma, smoothstep(0.15, 0.62, flame));
        col = mix(col, whiteSpine, smoothstep(0.45, 1.10, spine * uIntensity));

        gl_FragColor = vec4(col * clamp(flame, 0.0, 1.35), clamp(flame * 0.88, 0.0, 0.95));
      }
    `,
  });
}

function buildTracerGeometry() {
  // 交叉双片细长流光体（沿 -Z 方向 [0 -> -1]，任意角度观看均饱满锐利）
  const p1 = new THREE.PlaneGeometry(0.026, 1.0);
  p1.rotateX(Math.PI * 0.5);
  p1.translate(0, 0, -0.5);

  const p2 = new THREE.PlaneGeometry(0.026, 1.0);
  p2.rotateX(Math.PI * 0.5);
  p2.rotateZ(Math.PI * 0.5);
  p2.translate(0, 0, -0.5);

  return mergeNormalizedGeometries([p1, p2], false, false);
}

function createTracerMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(0.25, 0.92, 1.0);
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        float across = abs(vUv.x * 2.0 - 1.0);
        float coreLine = exp(-across * across * 9.5);
        float halo = exp(-across * across * 2.4) * 0.55;
        // 头部炽亮、尾部自然拖尾淡出
        float along = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float headBoost = smoothstep(0.45, 0.92, vUv.y);
        float alpha = (coreLine + halo) * along;
        if (alpha < 0.015) discard;
        vec3 col = mix(vInstColor * 1.9, vec3(2.8, 2.95, 3.0), coreLine * (0.45 + 0.55 * headBoost));
        gl_FragColor = vec4(col * (0.85 + 0.65 * headBoost), clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

function buildSparkGeometry() {
  // 沿 +Z 拉长的纤细锐利双翼火花丝（电弧飞溅质感）
  const p1 = new THREE.PlaneGeometry(0.011, 0.30);
  p1.rotateX(Math.PI * 0.5);

  const p2 = new THREE.PlaneGeometry(0.011, 0.30);
  p2.rotateX(Math.PI * 0.5);
  p2.rotateZ(Math.PI * 0.5);

  return mergeNormalizedGeometries([p1, p2], false, false);
}

function createSparkMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(1.0, 0.72, 0.22);
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        float across = abs(vUv.x * 2.0 - 1.0);
        float along = abs(vUv.y * 2.0 - 1.0);
        float core = exp(-across * across * 10.0) * smoothstep(1.0, 0.08, along);
        float tip = smoothstep(0.0, 0.78, vUv.y);
        float alpha = core * (0.65 + 0.35 * tip);
        if (alpha < 0.02) discard;
        // 保留高饱和炽金/电青火花原色，仅最尖端白热
        vec3 col = mix(vInstColor * 1.85, vec3(2.3, 2.25, 2.05), core * tip * 0.35);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

function createImpactFlashMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(0.35, 0.95, 1.0);
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float core = exp(-r * r * 18.0);
        float ring = exp(-pow((r - 0.58) * 10.5, 2.0)) * 0.62;
        float crossA = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 2.6) * 0.72;
        float crossB = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 2.6) * 0.55;
        float mask = smoothstep(1.0, 0.74, r);
        float glow = (core * 0.95 + ring + crossA + crossB) * mask;
        if (glow < 0.02) discard;
        vec3 col = mix(vInstColor * 1.55, vec3(2.2, 2.25, 2.15), clamp(core * 0.7, 0.0, 1.0));
        gl_FragColor = vec4(col * glow, clamp(glow * 0.85, 0.0, 0.92));
      }
    `,
  });
}

function createSmokeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(0.42, 0.58, 0.68);
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vInstColor;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0) discard;
        float n = noise(vUv * 4.5 + vec2(uTime * 0.25, -uTime * 0.35)) * 0.65
                + noise(vUv * 9.0 - vec2(uTime * 0.3, uTime * 0.2)) * 0.35;
        float radial = smoothstep(1.0, 0.12, r);
        // 借用 vInstColor 亮度编码生命周期透明度，零额外 instanced attribute
        float fade = clamp(max(vInstColor.r, max(vInstColor.g, vInstColor.b)), 0.0, 1.0);
        float alpha = radial * (0.48 + 0.52 * n) * fade * 0.42;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(vInstColor / max(0.08, fade) * 0.85, alpha);
      }
    `,
  });
}

function buildEnemyBoltGeometry() {
  // 高速发光敌方等离子梭形弹（双交叉发光刃 + 细长流光核，任何视角都醒目锐利）
  const p1 = new THREE.PlaneGeometry(0.085, 0.78);
  p1.rotateX(Math.PI * 0.5);
  const p2 = new THREE.PlaneGeometry(0.085, 0.78);
  p2.rotateX(Math.PI * 0.5);
  p2.rotateZ(Math.PI * 0.5);
  return mergeNormalizedGeometries([p1, p2], false, false);
}

function createEnemyBoltMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(1.0, 0.16, 0.28);
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        float across = abs(vUv.x * 2.0 - 1.0);
        float along = vUv.y;
        float core = exp(-across * across * 14.0) * smoothstep(0.0, 0.25, along) * smoothstep(1.0, 0.65, along);
        float halo = exp(-across * across * 3.0) * smoothstep(0.0, 0.35, along) * smoothstep(1.0, 0.15, along) * 0.65;
        float alpha = core + halo;
        if (alpha < 0.015) discard;
        vec3 col = mix(vInstColor * 2.1, vec3(2.8, 1.85, 1.45), clamp(core * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

function createShockwaveMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(1.0, 0.55, 0.15);
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vInstColor;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);

        // 噪声扰动爆震波纹：告别光滑白圈，呈现真实撕裂电浆冲击锋面！
        float n = noise(vec2(cos(ang) * 3.8 + 4.0, sin(ang) * 3.8 + 4.0)) * 0.55
                + noise(vec2(ang * 4.5, r * 12.0)) * 0.45;
        float rDistort = r + (n - 0.5) * 0.085;

        float razorWave = exp(-pow((rDistort - 0.84) * 26.0, 2.0)) * (0.65 + 0.55 * n);
        float innerArc = exp(-pow((rDistort - 0.60) * 30.0, 2.0)) * smoothstep(0.32, 0.82, n) * 0.48;
        float rays = pow(abs(sin(ang * 14.0 + n * 4.0)), 6.0) * smoothstep(0.92, 0.25, r) * smoothstep(0.10, 0.35, r) * 0.34;
        float fade = clamp(max(vInstColor.r, max(vInstColor.g, vInstColor.b)), 0.0, 1.0);
        vec3 baseCol = vInstColor / max(0.05, fade);

        float intensity = (razorWave * 1.25 + innerArc + rays) * fade;
        if (intensity < 0.015) discard;
        vec3 col = mix(baseCol * 1.75, vec3(2.3, 1.65, 1.15), razorWave * 0.45);
        gl_FragColor = vec4(col * intensity, clamp(intensity * 0.78, 0.0, 0.88));
      }
    `,
  });
}

function buildShellGeometry() {
  // 精致写实比例 6.8mm 脉冲弹壳车削外形（长 2.9cm，带底缘抽取槽与瓶口缩颈，近距绝不粗笨出戏）
  const profile = [
    [0.0044, -0.0145],
    [0.0048, -0.0132],
    [0.0036, -0.0118],
    [0.0046, -0.0104],
    [0.0044, 0.0055],
    [0.0034, 0.0098],
    [0.0032, 0.0145],
    [0.0024, 0.0145],
  ];
  const geo = createLathePart(profile, 10, 10.0);
  geo.rotateZ(Math.PI * 0.5); // 令弹壳长轴沿 X
  return geo;
}

/**
 * 构建阶段 3 全套池化特效与打击感反馈系统
 * 新增总 Draw Calls：枪口焰 2 + 弹壳 1 + 曳光 1 + 火花 1 + 冲击闪光 1 + 轻烟 1 = 7 DC
 */
export function createCombatJuiceSystem({ scene, camera, fpsRifle, stage2, audio }) {
  const fxRoot = new THREE.Group();
  fxRoot.name = 'Stage3_CombatVFX';
  scene.add(fxRoot);

  const rifleAsset = fpsRifle || stage2?.assets?.fpsRifle;
  const legacyJammer = stage2?.assets?.signalJammer || null;
  const legacyDrone = stage2?.assets?.patrolDrone || null;
  const legacyTurret = stage2?.assets?.sentryTurret || null;

  // =========================================================================
  // 1. 枪口立体动态能量焰 + 炽白核心 + 瞬态 PointLight（挂于 rifleAsset.muzzlePoint）
  // =========================================================================
  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.name = 'MuzzleFlashRig';
  muzzleFlashGroup.visible = false;
  rifleAsset.muzzlePoint.add(muzzleFlashGroup);

  const flashGeo = buildMuzzleFlashGeometry();
  const flashMat = createMuzzleFlashMaterial();
  const flashMesh = new THREE.Mesh(flashGeo, flashMat);
  flashMesh.frustumCulled = false;
  flashMesh.renderOrder = 10;
  muzzleFlashGroup.add(flashMesh);

  const coreFlashGeo = new THREE.IcosahedronGeometry(0.016, 1);
  const coreFlashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.45, 2.05, 2.35),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
  const coreFlashMesh = new THREE.Mesh(coreFlashGeo, coreFlashMat);
  coreFlashMesh.position.set(0, 0, -0.018);
  coreFlashMesh.frustumCulled = false;
  coreFlashMesh.renderOrder = 11;
  muzzleFlashGroup.add(coreFlashMesh);

  // 枪口瞬态照明点光（克制照亮枪身拉丝金属与前方湿滑地面，不洗白护木）
  const muzzleLight = new THREE.PointLight(0x46e4ff, 0, 7.2, 1.7);
  muzzleLight.position.set(0.02, 0.095, -0.58);
  rifleAsset.group.add(muzzleLight);

  // 弹着点 & 爆炸共享瞬态照明点光（1 盏灯复用，杜绝多余 PointLight 着色器开销）
  const impactLight = new THREE.PointLight(0x64ecff, 0, 6.0, 1.85);
  impactLight.position.set(0, -50, 0);
  fxRoot.add(impactLight);

  let muzzleFlashTimer = 0;
  let muzzleFlashDuration = 0.062;
  let muzzleLightIntensity = 0;
  let impactLightIntensity = 0;
  let impactLightDecay = 24.0;

  // 世界空间受击闪白（驱动 shaders.js uHitFlashOrigin，0 额外 DC！）
  let hitFlashTimer = 0;
  let hitFlashMaxTime = 0.14;

  // 屏幕微震
  let shakeIntensity = 0;
  let shakeTime = 0;
  const shakeOffset = new THREE.Vector3();

  // =========================================================================
  // 2. 物理抛壳对象池（InstancedMesh, 48 发）
  // =========================================================================
  const shellGeo = buildShellGeometry();
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xeec05e,
    metalness: 0.90,
    roughness: 0.20,
    emissive: new THREE.Color(0xe07a1c),
    emissiveIntensity: 0.44,
    envMapIntensity: 2.1,
  });
  const shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, MAX_SHELLS);
  shellMesh.name = 'ShellCasingPool';
  shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shellMesh.frustumCulled = false;
  shellMesh.castShadow = false;
  shellMesh.receiveShadow = true;
  fxRoot.add(shellMesh);

  const shells = Array.from({ length: MAX_SHELLS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    age: 0,
    maxAge: 6.5,
    bounces: 0,
    soundPlayed: false,
    resting: false,
  }));
  let shellCursor = 0;
  for (let i = 0; i < MAX_SHELLS; i += 1) {
    shellMesh.setMatrixAt(i, ZERO_MATRIX);
  }
  shellMesh.instanceMatrix.needsUpdate = true;

  // =========================================================================
  // 3. 脉冲曳光弹道对象池（InstancedMesh, 16 条）
  // =========================================================================
  const tracerGeo = buildTracerGeometry();
  const tracerMat = createTracerMaterial();
  const tracerMesh = new THREE.InstancedMesh(tracerGeo, tracerMat, MAX_TRACERS);
  tracerMesh.name = 'PulseTracerPool';
  tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tracerMesh.frustumCulled = false;
  tracerMesh.renderOrder = 8;
  fxRoot.add(tracerMesh);

  const tracers = Array.from({ length: MAX_TRACERS }, () => ({
    active: false,
    start: new THREE.Vector3(),
    end: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    totalDist: 1,
    age: 0,
    maxAge: 0.085,
    color: new THREE.Color(0x38f2ff),
    thickness: 1.0,
  }));
  let tracerCursor = 0;
  const initColor = new THREE.Color(0x38f2ff);
  for (let i = 0; i < MAX_TRACERS; i += 1) {
    tracerMesh.setMatrixAt(i, ZERO_MATRIX);
    tracerMesh.setColorAt(i, initColor);
  }
  tracerMesh.instanceMatrix.needsUpdate = true;
  if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;

  // =========================================================================
  // 4. 命中放射状高能火花对象池（InstancedMesh, 180 颗）
  // =========================================================================
  const sparkGeo = buildSparkGeometry();
  const sparkMat = createSparkMaterial();
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.name = 'ImpactSparkPool';
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  sparkMesh.renderOrder = 9;
  fxRoot.add(sparkMesh);

  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 0.35,
    size: 1.0,
    color: new THREE.Color(0xffb438),
  }));
  let sparkCursor = 0;
  for (let i = 0; i < MAX_SPARKS; i += 1) {
    sparkMesh.setMatrixAt(i, ZERO_MATRIX);
    sparkMesh.setColorAt(i, initColor);
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

  // =========================================================================
  // 5. 弹着点能量冲击星芒环对象池（InstancedMesh, 16 个）
  // =========================================================================
  const impactGeo = new THREE.PlaneGeometry(0.46, 0.46);
  const impactMat = createImpactFlashMaterial();
  const impactMesh = new THREE.InstancedMesh(impactGeo, impactMat, MAX_IMPACTS);
  impactMesh.name = 'ImpactFlashPool';
  impactMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  impactMesh.frustumCulled = false;
  impactMesh.renderOrder = 9;
  fxRoot.add(impactMesh);

  const impacts = Array.from({ length: MAX_IMPACTS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    age: 0,
    maxAge: 0.11,
    roll: 0,
    baseScale: 1.0,
    color: new THREE.Color(0x58f6ff),
  }));
  let impactCursor = 0;
  for (let i = 0; i < MAX_IMPACTS; i += 1) {
    impactMesh.setMatrixAt(i, ZERO_MATRIX);
    impactMesh.setColorAt(i, initColor);
  }
  impactMesh.instanceMatrix.needsUpdate = true;
  if (impactMesh.instanceColor) impactMesh.instanceColor.needsUpdate = true;

  // =========================================================================
  // 6. 枪口与命中淡烟雾对象池（InstancedMesh, 48 团）
  // =========================================================================
  const smokeGeo = new THREE.PlaneGeometry(0.46, 0.46);
  const smokeMat = createSmokeMaterial();
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smokeMesh.name = 'GunSmokePool';
  smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 6;
  fxRoot.add(smokeMesh);

  const smokes = Array.from({ length: MAX_SMOKE }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 1.2,
    startScale: 0.4,
    endScale: 1.6,
    roll: 0,
    rollSpeed: 0,
    tint: new THREE.Color(0x6ba8c4),
  }));
  let smokeCursor = 0;
  for (let i = 0; i < MAX_SMOKE; i += 1) {
    smokeMesh.setMatrixAt(i, ZERO_MATRIX);
    smokeMesh.setColorAt(i, initColor);
  }
  smokeMesh.instanceMatrix.needsUpdate = true;
  if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;

  // =========================================================================
  // 7. 阶段 4 敌方高速发光能量弹池（InstancedMesh, 32 发）
  // =========================================================================
  const enemyBoltGeo = buildEnemyBoltGeometry();
  const enemyBoltMat = createEnemyBoltMaterial();
  const enemyBoltMesh = new THREE.InstancedMesh(enemyBoltGeo, enemyBoltMat, MAX_ENEMY_BOLTS);
  enemyBoltMesh.name = 'EnemyBoltPool';
  enemyBoltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  enemyBoltMesh.frustumCulled = false;
  enemyBoltMesh.renderOrder = 9;
  fxRoot.add(enemyBoltMesh);

  const enemyBolts = Array.from({ length: MAX_ENEMY_BOLTS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    prevPos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    damage: 10,
    age: 0,
    maxAge: 3.0,
    color: new THREE.Color(0xff1e3a),
    sourcePos: new THREE.Vector3(),
  }));
  let enemyBoltCursor = 0;
  for (let i = 0; i < MAX_ENEMY_BOLTS; i += 1) {
    enemyBoltMesh.setMatrixAt(i, ZERO_MATRIX);
    enemyBoltMesh.setColorAt(i, new THREE.Color(0xff1e3a));
  }
  enemyBoltMesh.instanceMatrix.needsUpdate = true;
  if (enemyBoltMesh.instanceColor) enemyBoltMesh.instanceColor.needsUpdate = true;

  // =========================================================================
  // 8. 阶段 4 爆炸冲击波光环池（InstancedMesh, 14 个）
  // =========================================================================
  const shockwaveGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const shockwaveMat = createShockwaveMaterial();
  const shockwaveMesh = new THREE.InstancedMesh(shockwaveGeo, shockwaveMat, MAX_SHOCKWAVES);
  shockwaveMesh.name = 'ExplosionShockwavePool';
  shockwaveMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shockwaveMesh.frustumCulled = false;
  shockwaveMesh.renderOrder = 10;
  fxRoot.add(shockwaveMesh);

  const shockwaves = Array.from({ length: MAX_SHOCKWAVES }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    age: 0,
    maxAge: 0.45,
    startRadius: 0.6,
    endRadius: 6.5,
    horizontal: false,
    roll: 0,
    color: new THREE.Color(0xff8420),
  }));
  let shockwaveCursor = 0;
  for (let i = 0; i < MAX_SHOCKWAVES; i += 1) {
    shockwaveMesh.setMatrixAt(i, ZERO_MATRIX);
    shockwaveMesh.setColorAt(i, initColor);
  }
  shockwaveMesh.instanceMatrix.needsUpdate = true;
  if (shockwaveMesh.instanceColor) shockwaveMesh.instanceColor.needsUpdate = true;

  // =========================================================================
  // 9. 阶段 4 爆炸飞溅焦黑金属残骸池（InstancedMesh, 64 块 — 焦黑冷钢质感，杜绝橘色纸片感！）
  // =========================================================================
  const debrisGeo = new THREE.BoxGeometry(0.10, 0.042, 0.16);
  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0x1b222c,
    metalness: 0.92,
    roughness: 0.28,
    emissive: new THREE.Color(0x3a1404),
    emissiveIntensity: 0.18,
    envMapIntensity: 1.4,
  });
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  debrisMesh.name = 'ExplosionDebrisPool';
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.frustumCulled = false;
  fxRoot.add(debrisMesh);

  const debris = Array.from({ length: MAX_DEBRIS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    scale: new THREE.Vector3(1, 1, 1),
    age: 0,
    maxAge: 3.2,
    floorY: 0.03,
  }));
  let debrisCursor = 0;
  for (let i = 0; i < MAX_DEBRIS; i += 1) {
    debrisMesh.setMatrixAt(i, ZERO_MATRIX);
  }
  debrisMesh.instanceMatrix.needsUpdate = true;

  // 复用临时数学对象，避免每帧分配垃圾
  const tmpMat = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const tmpBasisX = new THREE.Vector3();
  const tmpBasisY = new THREE.Vector3();
  const tmpBasisZ = new THREE.Vector3();

  let frozen = false;
  let activeCounts = { shells: 0, tracers: 0, sparks: 0, impacts: 0, smokes: 0, enemyBolts: 0, shockwaves: 0, debris: 0 };

  function triggerMuzzleFlash(intensity = 1.0) {
    muzzleFlashDuration = 0.068;
    muzzleFlashTimer = muzzleFlashDuration;
    muzzleLightIntensity = 11.2 * intensity;

    flashMat.uniforms.uIntensity.value = 1.05 * intensity;
    flashMat.uniforms.uSeed.value = Math.random() * 100.0;
    flashMesh.rotation.z = (Math.random() - 0.5) * 0.45;
    const s = 0.94 + Math.random() * 0.18;
    flashMesh.scale.set(s, s, 0.96 + Math.random() * 0.20);
    coreFlashMesh.scale.setScalar(0.85 + Math.random() * 0.25);
    coreFlashMat.opacity = 0.82;
    muzzleFlashGroup.visible = true;
    muzzleLight.intensity = muzzleLightIntensity;
  }

  function spawnShellCasing(ejectWorldPos, rifleWorldQuat, opts = {}) {
    const s = shells[shellCursor];
    shellCursor = (shellCursor + 1) % MAX_SHELLS;

    // 从抛壳窗右侧略微偏出生成，彻底避免穿模
    const rightDir = tmpBasisX.set(1, 0, 0).applyQuaternion(rifleWorldQuat).normalize();
    const upDir = tmpBasisY.set(0, 1, 0).applyQuaternion(rifleWorldQuat).normalize();
    const backDir = tmpBasisZ.set(0, 0, 1).applyQuaternion(rifleWorldQuat).normalize();

    s.active = true;
    s.age = 0;
    s.maxAge = opts.maxAge ?? 6.5;
    s.bounces = 0;
    s.soundPlayed = Boolean(opts.silent);
    s.resting = false;

    s.pos.copy(ejectWorldPos)
      .addScaledVector(rightDir, 0.036)
      .addScaledVector(upDir, 0.012);

    const rightSpeed = opts.rightSpeed ?? (1.15 + Math.random() * 0.55);
    const upSpeed = opts.upSpeed ?? (1.05 + Math.random() * 0.45);
    const backSpeed = opts.backSpeed ?? (0.18 + Math.random() * 0.35);

    s.vel.set(0, 0, 0)
      .addScaledVector(rightDir, rightSpeed)
      .addScaledVector(upDir, upSpeed)
      .addScaledVector(backDir, backSpeed);

    s.rot.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI,
      Math.random() * Math.PI
    );
    s.angVel.set(
      (Math.random() - 0.5) * 26,
      14 + Math.random() * 14,
      (Math.random() - 0.5) * 24
    );
    return s;
  }

  function spawnTracer(startPos, endPos, isWeakpoint = false) {
    const t = tracers[tracerCursor];
    tracerCursor = (tracerCursor + 1) % MAX_TRACERS;

    t.active = true;
    t.age = 0;
    t.maxAge = 0.088;
    t.start.copy(startPos);
    t.end.copy(endPos);
    t.dir.subVectors(endPos, startPos);
    t.totalDist = Math.max(0.25, t.dir.length());
    t.dir.divideScalar(t.totalDist);
    // 略前推起点，视觉上从枪口焰心顺畅贯出
    t.start.addScaledVector(t.dir, Math.min(0.08, t.totalDist * 0.15));
    t.totalDist = Math.max(0.2, t.start.distanceTo(t.end));
    t.color.setHex(isWeakpoint ? 0x58f8ff : 0x24dcff);
    t.thickness = isWeakpoint ? 1.38 : 1.08;
  }

  function spawnImpactSparks(hitPoint, hitNormal, kind = 'armor', count = 30) {
    const n = tmpDir.copy(hitNormal).normalize();
    // 构造切平面基向量
    const ref = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP_VEC;
    const tangent = new THREE.Vector3().crossVectors(ref, n).normalize();
    const bitangent = new THREE.Vector3().crossVectors(n, tangent).normalize();

    const weakPalette = [0xffa428, 0x24eeff, 0xff2c88, 0xffd258];
    const armorPalette = [0xff9a1e, 0xffc84e, 0xff6214, 0x52dcff];
    const envPalette = [0xffb448, 0x76d4ff, 0xff8424];
    const palette = kind === 'weakpoint' ? weakPalette : kind === 'armor' ? armorPalette : envPalette;

    for (let i = 0; i < count; i += 1) {
      const p = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;

      p.active = true;
      p.age = 0;
      p.maxAge = 0.19 + Math.random() * 0.24;
      p.pos.copy(hitPoint).addScaledVector(n, 0.025);

      const theta = Math.random() * Math.PI * 2;
      const spread = 0.22 + Math.random() * 0.95;
      const forward = 0.35 + Math.random() * 0.95;
      const speed = (kind === 'weakpoint' ? 5.2 : 4.2) + Math.random() * 7.8;

      p.vel.set(0, 0, 0)
        .addScaledVector(n, forward)
        .addScaledVector(tangent, Math.cos(theta) * spread)
        .addScaledVector(bitangent, Math.sin(theta) * spread)
        .normalize()
        .multiplyScalar(speed);
      p.vel.y += 0.8 + Math.random() * 1.4;

      p.size = (kind === 'weakpoint' ? 1.15 : 0.95) * (0.65 + Math.random() * 0.85);
      p.color.setHex(palette[i % palette.length]);
    }

    // 弹着点能量冲击星芒环
    const imp = impacts[impactCursor];
    impactCursor = (impactCursor + 1) % MAX_IMPACTS;
    imp.active = true;
    imp.age = 0;
    imp.maxAge = kind === 'weakpoint' ? 0.12 : 0.09;
    imp.pos.copy(hitPoint).addScaledVector(n, 0.04);
    imp.roll = Math.random() * Math.PI;
    imp.baseScale = kind === 'weakpoint' ? 0.88 : 0.68;
    imp.color.setHex(kind === 'weakpoint' ? 0x38e8ff : 0xff9a28);

    // 弹着点瞬态光照（克制高光，防止洗白目标贴图细节）
    if (impactLightIntensity < 6.0) {
      impactLight.position.copy(hitPoint).addScaledVector(n, 0.26);
      impactLight.color.setHex(kind === 'weakpoint' ? 0x48e4ff : 0xff9830);
      impactLight.distance = 5.4;
      impactLightIntensity = kind === 'weakpoint' ? 4.4 : 3.6;
      impactLightDecay = 24.0;
      impactLight.intensity = impactLightIntensity;
    }
  }

  function spawnEnemyBolt(origin, dir, opts = {}) {
    const b = enemyBolts[enemyBoltCursor];
    enemyBoltCursor = (enemyBoltCursor + 1) % MAX_ENEMY_BOLTS;

    const speed = opts.speed ?? 29.0;
    b.active = true;
    b.age = 0;
    b.maxAge = opts.maxAge ?? 2.8;
    b.pos.copy(origin);
    b.prevPos.copy(origin);
    b.sourcePos.copy(opts.sourcePos || origin);
    b.dir.copy(dir).normalize();
    b.vel.copy(b.dir).multiplyScalar(speed);
    b.damage = opts.damage ?? 10;
    b.color.setHex(opts.colorHex ?? 0xff1e3a);
    return b;
  }

  function spawnShockwave(centerPos, opts = {}) {
    const sw = shockwaves[shockwaveCursor];
    shockwaveCursor = (shockwaveCursor + 1) % MAX_SHOCKWAVES;

    sw.active = true;
    sw.age = 0;
    sw.maxAge = opts.maxAge ?? 0.44;
    sw.pos.copy(centerPos);
    sw.startRadius = opts.startRadius ?? 0.7;
    sw.endRadius = opts.endRadius ?? 7.2;
    sw.horizontal = Boolean(opts.horizontal);
    sw.roll = Math.random() * Math.PI * 2;
    sw.color.setHex(opts.colorHex ?? 0xff7c18);
    return sw;
  }

  /**
   * 震撼粒子大爆炸（适用于信号干扰塔、巡逻无人机、自动哨戒炮摧毁）
   */
  function spawnExplosion(centerPos, opts = {}) {
    const {
      isJammer = false,
      scale = 1.0,
      silent = false,
      floorY = 0.03,
    } = opts;

    const sparkCount = isJammer ? 132 : 64;
    const palette = isJammer
      ? [0xff9a1a, 0xff2c82, 0x32f4ff, 0xffd250, 0xff5a12]
      : [0xff9622, 0xffc84a, 0xff4218, 0x48e8ff];

    // 1. 全向高能火花瀑布爆发（长丝飞溅，强化爆心冲击感）
    for (let i = 0; i < sparkCount; i += 1) {
      const p = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;

      p.active = true;
      p.age = 0;
      p.maxAge = (isJammer ? 0.58 : 0.36) + Math.random() * 0.44;
      p.pos.copy(centerPos);
      p.pos.x += (Math.random() - 0.5) * 0.65 * scale;
      p.pos.y += (Math.random() - 0.35) * 1.1 * scale;
      p.pos.z += (Math.random() - 0.5) * 0.65 * scale;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (isJammer ? 9.0 : 5.6) + Math.random() * (isJammer ? 14.0 : 8.8);
      p.vel.set(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.abs(Math.cos(phi)) * speed * 0.82 + 2.2 * scale,
        Math.sin(phi) * Math.sin(theta) * speed
      );
      p.size = (isJammer ? 2.1 : 1.4) * (0.72 + Math.random() * 0.92);
      p.color.setHex(palette[i % palette.length]);
    }

    // 2. 双层噪声扰动冲击波光环（水平扩散波 + 倾斜电浆爆震锋面）
    spawnShockwave(centerPos, {
      startRadius: 1.0 * scale,
      endRadius: (isJammer ? 12.2 : 6.2) * scale,
      maxAge: isJammer ? 0.52 : 0.36,
      horizontal: true,
      colorHex: isJammer ? 0xff7618 : 0xff9228,
    });
    spawnShockwave(centerPos, {
      startRadius: 0.7 * scale,
      endRadius: (isJammer ? 8.0 : 4.4) * scale,
      maxAge: isJammer ? 0.42 : 0.30,
      horizontal: false,
      colorHex: isJammer ? 0x2ceeff : 0xff4268,
    });

    // 3. 炽亮爆心十字星芒
    for (let k = 0; k < (isJammer ? 3 : 2); k += 1) {
      const imp = impacts[impactCursor];
      impactCursor = (impactCursor + 1) % MAX_IMPACTS;
      imp.active = true;
      imp.age = 0;
      imp.maxAge = isJammer ? 0.32 : 0.22;
      imp.pos.copy(centerPos);
      imp.pos.y += k * 0.45 * scale;
      imp.roll = Math.random() * Math.PI;
      imp.baseScale = (isJammer ? 5.2 : 2.9) * scale * (1 - k * 0.18);
      imp.color.setHex(k === 0 ? 0xff9e32 : k === 1 ? 0xff2878 : 0x48f2ff);
    }

    // 4. 滚滚炙热火烟与残烟云团
    const smokeCount = isJammer ? 14 : 8;
    for (let i = 0; i < smokeCount; i += 1) {
      const m = smokes[smokeCursor];
      smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      m.active = true;
      m.age = 0;
      m.maxAge = (isJammer ? 1.8 : 1.3) + Math.random() * 0.8;
      m.pos.copy(centerPos);
      m.pos.x += (Math.random() - 0.5) * 1.4 * scale;
      m.pos.y += (Math.random() - 0.2) * 1.4 * scale;
      m.pos.z += (Math.random() - 0.5) * 1.4 * scale;
      m.vel.set(
        (Math.random() - 0.5) * 2.2 * scale,
        1.1 + Math.random() * 2.0 * scale,
        (Math.random() - 0.5) * 2.2 * scale
      );
      m.startScale = (isJammer ? 1.4 : 0.85) * scale;
      m.endScale = (isJammer ? 5.8 : 3.4) * scale;
      m.roll = Math.random() * Math.PI * 2;
      m.rollSpeed = (Math.random() - 0.5) * 1.8;
      m.tint.setHex(i % 3 === 0 ? 0xff842c : i % 3 === 1 ? 0x627c92 : 0x48a8c8);
    }

    // 5. 四溅金属残骸
    const debrisCount = isJammer ? 24 : 14;
    for (let i = 0; i < debrisCount; i += 1) {
      const d = debris[debrisCursor];
      debrisCursor = (debrisCursor + 1) % MAX_DEBRIS;
      d.active = true;
      d.age = 0;
      d.maxAge = 2.4 + Math.random() * 1.4;
      d.floorY = floorY;
      d.pos.copy(centerPos);
      d.pos.x += (Math.random() - 0.5) * 0.7;
      d.pos.y += (Math.random() - 0.2) * 0.9;
      d.pos.z += (Math.random() - 0.5) * 0.7;

      const ang = Math.random() * Math.PI * 2;
      const horiz = (2.8 + Math.random() * 6.8) * scale;
      d.vel.set(Math.cos(ang) * horiz, (4.2 + Math.random() * 6.5) * scale, Math.sin(ang) * horiz);
      d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.angVel.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
      d.scale.set(
        (0.7 + Math.random() * 1.1) * scale,
        (0.6 + Math.random() * 0.9) * scale,
        (0.7 + Math.random() * 1.2) * scale
      );
    }

    // 6. 瞬态爆炸强光 + 屏幕剧震 + 爆炸音效
    impactLight.position.copy(centerPos).add(new THREE.Vector3(0, 0.8, 0));
    impactLight.color.setHex(isJammer ? 0xff7824 : 0xff9230);
    impactLight.distance = isJammer ? 28.0 : 14.0;
    impactLightIntensity = isJammer ? 42.0 : 18.0;
    impactLightDecay = isJammer ? 4.2 : 8.0;
    impactLight.intensity = impactLightIntensity;

    addScreenShake(isJammer ? 0.044 : 0.022);
    if (!silent) {
      audio?.playExplosion?.(isJammer ? 1.45 : 0.92);
    }
  }

  function spawnSmoke(worldPos, count = 2, opts = {}) {
    for (let i = 0; i < count; i += 1) {
      const m = smokes[smokeCursor];
      smokeCursor = (smokeCursor + 1) % MAX_SMOKE;

      m.active = true;
      m.age = 0;
      m.maxAge = (opts.maxAge ?? 1.1) * (0.8 + Math.random() * 0.45);
      m.pos.copy(worldPos);
      m.pos.x += (Math.random() - 0.5) * 0.06;
      m.pos.y += (Math.random() - 0.5) * 0.05;
      m.pos.z += (Math.random() - 0.5) * 0.06;

      m.vel.set(
        (Math.random() - 0.5) * 0.35 + (opts.driftX ?? 0),
        0.28 + Math.random() * 0.42,
        (Math.random() - 0.5) * 0.35 + (opts.driftZ ?? 0)
      );
      m.startScale = opts.startScale ?? 0.35;
      m.endScale = opts.endScale ?? 1.45;
      m.roll = Math.random() * Math.PI * 2;
      m.rollSpeed = (Math.random() - 0.5) * 1.4;
      m.tint.setHex(opts.colorHex ?? 0x7cb8d4);
    }
  }

  /**
   * 触发目标受击闪白（零额外 Draw Call）+ 机械微幅受击震颤（兼容单实例与多实例战斗实体）
   */
  function triggerTargetHitFeedback(targetOrId, hitPoint, isWeakpoint = false) {
    hitFlashMaxTime = isWeakpoint ? 0.165 : 0.125;
    hitFlashTimer = hitFlashMaxTime;

    const isObj = targetOrId && typeof targetOrId === 'object';
    const type = isObj ? targetOrId.type : targetOrId;
    wetShaderUniforms.uHitFlashOrigin.value.set(hitPoint.x, hitPoint.y, hitPoint.z, 0.72);
    wetShaderUniforms.uHitFlashRadius.value = type === 'jammer' ? 0.92 : type === 'drone' ? 0.58 : 0.74;
    wetShaderUniforms.uHitFlashColor.value.setHex(isWeakpoint ? 0x5ce4ff : 0xffb25a);

    if (isObj) {
      if (targetOrId.asset?.triggerHitFlash) {
        targetOrId.asset.triggerHitFlash(isWeakpoint ? 1.0 : 0.65);
      } else if (targetOrId.asset?.triggerHitImpulse) {
        targetOrId.asset.triggerHitImpulse(isWeakpoint ? 1.15 : 0.85);
      }
      return;
    }

    if (type === 'jammer') {
      legacyJammer?.triggerHitFlash(isWeakpoint ? 1.0 : 0.65);
    } else if (type === 'drone') {
      legacyDrone?.triggerHitImpulse(isWeakpoint ? 1.15 : 0.85);
    } else if (type === 'turret') {
      legacyTurret?.triggerHitImpulse(isWeakpoint ? 1.1 : 0.75);
    }
  }

  function addScreenShake(amount = 0.012) {
    shakeIntensity = Math.min(0.052, Math.max(shakeIntensity, amount));
  }

  function getScreenShakeOffset() {
    return shakeOffset;
  }

  function clearAll() {
    muzzleFlashTimer = 0;
    muzzleLightIntensity = 0;
    muzzleLight.intensity = 0;
    muzzleFlashGroup.visible = false;

    impactLightIntensity = 0;
    impactLight.intensity = 0;
    hitFlashTimer = 0;
    wetShaderUniforms.uHitFlashOrigin.value.set(0, -100, 0, 0);
    legacyJammer?.setHitFlashImmediate(0);
    shakeIntensity = 0;
    shakeOffset.set(0, 0, 0);

    for (let i = 0; i < MAX_SHELLS; i += 1) {
      shells[i].active = false;
      shellMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    shellMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_TRACERS; i += 1) {
      tracers[i].active = false;
      tracerMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    tracerMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i += 1) {
      sparks[i].active = false;
      sparkMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_IMPACTS; i += 1) {
      impacts[i].active = false;
      impactMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    impactMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SMOKE; i += 1) {
      smokes[i].active = false;
      smokeMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    smokeMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_ENEMY_BOLTS; i += 1) {
      enemyBolts[i].active = false;
      enemyBoltMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    enemyBoltMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SHOCKWAVES; i += 1) {
      shockwaves[i].active = false;
      shockwaveMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    shockwaveMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_DEBRIS; i += 1) {
      debris[i].active = false;
      debrisMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
  }

  let enemyBoltCollisionCb = null;
  function setEnemyBoltHandler(cb) {
    enemyBoltCollisionCb = cb;
  }

  function setFrozen(flag) {
    frozen = Boolean(flag);
  }

  function stepSimulation(dt, elapsed) {
    // 1. 枪口闪光与瞬态点光衰减
    if (muzzleFlashTimer > 0) {
      muzzleFlashTimer = Math.max(0, muzzleFlashTimer - dt);
      const ratio = muzzleFlashTimer / Math.max(0.001, muzzleFlashDuration);
      const ease = ratio * ratio;
      flashMat.uniforms.uIntensity.value = ease * 1.35;
      coreFlashMat.opacity = ease * 0.96;
      muzzleLight.intensity = muzzleLightIntensity * ease;
      muzzleFlashGroup.visible = ratio > 0.04;
    } else if (muzzleFlashGroup.visible) {
      muzzleFlashGroup.visible = false;
      muzzleLight.intensity = 0;
    }

    // 2. 弹着点/爆炸点光 & 受击闪白衰减
    if (impactLightIntensity > 0.05) {
      impactLightIntensity *= Math.exp(-dt * impactLightDecay);
      impactLight.intensity = impactLightIntensity;
    } else if (impactLight.intensity > 0) {
      impactLight.intensity = 0;
      impactLightIntensity = 0;
    }

    if (hitFlashTimer > 0) {
      hitFlashTimer = Math.max(0, hitFlashTimer - dt);
      const f = hitFlashTimer / Math.max(0.001, hitFlashMaxTime);
      wetShaderUniforms.uHitFlashOrigin.value.w = f * f;
    } else if (wetShaderUniforms.uHitFlashOrigin.value.w > 0) {
      wetShaderUniforms.uHitFlashOrigin.value.w = 0;
    }

    // 3. 屏幕高频微震衰减
    if (shakeIntensity > 0.0003) {
      shakeTime += dt * 74.0;
      shakeOffset.set(
        Math.sin(shakeTime * 1.3) * shakeIntensity,
        Math.cos(shakeTime * 1.7) * shakeIntensity * 0.85,
        0
      );
      shakeIntensity *= Math.exp(-dt * 18.0);
    } else {
      shakeIntensity = 0;
      shakeOffset.set(0, 0, 0);
    }

    // 4. 物理抛壳池更新（重力 + 地面弹跳 + 声音触发 + 自动回收）
    let activeShells = 0;
    let shellsDirty = false;
    for (let i = 0; i < MAX_SHELLS; i += 1) {
      const s = shells[i];
      if (!s.active) continue;

      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        shellMesh.setMatrixAt(i, ZERO_MATRIX);
        shellsDirty = true;
        continue;
      }

      if (!s.resting) {
        s.vel.y -= 9.8 * dt;
        s.pos.addScaledVector(s.vel, dt);
        s.rot.x += s.angVel.x * dt;
        s.rot.y += s.angVel.y * dt;
        s.rot.z += s.angVel.z * dt;

        if (s.pos.y <= 0.010) {
          s.pos.y = 0.010;
          if (!s.soundPlayed) {
            s.soundPlayed = true;
            audio?.playShellDrop(0, 0.85);
          }
          s.bounces += 1;
          if (Math.abs(s.vel.y) > 0.42 && s.bounces <= 3) {
            s.vel.y = -s.vel.y * 0.40;
            s.vel.x *= 0.64;
            s.vel.z *= 0.64;
            s.angVel.multiplyScalar(0.55);
          } else {
            s.vel.set(0, 0, 0);
            s.angVel.set(0, 0, 0);
            s.rot.z = 0; // 平躺于湿滑地面
            s.resting = true;
          }
        }
      }

      const fadeOut = s.age > s.maxAge - 0.75 ? Math.max(0, (s.maxAge - s.age) / 0.75) : 1.0;
      // 落到地面中景时微放大 1.25x 保持雨夜可读性，空中近距维持 1.0 精致写实比例
      const scaleMul = s.resting ? 1.32 : 1.0;
      tmpQuat.setFromEuler(s.rot);
      tmpScale.setScalar(fadeOut * scaleMul);
      tmpMat.compose(s.pos, tmpQuat, tmpScale);
      shellMesh.setMatrixAt(i, tmpMat);
      shellsDirty = true;
      activeShells += 1;
    }
    if (shellsDirty) shellMesh.instanceMatrix.needsUpdate = true;

    // 5. 高速脉冲曳光池更新
    let activeTracers = 0;
    let tracersDirty = false;
    for (let i = 0; i < MAX_TRACERS; i += 1) {
      const t = tracers[i];
      if (!t.active) continue;

      t.age += dt;
      if (t.age >= t.maxAge) {
        t.active = false;
        tracerMesh.setMatrixAt(i, ZERO_MATRIX);
        tracersDirty = true;
        continue;
      }

      const u = t.age / t.maxAge;
      // 前半段瞬间贯通枪口至目标，后半段尾部快速收束
      const headFrac = Math.min(1.0, 0.55 + u * 1.15);
      const tailFrac = Math.max(0.0, (u - 0.16) * 1.25);
      const segLen = Math.max(0.18, (headFrac - tailFrac) * t.totalDist);

      tmpPos.copy(t.start).addScaledVector(t.dir, tailFrac * t.totalDist);
      tmpQuat.setFromUnitVectors(NEG_Z, t.dir);
      const widthFade = (1.0 - u * 0.65) * t.thickness;
      tmpScale.set(widthFade, widthFade, segLen);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);

      tracerMesh.setMatrixAt(i, tmpMat);
      tmpColor.copy(t.color).multiplyScalar(1.0 - u * 0.35);
      tracerMesh.setColorAt(i, tmpColor);
      tracersDirty = true;
      activeTracers += 1;
    }
    if (tracersDirty) {
      tracerMesh.instanceMatrix.needsUpdate = true;
      if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
    }

    // 6. 命中放射状高能火花池更新
    let activeSparks = 0;
    let sparksDirty = false;
    for (let i = 0; i < MAX_SPARKS; i += 1) {
      const p = sparks[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        sparkMesh.setMatrixAt(i, ZERO_MATRIX);
        sparksDirty = true;
        continue;
      }

      const drag = Math.exp(-dt * 3.4);
      p.vel.multiplyScalar(drag);
      p.vel.y -= 10.5 * dt;
      p.pos.addScaledVector(p.vel, dt);

      if (p.pos.y < 0.015) {
        p.pos.y = 0.015;
        p.vel.y = Math.abs(p.vel.y) * 0.38;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
      }

      const life = 1.0 - p.age / p.maxAge;
      const speed = p.vel.length();
      if (speed > 0.001) {
        tmpDir.copy(p.vel).divideScalar(speed);
      } else {
        tmpDir.set(0, 1, 0);
      }
      tmpQuat.setFromUnitVectors(FWD_Z, tmpDir);
      const lenScale = Math.min(2.1, Math.max(0.35, speed * 0.24)) * p.size * (0.45 + 0.55 * life);
      const thick = (0.45 + 0.55 * life) * p.size;
      tmpScale.set(thick, thick, lenScale);
      tmpMat.compose(p.pos, tmpQuat, tmpScale);

      sparkMesh.setMatrixAt(i, tmpMat);
      tmpColor.copy(p.color).multiplyScalar(0.35 + 0.85 * life);
      sparkMesh.setColorAt(i, tmpColor);
      sparksDirty = true;
      activeSparks += 1;
    }
    if (sparksDirty) {
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
    }

    // 7. 弹着点能量冲击星芒环更新（Billboard 面向相机）
    let activeImpacts = 0;
    let impactsDirty = false;
    for (let i = 0; i < MAX_IMPACTS; i += 1) {
      const imp = impacts[i];
      if (!imp.active) continue;

      imp.age += dt;
      if (imp.age >= imp.maxAge) {
        imp.active = false;
        impactMesh.setMatrixAt(i, ZERO_MATRIX);
        impactsDirty = true;
        continue;
      }

      const u = imp.age / imp.maxAge;
      const scale = imp.baseScale * (0.58 + u * 0.88);
      tmpQuat.copy(camera.quaternion);
      tmpQuat.multiply(new THREE.Quaternion().setFromAxisAngle(FWD_Z, imp.roll + u * 0.6));
      tmpScale.setScalar(scale);
      tmpMat.compose(imp.pos, tmpQuat, tmpScale);
      impactMesh.setMatrixAt(i, tmpMat);
      tmpColor.copy(imp.color).multiplyScalar((1.0 - u) * (1.0 - u * 0.4));
      impactMesh.setColorAt(i, tmpColor);
      impactsDirty = true;
      activeImpacts += 1;
    }
    if (impactsDirty) {
      impactMesh.instanceMatrix.needsUpdate = true;
      if (impactMesh.instanceColor) impactMesh.instanceColor.needsUpdate = true;
    }

    // 8. 枪口与弹着点微烟更新（Billboard 面向相机）
    let activeSmokes = 0;
    let smokesDirty = false;
    for (let i = 0; i < MAX_SMOKE; i += 1) {
      const m = smokes[i];
      if (!m.active) continue;

      m.age += dt;
      if (m.age >= m.maxAge) {
        m.active = false;
        smokeMesh.setMatrixAt(i, ZERO_MATRIX);
        smokesDirty = true;
        continue;
      }

      m.vel.multiplyScalar(Math.exp(-dt * 1.4));
      m.pos.addScaledVector(m.vel, dt);
      m.roll += m.rollSpeed * dt;

      const u = m.age / m.maxAge;
      const env = Math.sin(Math.min(1, u * 4.0) * Math.PI * 0.5) * (1.0 - u);
      const scale = THREE.MathUtils.lerp(m.startScale, m.endScale, u);

      tmpQuat.copy(camera.quaternion);
      tmpQuat.multiply(new THREE.Quaternion().setFromAxisAngle(FWD_Z, m.roll));
      tmpScale.setScalar(scale);
      tmpMat.compose(m.pos, tmpQuat, tmpScale);
      smokeMesh.setMatrixAt(i, tmpMat);

      tmpColor.copy(m.tint).multiplyScalar(Math.max(0.02, env));
      smokeMesh.setColorAt(i, tmpColor);
      smokesDirty = true;
      activeSmokes += 1;
    }
    if (smokesDirty) {
      smokeMesh.instanceMatrix.needsUpdate = true;
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    }

    // 9. 敌方高速发光能量弹更新与命中检测
    let activeEnemyBolts = 0;
    let boltsDirty = false;
    for (let i = 0; i < MAX_ENEMY_BOLTS; i += 1) {
      const b = enemyBolts[i];
      if (!b.active) continue;

      b.age += dt;
      if (b.age >= b.maxAge) {
        b.active = false;
        enemyBoltMesh.setMatrixAt(i, ZERO_MATRIX);
        boltsDirty = true;
        continue;
      }

      b.prevPos.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);

      if (enemyBoltCollisionCb) {
        const hitRes = enemyBoltCollisionCb(b);
        if (hitRes?.hit) {
          b.active = false;
          enemyBoltMesh.setMatrixAt(i, ZERO_MATRIX);
          boltsDirty = true;
          if (hitRes.kind === 'solid' && hitRes.point && hitRes.normal) {
            spawnImpactSparks(hitRes.point, hitRes.normal, 'env', 10);
          }
          continue;
        }
      }

      tmpQuat.setFromUnitVectors(FWD_Z, b.dir);
      tmpScale.set(1.0, 1.0, 1.35);
      tmpMat.compose(b.pos, tmpQuat, tmpScale);
      enemyBoltMesh.setMatrixAt(i, tmpMat);
      enemyBoltMesh.setColorAt(i, b.color);
      boltsDirty = true;
      activeEnemyBolts += 1;
    }
    if (boltsDirty) {
      enemyBoltMesh.instanceMatrix.needsUpdate = true;
      if (enemyBoltMesh.instanceColor) enemyBoltMesh.instanceColor.needsUpdate = true;
    }

    // 10. 爆炸冲击波光环更新
    let activeShockwaves = 0;
    let swDirty = false;
    const horizQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI * 0.5);
    for (let i = 0; i < MAX_SHOCKWAVES; i += 1) {
      const sw = shockwaves[i];
      if (!sw.active) continue;

      sw.age += dt;
      if (sw.age >= sw.maxAge) {
        sw.active = false;
        shockwaveMesh.setMatrixAt(i, ZERO_MATRIX);
        swDirty = true;
        continue;
      }

      const u = sw.age / sw.maxAge;
      const easeOut = 1 - (1 - u) * (1 - u);
      const radius = THREE.MathUtils.lerp(sw.startRadius, sw.endRadius, easeOut);
      const fade = Math.max(0.01, (1.0 - u) * (1.0 - u * 0.3));

      if (sw.horizontal) {
        tmpQuat.copy(horizQuat);
        tmpPos.set(sw.pos.x, Math.max(0.08, sw.pos.y), sw.pos.z);
      } else {
        tmpQuat.copy(camera.quaternion);
        tmpQuat.multiply(new THREE.Quaternion().setFromAxisAngle(FWD_Z, sw.roll + u * 0.8));
        tmpPos.copy(sw.pos);
      }
      tmpScale.setScalar(radius);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      shockwaveMesh.setMatrixAt(i, tmpMat);
      tmpColor.copy(sw.color).multiplyScalar(fade);
      shockwaveMesh.setColorAt(i, tmpColor);
      swDirty = true;
      activeShockwaves += 1;
    }
    if (swDirty) {
      shockwaveMesh.instanceMatrix.needsUpdate = true;
      if (shockwaveMesh.instanceColor) shockwaveMesh.instanceColor.needsUpdate = true;
    }

    // 11. 爆炸飞溅金属残骸更新
    let activeDebris = 0;
    let debrisDirty = false;
    for (let i = 0; i < MAX_DEBRIS; i += 1) {
      const d = debris[i];
      if (!d.active) continue;

      d.age += dt;
      if (d.age >= d.maxAge) {
        d.active = false;
        debrisMesh.setMatrixAt(i, ZERO_MATRIX);
        debrisDirty = true;
        continue;
      }

      d.vel.y -= 12.5 * dt;
      d.pos.addScaledVector(d.vel, dt);
      d.rot.x += d.angVel.x * dt;
      d.rot.y += d.angVel.y * dt;
      d.rot.z += d.angVel.z * dt;

      if (d.pos.y <= d.floorY) {
        d.pos.y = d.floorY;
        d.vel.y = Math.abs(d.vel.y) * 0.34;
        d.vel.x *= 0.65;
        d.vel.z *= 0.65;
        d.angVel.multiplyScalar(0.6);
      }

      const fade = d.age > d.maxAge - 0.6 ? Math.max(0, (d.maxAge - d.age) / 0.6) : 1.0;
      tmpQuat.setFromEuler(d.rot);
      tmpScale.copy(d.scale).multiplyScalar(fade);
      tmpMat.compose(d.pos, tmpQuat, tmpScale);
      debrisMesh.setMatrixAt(i, tmpMat);
      debrisDirty = true;
      activeDebris += 1;
    }
    if (debrisDirty) debrisMesh.instanceMatrix.needsUpdate = true;

    activeCounts = {
      shells: activeShells,
      tracers: activeTracers,
      sparks: activeSparks,
      impacts: activeImpacts,
      smokes: activeSmokes,
      enemyBolts: activeEnemyBolts,
      shockwaves: activeShockwaves,
      debris: activeDebris,
    };
  }

  function update(dt, elapsed) {
    if (frozen) return;
    stepSimulation(dt, elapsed);
  }

  return {
    root: fxRoot,
    triggerMuzzleFlash,
    spawnShellCasing,
    spawnTracer,
    spawnImpactSparks,
    spawnSmoke,
    spawnEnemyBolt,
    spawnShockwave,
    spawnExplosion,
    setEnemyBoltHandler,
    triggerTargetHitFeedback,
    addScreenShake,
    getScreenShakeOffset,
    clearAll,
    setFrozen,
    stepSimulation,
    update,
    getPoolStats() {
      return {
        capacities: {
          shells: MAX_SHELLS,
          tracers: MAX_TRACERS,
          sparks: MAX_SPARKS,
          impacts: MAX_IMPACTS,
          smokes: MAX_SMOKE,
        },
        active: { ...activeCounts },
      };
    },
    dispose() {
      flashGeo.dispose();
      flashMat.dispose();
      coreFlashGeo.dispose();
      coreFlashMat.dispose();
      shellGeo.dispose();
      shellMat.dispose();
      tracerGeo.dispose();
      tracerMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      impactGeo.dispose();
      impactMat.dispose();
      smokeGeo.dispose();
      smokeMat.dispose();
      enemyBoltGeo.dispose();
      enemyBoltMat.dispose();
      shockwaveGeo.dispose();
      shockwaveMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
    },
  };
}
