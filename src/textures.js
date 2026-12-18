import * as THREE from 'three';

/**
 * GLSL 严格周期平铺程序化噪声库（用于 GPU 烘焙 100% 无缝平铺 PBR 贴图）
 */
const GLSL_NOISE_COMMON = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  float hash12p(vec2 p, float period) {
    p = mod(p, period);
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22p(vec2 p, float period) {
    p = mod(p, period);
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float tileNoise(vec2 uv, float period) {
    vec2 p = uv * period;
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12p(i, period);
    float b = hash12p(i + vec2(1.0, 0.0), period);
    float c = hash12p(i + vec2(0.0, 1.0), period);
    float d = hash12p(i + vec2(1.0, 1.0), period);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float tileFbm(vec2 uv, float basePeriod, int octaves) {
    float sum = 0.0;
    float amp = 0.5;
    float norm = 0.0;
    float p = basePeriod;
    for (int i = 0; i < 6; i++) {
      if (i >= octaves) break;
      sum += amp * tileNoise(uv, p);
      norm += amp;
      p *= 2.0;
      amp *= 0.5;
    }
    return sum / norm;
  }

  vec3 tileVoronoi(vec2 uv, float period) {
    vec2 p = uv * period;
    vec2 i = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    float cid = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 nb = vec2(float(x), float(y));
        vec2 rnd = hash22p(i + nb, period);
        vec2 diff = nb + rnd - f;
        float dist = length(diff);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
          cid = rnd.x;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
    }
    return vec3(d1, d2, cid);
  }

  float ditherByte(vec2 uv) {
    return (fract(sin(dot(uv * 1024.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  }
`;

const MATERIAL_SHADERS = {
  // 1. 湿滑沥青混凝土（颗粒骨料 + 伸缩缝 + 龟裂柏油缝 + 低洼微槽）
  asphalt: /* glsl */ `
    float evalHeight(vec2 uv) {
      float macro = tileFbm(uv, 4.0, 4);
      float aggregate = tileFbm(uv, 32.0, 4);
      float grit = tileNoise(uv, 128.0);
      vec3 vor = tileVoronoi(uv + vec2(0.13, 0.27), 5.0);
      float crackEdge = 1.0 - smoothstep(0.0, 0.042, vor.y - vor.x);

      vec2 grid = abs(fract(uv * 2.0 + 0.5) - 0.5);
      float joint = 1.0 - smoothstep(0.004, 0.016, min(grid.x, grid.y));

      float h = macro * 0.34 + aggregate * 0.42 + grit * 0.24;
      h -= crackEdge * 0.28;
      h -= joint * 0.38;
      return clamp(h, 0.0, 1.0);
    }

    vec3 evalAlbedo(vec2 uv) {
      float macro = tileFbm(uv, 4.0, 4);
      float aggregate = tileFbm(uv, 32.0, 4);
      float speckle = tileNoise(uv, 128.0);
      vec3 vor = tileVoronoi(uv + vec2(0.13, 0.27), 5.0);
      float crack = 1.0 - smoothstep(0.0, 0.045, vor.y - vor.x);
      vec2 grid = abs(fract(uv * 2.0 + 0.5) - 0.5);
      float joint = 1.0 - smoothstep(0.005, 0.018, min(grid.x, grid.y));

      vec3 darkTar = vec3(0.026, 0.030, 0.038);
      vec3 baseAsphalt = vec3(0.088, 0.096, 0.110);
      vec3 lightStone = vec3(0.215, 0.224, 0.238);

      vec3 col = mix(darkTar, baseAsphalt, smoothstep(0.22, 0.72, macro));
      col = mix(col, lightStone, smoothstep(0.66, 0.94, aggregate * 0.7 + speckle * 0.3) * 0.58);
      col = mix(col, darkTar * 0.55, max(crack * 0.85, joint * 0.92));
      float oil = smoothstep(0.66, 0.84, tileFbm(uv + vec2(0.41, 0.19), 3.0, 3));
      col *= mix(vec3(1.0), vec3(0.76, 0.84, 0.94), oil * 0.45);
      return col;
    }

    float evalRoughness(vec2 uv) {
      float macro = tileFbm(uv, 4.0, 4);
      float micro = tileFbm(uv, 24.0, 3);
      vec3 vor = tileVoronoi(uv + vec2(0.13, 0.27), 5.0);
      float crack = 1.0 - smoothstep(0.0, 0.05, vor.y - vor.x);
      float r = mix(0.26, 0.88, smoothstep(0.28, 0.76, macro * 0.72 + micro * 0.28));
      r = mix(r, 0.92, crack * 0.65);
      return clamp(r, 0.10, 0.95);
    }
  `,

  // 2. 深色拉丝工业钢（各向异性拉丝细纹 + 装甲拼缝 + 沉头铆钉 + 边缘磨亮）
  brushedSteel: /* glsl */ `
    float panelInfo(vec2 uv, out float edgeWear, out float boltMask) {
      vec2 p = fract(uv * vec2(2.0, 2.0));
      vec2 d = min(p, 1.0 - p);
      float seam = 1.0 - smoothstep(0.008, 0.022, min(d.x, d.y));
      edgeWear = smoothstep(0.014, 0.042, min(d.x, d.y)) * (1.0 - smoothstep(0.042, 0.095, min(d.x, d.y)));

      vec2 corner = abs(p - 0.5);
      float bd = length(corner - vec2(0.41, 0.41));
      boltMask = 1.0 - smoothstep(0.016, 0.026, bd);
      return seam;
    }

    float evalHeight(vec2 uv) {
      float edgeWear, bolt;
      float seam = panelInfo(uv, edgeWear, bolt);
      float brush1 = tileNoise(vec2(uv.x * 1.0, uv.y * 1.0), 64.0);
      float brush2 = tileNoise(vec2(uv.x * 0.25, uv.y * 2.0), 64.0);
      float brush = brush1 * 0.35 + brush2 * 0.65;
      float scratch = smoothstep(0.86, 0.96, tileNoise(vec2(uv.x * 0.5, uv.y * 4.0), 32.0));

      float h = 0.56 + (brush - 0.5) * 0.16 - scratch * 0.10 - seam * 0.46 + bolt * 0.24;
      return clamp(h, 0.0, 1.0);
    }

    vec3 evalAlbedo(vec2 uv) {
      float edgeWear, bolt;
      float seam = panelInfo(uv, edgeWear, bolt);
      float brush = tileNoise(vec2(uv.x * 0.25, uv.y * 2.0), 64.0);
      float grime = tileFbm(uv, 6.0, 4);

      vec3 darkSteel = vec3(0.095, 0.115, 0.14);
      vec3 midSteel = vec3(0.185, 0.215, 0.25);
      vec3 wornEdge = vec3(0.38, 0.42, 0.46);

      vec3 col = mix(darkSteel, midSteel, brush * 0.7 + grime * 0.3);
      col = mix(col, wornEdge, edgeWear * (0.45 + 0.55 * grime));
      col = mix(col, vec3(0.28, 0.32, 0.36), bolt * 0.75);
      col *= mix(1.0, 0.24, seam);
      return col;
    }

    float evalRoughness(vec2 uv) {
      float edgeWear, bolt;
      float seam = panelInfo(uv, edgeWear, bolt);
      float brush = tileNoise(vec2(uv.x * 0.25, uv.y * 2.0), 64.0);
      float grime = tileFbm(uv, 8.0, 4);

      float r = mix(0.22, 0.44, brush * 0.6 + grime * 0.4);
      r = mix(r, 0.16, edgeWear * 0.8);
      r = mix(r, 0.78, seam);
      r = mix(r, 0.20, bolt * 0.6);
      return clamp(r, 0.12, 0.88);
    }
  `,

  // 3. 做旧喷漆空调外机金属（蓝灰工业烤漆 + 剥落底漆露铁 + 强烈竖向红锈流挂 + 散热百叶）
  paintedMetal: /* glsl */ `
    float evalMasks(vec2 uv, out float chipMask, out float rustMask, out float louverMask, out float seamMask) {
      vec2 p = fract(uv * 2.0);
      vec2 d = min(p, 1.0 - p);
      seamMask = 1.0 - smoothstep(0.008, 0.02, min(d.x, d.y));

      float inBox = step(0.14, p.x) * step(p.x, 0.86) * step(0.18, p.y) * step(p.y, 0.74);
      float slats = smoothstep(0.35, 0.65, sin(p.y * 62.8318));
      louverMask = inBox * slats;

      float wearNoise = tileFbm(uv, 8.0, 4);
      float edgeBand = 1.0 - smoothstep(0.02, 0.13, min(d.x, d.y));
      chipMask = smoothstep(0.54, 0.70, wearNoise * 0.72 + edgeBand * 0.52);

      float streakNoise = tileFbm(vec2(uv.x * 2.0, uv.y * 0.5), 8.0, 4);
      float rustNoise = tileFbm(uv + vec2(0.31, 0.57), 6.0, 4);
      rustMask = smoothstep(0.52, 0.74, streakNoise * 0.58 + rustNoise * 0.42 + edgeBand * 0.28);
      return wearNoise;
    }

    float evalHeight(vec2 uv) {
      float chip, rust, louver, seam;
      evalMasks(uv, chip, rust, louver, seam);
      float paintOrangePeel = tileNoise(uv, 64.0) * 0.08;
      float rustGrain = tileFbm(uv, 32.0, 3) * 0.22 * rust;
      float h = 0.58 + paintOrangePeel - chip * 0.16 + rustGrain - louver * 0.24 - seam * 0.36;
      return clamp(h, 0.0, 1.0);
    }

    vec3 evalAlbedo(vec2 uv) {
      float chip, rust, louver, seam;
      float grime = evalMasks(uv, chip, rust, louver, seam);

      vec3 paintBase = vec3(0.22, 0.28, 0.33);
      vec3 paintFaded = vec3(0.32, 0.36, 0.38);
      vec3 bareMetal = vec3(0.13, 0.14, 0.16);
      vec3 rustDark = vec3(0.24, 0.085, 0.028);
      vec3 rustOrange = vec3(0.48, 0.175, 0.045);

      vec3 col = mix(paintBase, paintFaded, smoothstep(0.3, 0.75, grime));
      col = mix(col, bareMetal, chip * 0.85);
      col = mix(col, mix(rustDark, rustOrange, tileNoise(uv, 24.0)), rust * 0.88);
      col *= mix(1.0, 0.52, louver * 0.65);
      col *= mix(1.0, 0.24, seam);
      return col;
    }

    float evalRoughness(vec2 uv) {
      float chip, rust, louver, seam;
      float grime = evalMasks(uv, chip, rust, louver, seam);
      float r = mix(0.38, 0.56, grime);
      r = mix(r, 0.22, chip * 0.85);
      r = mix(r, 0.90, rust * 0.92);
      r = mix(r, 0.82, seam);
      return clamp(r, 0.18, 0.94);
    }
  `,

  // 4. 工业瓦楞板（强立体梯形波纹肋 + 镀锌结晶微斑 + 搭接铆钉缝 + 槽底雨渍）
  corrugated: /* glsl */ `
    float ribProfile(float x) {
      float phase = fract(x * 10.0);
      float up = smoothstep(0.08, 0.26, phase);
      float down = 1.0 - smoothstep(0.56, 0.74, phase);
      return up * down;
    }

    float evalHeight(vec2 uv) {
      float rib = ribProfile(uv.x);
      float overlap = 1.0 - smoothstep(0.008, 0.022, abs(fract(uv.y * 2.0) - 0.5));
      float spangle = tileVoronoi(uv, 28.0).z;
      float dent = tileFbm(uv, 4.0, 3);
      float boltRow = 1.0 - smoothstep(0.015, 0.028, abs(fract(uv.y * 2.0) - 0.45));
      float boltCol = 1.0 - smoothstep(0.08, 0.16, abs(fract(uv.x * 10.0) - 0.41));
      float bolts = boltRow * boltCol;

      float h = 0.22 + rib * 0.56 + (spangle - 0.5) * 0.04 + (dent - 0.5) * 0.06 - overlap * 0.18 + bolts * 0.14;
      return clamp(h, 0.0, 1.0);
    }

    vec3 evalAlbedo(vec2 uv) {
      float rib = ribProfile(uv.x);
      float spangle = tileVoronoi(uv, 28.0).z;
      float streak = tileFbm(vec2(uv.x * 2.0, uv.y * 0.5), 8.0, 4);
      float rust = smoothstep(0.68, 0.86, tileFbm(uv + vec2(0.19, 0.43), 6.0, 4) * (1.15 - rib * 0.45));

      vec3 zincDark = vec3(0.11, 0.135, 0.16);
      vec3 zincLight = vec3(0.24, 0.28, 0.32);
      vec3 col = mix(zincDark, zincLight, 0.35 + 0.35 * spangle + 0.3 * rib);
      col *= mix(0.62, 1.05, rib);
      col *= mix(0.78, 1.04, streak);
      col = mix(col, vec3(0.28, 0.11, 0.05), rust * 0.75);
      return col;
    }

    float evalRoughness(vec2 uv) {
      float rib = ribProfile(uv.x);
      float spangle = tileVoronoi(uv, 28.0).z;
      float grime = tileFbm(uv, 8.0, 4);
      float r = mix(0.46, 0.24, rib);
      r += (spangle - 0.5) * 0.12 + grime * 0.18;
      return clamp(r, 0.16, 0.85);
    }
  `,

  // 5. 磨砂雨滴半透材质（蚀刻磨砂颗粒 + 双层球形凝结水珠 + 垂直滑落水痕）
  frostedGlass: /* glsl */ `
    float evalDroplets(vec2 uv, out float trailMask) {
      vec3 v1 = tileVoronoi(uv, 9.0);
      float r1 = 0.14 + 0.14 * v1.z;
      float drop1 = smoothstep(r1, r1 * 0.22, v1.x) * step(0.32, v1.z);

      vec3 v2 = tileVoronoi(uv + vec2(0.37, 0.61), 22.0);
      float r2 = 0.18 + 0.16 * v2.z;
      float drop2 = smoothstep(r2, r2 * 0.15, v2.x) * step(0.22, v2.z);

      float colId = floor(uv.x * 16.0);
      float fx = fract(uv.x * 16.0) - 0.5;
      float wob = sin(uv.y * 18.849 + colId * 2.1) * 0.12;
      float colRnd = hash12p(vec2(colId, 5.0), 16.0);
      trailMask = smoothstep(0.16, 0.02, abs(fx + wob)) * step(0.45, colRnd) * smoothstep(0.2, 0.85, tileNoise(vec2(uv.x * 1.0, uv.y * 0.5), 8.0));

      return clamp(max(drop1, drop2 * 0.78) + trailMask * 0.38, 0.0, 1.0);
    }

    float evalHeight(vec2 uv) {
      float trail;
      float drops = evalDroplets(uv, trail);
      float frost = tileNoise(uv, 128.0) * 0.09 + tileNoise(uv, 64.0) * 0.06;
      float h = 0.22 + frost * (1.0 - drops * 0.85) + drops * 0.72;
      return clamp(h, 0.0, 1.0);
    }

    vec3 evalAlbedo(vec2 uv) {
      float trail;
      float drops = evalDroplets(uv, trail);
      float frost = tileFbm(uv, 16.0, 3);
      vec3 glassBase = vec3(0.16, 0.29, 0.38);
      vec3 frostTint = vec3(0.28, 0.43, 0.52);
      vec3 dropTint = vec3(0.45, 0.70, 0.84);
      vec3 col = mix(glassBase, frostTint, frost);
      col = mix(col, dropTint, drops * 0.58);
      return col;
    }

    float evalRoughness(vec2 uv) {
      float trail;
      float drops = evalDroplets(uv, trail);
      float frost = tileNoise(uv, 64.0);
      float baseFrost = 0.48 + frost * 0.14;
      float r = mix(baseFrost, 0.045, clamp(drops * 1.15 + trail * 0.7, 0.0, 1.0));
      return clamp(r, 0.04, 0.72);
    }
  `,
};

function buildBakeFragmentShader(materialKey, channel) {
  const matCode = MATERIAL_SHADERS[materialKey];
  if (channel === 'albedo') {
    return /* glsl */ `
      ${GLSL_NOISE_COMMON}
      ${matCode}
      vec3 linearToSrgb(vec3 c) {
        c = max(c, vec3(0.0));
        return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
      }
      void main() {
        vec3 col = linearToSrgb(evalAlbedo(vUv)) + vec3(ditherByte(vUv));
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `;
  }
  if (channel === 'roughness') {
    return /* glsl */ `
      ${GLSL_NOISE_COMMON}
      ${matCode}
      void main() {
        float r = evalRoughness(vUv);
        gl_FragColor = vec4(r, r, r, 1.0);
      }
    `;
  }
  return /* glsl */ `
    ${GLSL_NOISE_COMMON}
    uniform float uTexelSize;
    uniform float uNormalStrength;
    ${matCode}
    void main() {
      float s = uTexelSize;
      float tl = evalHeight(vUv + vec2(-s, -s));
      float t  = evalHeight(vUv + vec2(0.0, -s));
      float tr = evalHeight(vUv + vec2( s, -s));
      float l  = evalHeight(vUv + vec2(-s, 0.0));
      float r  = evalHeight(vUv + vec2( s, 0.0));
      float bl = evalHeight(vUv + vec2(-s,  s));
      float b  = evalHeight(vUv + vec2(0.0,  s));
      float br = evalHeight(vUv + vec2( s,  s));

      float dx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
      float dy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
      vec3 n = normalize(vec3(-dx * uNormalStrength, -dy * uNormalStrength, 1.0));
      gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
    }
  `;
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * 异步分帧在 GPU 端通过 WebGLRenderTarget 烘焙 5 套 PBR 贴图
 */
export async function bakePBRTexturesAsync(renderer, onProgress) {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const orthoScene = new THREE.Scene();
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo);
  orthoScene.add(quadMesh);

  const specs = [
    { key: 'asphalt', title: 'WET ASPHALT CONCRETE', size: 1024, normalStrength: 3.4 },
    { key: 'brushedSteel', title: 'DARK BRUSHED STEEL', size: 512, normalStrength: 3.0 },
    { key: 'paintedMetal', title: 'WEATHERED AC ENAMEL', size: 512, normalStrength: 3.2 },
    { key: 'corrugated', title: 'INDUSTRIAL CORRUGATED', size: 512, normalStrength: 4.8 },
    { key: 'frostedGlass', title: 'FROSTED RAINDROP GLASS', size: 512, normalStrength: 4.4 },
  ];

  const channels = ['albedo', 'roughness', 'normal'];
  const totalSteps = specs.length * channels.length + 2;
  let doneSteps = 0;

  const result = {};
  const renderTargets = [];

  const prevTarget = renderer.getRenderTarget();
  const prevToneMapping = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;

  try {
    for (const spec of specs) {
      result[spec.key] = {};
      for (const ch of channels) {
        const label = `GPU BAKE [${String(doneSteps + 1).padStart(2, '0')}/${totalSteps}] ${spec.title} · ${ch.toUpperCase()} (${spec.size}²)`;
        onProgress?.(doneSteps / totalSteps, label);
        await nextFrame();

        const rt = new THREE.WebGLRenderTarget(spec.size, spec.size, {
          minFilter: THREE.LinearMipmapLinearFilter,
          magFilter: THREE.LinearFilter,
          wrapS: THREE.RepeatWrapping,
          wrapT: THREE.RepeatWrapping,
          type: THREE.UnsignedByteType,
          format: THREE.RGBAFormat,
          depthBuffer: false,
          stencilBuffer: false,
          generateMipmaps: true,
        });
        rt.texture.anisotropy = maxAniso;
        rt.texture.colorSpace = ch === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;

        const bakeMat = new THREE.ShaderMaterial({
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = vec4(position.xy, 0.0, 1.0);
            }
          `,
          fragmentShader: buildBakeFragmentShader(spec.key, ch),
          uniforms: {
            uTexelSize: { value: 1.0 / spec.size },
            uNormalStrength: { value: spec.normalStrength },
          },
          depthTest: false,
          depthWrite: false,
        });

        quadMesh.material = bakeMat;
        renderer.setRenderTarget(rt);
        renderer.clear();
        renderer.render(orthoScene, orthoCam);

        bakeMat.dispose();
        renderTargets.push(rt);
        result[spec.key][ch === 'albedo' ? 'map' : ch === 'roughness' ? 'roughnessMap' : 'normalMap'] = rt.texture;

        doneSteps += 1;
        onProgress?.(doneSteps / totalSteps, label);
      }
    }

    onProgress?.(doneSteps / totalSteps, 'BAKING CYBER-RAIN PMREM ENVIRONMENT MAP...');
    await nextFrame();
    const envMap = createCyberNightEnvironment(renderer);
    doneSteps += 1;

    onProgress?.(doneSteps / totalSteps, 'GENERATING CANVAS 2D NEON SIGNAGE & DECALS...');
    await nextFrame();
    const signs = createNeonSignTextures(maxAniso);
    const helipadDecal = createHelipadDecalTexture(maxAniso);
    const plaques = createTestBenchPlaques(maxAniso);
    const skyscraperWindows = createSkyscraperFacadeTexture(maxAniso);
    doneSteps += 1;
    onProgress?.(1.0, 'ALL GPU PBR MAPS & SHADERS READY');

    return {
      pbr: result,
      envMap,
      signs,
      helipadDecal,
      plaques,
      skyscraperWindows,
      dispose() {
        for (const rt of renderTargets) rt.dispose();
        envMap.dispose();
        helipadDecal.dispose();
        skyscraperWindows.dispose();
        for (const s of Object.values(signs)) s.dispose();
        for (const p of plaques) p.dispose();
      },
    };
  } finally {
    quadGeo.dispose();
    renderer.setRenderTarget(prevTarget);
    renderer.toneMapping = prevToneMapping;
  }
}

/**
 * 赛博雨夜专用 PMREM IBL 环境图（压暗午夜基调，且西侧暖琥珀/西北洋红/北侧青蓝与真实灯牌方位严格对齐）
 */
export function createCyberNightEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x040914);

  const addPanel = (color, intensity, pos, rot, size) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    envScene.add(m);
  };

  // 深邃午夜冷蓝天穹微光（不泛灰白）
  addPanel(0x163858, 1.35, [0, 14, 0], [Math.PI / 2, 0, 0], [22, 22]);
  // 北方全息巨塔青色核心反射卡
  addPanel(0x00d8f2, 3.2, [0, 6, -16], [0, 0, 0], [3.8, 19]);
  addPanel(0x082a45, 1.35, [0, 3, -16.5], [0, 0, 0], [26, 7]);
  // 西北侧（对应「霓虹回响」青蓝 + 「天台停机坪」洋红，避免污染左下地面）
  addPanel(0x00d8f2, 2.8, [-14, 6.2, -7], [0, Math.PI / 2, 0], [7.5, 3.0]);
  addPanel(0xff2480, 2.6, [-7.5, 3.4, -15.5], [0, 0.35, 0], [5.8, 2.5]);
  // 正西侧（严格对应「高压危险」暖琥珀橙，彻底消除西侧无源粉红反光！）
  addPanel(0xff8418, 2.8, [-14, 2.4, -1.5], [0, Math.PI / 2, 0], [6.5, 2.6]);
  // 东侧空调工业区暖琥珀钠灯反射卡
  addPanel(0xff9632, 2.6, [14, 4.5, -2], [0, -Math.PI / 2, 0], [9, 3.0]);
  addPanel(0x1e5684, 1.4, [14, 8.5, 4], [0, -Math.PI / 2, 0], [14, 5]);
  // 南侧柔和 Lookdev 补光（勾勒 TestBench 正面高光边缘，含左侧 MAT-01 清晰轮廓光）
  addPanel(0x46b0e0, 2.1, [-4, 5.5, 14], [0, Math.PI, 0], [12, 4.0]);
  addPanel(0x52a8d4, 1.8, [4, 5.5, 14], [0, Math.PI, 0], [10, 3.6]);
  addPanel(0xff9638, 1.6, [8, 3.8, 14], [0, Math.PI, 0], [5, 2.4]);

  const rt = pmrem.fromScene(envScene, 0.04);
  envScene.traverse((obj) => {
    if (obj.isMesh) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
  });
  pmrem.dispose();
  return rt.texture;
}

/**
 * 辅助绘制等距拉宽汉字/字符（彻底杜绝笔画粘连，确保远近机位清晰可读）
 */
function drawTrackedText(ctx, text, centerX, centerY, trackingPx, strokeOnly = false) {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + trackingPx * Math.max(0, chars.length - 1);
  let cursorX = centerX - totalW * 0.5;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cx = cursorX + widths[i] * 0.5;
    if (strokeOnly) ctx.strokeText(ch, cx, centerY);
    else ctx.fillText(ch, cx, centerY);
    cursorX += widths[i] + trackingPx;
  }
}

/**
 * Canvas 2D 超锐利中英文霓虹灯牌纹理（无糊化重阴影、减细笔画+加宽字距、发光集中在边框与外灯管）
 */
function createNeonSignTextures(anisotropy) {
  function drawSign({
    width = 1024,
    height = 384,
    bgTop = '#03070e',
    bgBottom = '#07101b',
    primaryColor = '#00d0e8',
    primaryCore = '#7ef2ff',
    secondaryColor = '#f0287c',
    secondaryCore = '#ff9ec8',
    mainZh,
    mainEn,
    codeTop,
    codeBottom,
    hazardStripe = false,
    accentStyle = 'cyber',
  }) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    // 深黑金属灯箱背板（最大化对比度，突出锐利字形）
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, bgTop);
    grad.addColorStop(1, bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(255,255,255,0.032)';
    ctx.lineWidth = 1;
    for (let x = 24; x < width; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 24; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (hazardStripe) {
      const drawBar = (yBar, hBar) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(24, yBar, width - 48, hBar);
        ctx.clip();
        ctx.fillStyle = '#120a04';
        ctx.fillRect(24, yBar, width - 48, hBar);
        ctx.fillStyle = '#d97212';
        for (let sx = -40; sx < width + 40; sx += 44) {
          ctx.beginPath();
          ctx.moveTo(sx, yBar + hBar);
          ctx.lineTo(sx + 20, yBar + hBar);
          ctx.lineTo(sx + 40, yBar);
          ctx.lineTo(sx + 20, yBar);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      };
      drawBar(22, 18);
      drawBar(height - 40, 18);
    }

    // 外圈紧致锐利双层霓虹灯管边框（把辉光重心留给细边框与外围 3D 玻璃管）
    const strokeNeonRect = (x, y, w, h, color, core, lineW, blur) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
      ctx.lineWidth = lineW;
      ctx.strokeRect(x, y, w, h);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = core;
      ctx.lineWidth = Math.max(1.5, lineW * 0.36);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    };

    strokeNeonRect(14, 14, width - 28, height - 28, primaryColor, '#dffcff', 5, 8);
    if (!hazardStripe) {
      strokeNeonRect(28, 28, width - 56, height - 56, secondaryColor, secondaryCore, 2.2, 4);
    }

    // 顶部与底部工业代码（零模糊，锐利点阵感）
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.font = '600 20px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = secondaryColor;
    ctx.textAlign = 'left';
    ctx.fillText(codeTop, 46, hazardStripe ? 72 : 64);

    ctx.textAlign = 'right';
    ctx.fillStyle = primaryColor;
    ctx.fillText(codeBottom, width - 46, hazardStripe ? height - 52 : height - 46);
    ctx.restore();

    // 左侧徽标图标（锐利矢量无过曝晕染）
    if (accentStyle === 'voltage') {
      ctx.save();
      ctx.translate(106, height * 0.5);
      ctx.fillStyle = '#e88214';
      ctx.shadowColor = primaryColor;
      ctx.shadowBlur = 4;
      ctx.beginPath();
      ctx.moveTo(14, -56);
      ctx.lineTo(-26, 6);
      ctx.lineTo(2, 6);
      ctx.lineTo(-14, 58);
      ctx.lineTo(28, -8);
      ctx.lineTo(2, -8);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffd994';
      ctx.stroke();
      ctx.restore();
    } else if (accentStyle === 'helipad') {
      ctx.save();
      ctx.translate(110, height * 0.5);
      ctx.strokeStyle = secondaryColor;
      ctx.shadowBlur = 3;
      ctx.shadowColor = secondaryColor;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.font = '700 58px "Cascadia Code", Consolas, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = secondaryCore;
      ctx.fillText('H', 0, 3);
      ctx.restore();
    }

    const textCenterX = accentStyle === 'cyber' ? width * 0.5 : width * 0.565;

    // 中文主标题：中等偏细清晰字重 + 拉宽字距 + 取消重阴影（彻底根治汉字笔画糊成白块！）
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const zhSize = accentStyle === 'cyber' ? 96 : accentStyle === 'helipad' ? 76 : 84;
    const zhTracking = accentStyle === 'cyber' ? 32 : accentStyle === 'helipad' ? 16 : 22;
    ctx.font = `600 ${zhSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;

    // 极轻外轮廓光边（仅 3px，不吞没笔画空隙）
    ctx.shadowColor = primaryColor;
    ctx.shadowBlur = 3;
    ctx.fillStyle = primaryColor;
    drawTrackedText(ctx, mainZh, textCenterX, height * 0.43, zhTracking, false);

    // 清晰高对比内芯（严格压在饱和色系内，绝不冲白触发 Bloom 过曝）
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = primaryCore;
    drawTrackedText(ctx, mainZh, textCenterX, height * 0.43, zhTracking, true);
    ctx.restore();

    // 英文副标题（锐利字距、零重影）
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowBlur = 2;
    ctx.shadowColor = secondaryColor;
    ctx.font = `600 ${accentStyle === 'cyber' ? 38 : 34}px "Cascadia Code", Consolas, sans-serif`;
    ctx.fillStyle = secondaryCore;
    drawTrackedText(ctx, mainEn, textCenterX, height * 0.74, accentStyle === 'cyber' ? 12 : 5, false);
    ctx.restore();

    // 细微雨夜老化扫描暗线
    for (let i = 0; i < 14; i++) {
      const rx = (i * 197) % width;
      const ry = (i * 89) % height;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(rx, ry, 46, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  return {
    neonEcho: drawSign({
      mainZh: '霓虹回响',
      mainEn: 'NEON ECHO',
      codeTop: 'SEC-07 // SIGNAL TOWER RELAY',
      codeBottom: 'FREQ 418.9 MHz · ONLINE',
      primaryColor: '#00cfe8',
      primaryCore: '#88f4ff',
      secondaryColor: '#f2247c',
      secondaryCore: '#ffa6cd',
      accentStyle: 'cyber',
    }),
    highVoltage: drawSign({
      mainZh: '高压危险',
      mainEn: 'HIGH VOLTAGE // 480V',
      codeTop: 'CAUTION · WET ROOFTOP GRID',
      codeBottom: 'SUB-STATION 04B',
      primaryColor: '#f07810',
      primaryCore: '#ffd48a',
      secondaryColor: '#f0b828',
      secondaryCore: '#ffe294',
      bgTop: '#0d0702',
      bgBottom: '#140a04',
      hazardStripe: true,
      accentStyle: 'voltage',
    }),
    helipad: drawSign({
      mainZh: '天台停机坪',
      mainEn: 'HELIPAD-09',
      codeTop: 'DECK ALT 312M · RAIN OPS',
      codeBottom: 'APPROACH VECTOR 340°',
      primaryColor: '#f0247a',
      primaryCore: '#ffa6ce',
      secondaryColor: '#14d8f2',
      secondaryCore: '#9ef4ff',
      bgTop: '#0b040e',
      bgBottom: '#120716',
      accentStyle: 'helipad',
    }),
  };
}

/**
 * 远景摩天楼群程序化窗格灯带纹理（Canvas 2D 生成，避免远景天际线显得像平板黑块）
 */
function createSkyscraperFacadeTexture(anisotropy) {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  let s = 1337;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };

  for (let row = 0; row < 48; row++) {
    const floorLit = rnd();
    if (floorLit < 0.42) continue;
    const y = row * 10 + 3;
    const isBand = floorLit > 0.88;
    const palette = rnd();
    const color =
      palette < 0.58
        ? 'rgba(32, 188, 226, 0.85)'
        : palette < 0.86
          ? 'rgba(235, 148, 62, 0.78)'
          : 'rgba(235, 58, 138, 0.75)';

    ctx.fillStyle = color;
    if (isBand) {
      ctx.fillRect(10, y, w - 20, 4);
    } else {
      for (let col = 0; col < 14; col++) {
        if (rnd() > 0.52) {
          ctx.fillRect(12 + col * 17, y, 10, 4);
        }
      }
    }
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
 * 天台地面停机坪战术标线贴花
 */
function createHelipadDecalTexture(anisotropy) {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  ctx.save();
  ctx.strokeStyle = 'rgba(235, 170, 48, 0.78)';
  ctx.lineWidth = 22;
  ctx.setLineDash([54, 28]);
  ctx.beginPath();
  ctx.arc(cx, cy, 430, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(215, 226, 238, 0.65)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(cx, cy, 355, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(225, 232, 240, 0.72)';
  ctx.fillRect(cx - 148, cy - 175, 48, 350);
  ctx.fillRect(cx + 100, cy - 175, 48, 350);
  ctx.fillRect(cx - 100, cy - 26, 200, 52);

  ctx.font = '700 68px "Cascadia Code", Consolas, monospace';
  ctx.fillStyle = 'rgba(240, 174, 52, 0.85)';
  ctx.textAlign = 'center';
  ctx.fillText('PAD-09', cx, cy + 286);

  ctx.font = '700 42px "Cascadia Code", Consolas, monospace';
  ctx.fillStyle = 'rgba(200, 220, 235, 0.68)';
  ctx.fillText('MAX 12T // WET DECK', cx, cy - 235);

  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 650; i++) {
    const x = (i * 373) % size;
    const y = (i * 619) % size;
    const r = 4 + (i % 19);
    ctx.fillStyle = `rgba(0,0,0,${0.18 + (i % 5) * 0.1})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 5 套材质测试台铭牌贴花
 */
function createTestBenchPlaques(anisotropy) {
  const entries = [
    { id: '01', zh: '湿滑沥青混凝土', en: 'WET ASPHALT · 1024²', accent: '#38e8ff' },
    { id: '02', zh: '深色拉丝工业钢', en: 'BRUSHED STEEL · 512²', accent: '#62b6ff' },
    { id: '03', zh: '做旧喷漆空调金属', en: 'WEATHERED ENAMEL · 512²', accent: '#ff9436' },
    { id: '04', zh: '工业瓦楞板', en: 'CORRUGATED ZINC · 512²', accent: '#a4d8ff' },
    { id: '05', zh: '磨砂雨滴半透材质', en: 'FROSTED RAINDROP · 512²', accent: '#ff4298' },
  ];

  return entries.map((item) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 144;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#08101a';
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = item.accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 132);

    ctx.fillStyle = item.accent;
    ctx.fillRect(16, 18, 12, 108);

    ctx.font = '700 28px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = item.accent;
    ctx.fillText(`MAT-${item.id}`, 42, 48);

    ctx.font = '700 34px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = '#eef8ff';
    ctx.fillText(item.zh, 42, 92);

    ctx.font = '600 18px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = '#8bb2cb';
    ctx.fillText(item.en, 42, 124);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  });
}
