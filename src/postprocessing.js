import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const QUALITY_STORAGE_KEY = 'neon_echo_quality_tier';

export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: 'LOW',
    dprMax: 1.0,
    shadowMapSize: 512,
    bloomStrength: 0.20,
    bloomRadius: 0.32,
    bloomThreshold: 1.28,
    grainAmount: 0.0,
    vignetteStrength: 0.28,
    rainCount: 650,
    envIntensity: 0.92,
    fxaaEnabled: 0.0,
  },
  medium: {
    id: 'medium',
    label: 'MED',
    dprMax: 1.4,
    shadowMapSize: 1024,
    bloomStrength: 0.26,
    bloomRadius: 0.38,
    bloomThreshold: 1.22,
    grainAmount: 0.016,
    vignetteStrength: 0.33,
    rainCount: 1400,
    envIntensity: 1.02,
    fxaaEnabled: 1.0,
  },
  high: {
    id: 'high',
    label: 'HIGH',
    dprMax: 2.0,
    shadowMapSize: 2048,
    bloomStrength: 0.30,
    bloomRadius: 0.42,
    bloomThreshold: 1.18,
    grainAmount: 0.020,
    vignetteStrength: 0.36,
    rainCount: 2400,
    envIntensity: 1.10,
    fxaaEnabled: 1.0,
  },
};

export function loadSavedQuality() {
  try {
    const saved = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (saved && QUALITY_PRESETS[saved]) return saved;
  } catch {
    // 忽略受限存储上下文
  }
  return 'high';
}

export function saveQuality(tier) {
  try {
    if (QUALITY_PRESETS[tier]) {
      window.localStorage.setItem(QUALITY_STORAGE_KEY, tier);
    }
  } catch {
    // 忽略受限存储上下文
  }
}

/**
 * 电影级内联 FXAA 抗锯齿 + 微暗角 + 轻胶片颗粒 + 极微弱边缘色散后期 Pass（位于 ACESFilmic OutputPass 之后，0 额外 Draw Call）
 */
const CinematicFinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uFxaa: { value: 1.0 },
    uTime: { value: 0 },
    uVignette: { value: 0.36 },
    uGrain: { value: 0.020 },
    uChromatic: { value: 0.0007 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uFxaa;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChromatic;
    varying vec2 vUv;

    float randGrain(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233)) + uTime * 17.3) * 43758.5453);
    }

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec3 sampleFXAA(vec2 uv) {
      vec3 rgbM = texture2D(tDiffuse, uv).rgb;
      if (uFxaa < 0.5) return rgbM;

      vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
      vec3 rgbNW = texture2D(tDiffuse, uv + vec2(-1.0, -1.0) * invRes).rgb;
      vec3 rgbNE = texture2D(tDiffuse, uv + vec2( 1.0, -1.0) * invRes).rgb;
      vec3 rgbSW = texture2D(tDiffuse, uv + vec2(-1.0,  1.0) * invRes).rgb;
      vec3 rgbSE = texture2D(tDiffuse, uv + vec2( 1.0,  1.0) * invRes).rgb;

      float lumaNW = luma(rgbNW);
      float lumaNE = luma(rgbNE);
      float lumaSW = luma(rgbSW);
      float lumaSE = luma(rgbSE);
      float lumaM  = luma(rgbM);

      float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
      float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
      if (lumaMax - lumaMin < max(0.045, lumaMax * 0.125)) {
        return rgbM;
      }

      vec2 dir;
      dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
      dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));
      float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 1.0 / 128.0);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * invRes;

      vec3 rgbA = 0.5 * (
        texture2D(tDiffuse, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
        texture2D(tDiffuse, uv + dir * (2.0 / 3.0 - 0.5)).rgb
      );
      vec3 rgbB = rgbA * 0.5 + 0.25 * (
        texture2D(tDiffuse, uv + dir * -0.5).rgb +
        texture2D(tDiffuse, uv + dir *  0.5).rgb
      );
      float lumaB = luma(rgbB);
      return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
    }

    void main() {
      vec2 offset = vUv - vec2(0.5);
      float dist = length(offset);

      vec3 col = sampleFXAA(vUv);
      if (uChromatic > 0.00001) {
        vec2 caShift = offset * dist * uChromatic;
        col.r = mix(col.r, texture2D(tDiffuse, vUv + caShift).r, 0.55);
        col.b = mix(col.b, texture2D(tDiffuse, vUv - caShift).b, 0.55);
      }

      float vig = smoothstep(0.96, 0.28, dist);
      col *= mix(1.0 - uVignette, 1.0, vig);

      if (uGrain > 0.0001) {
        float gNoise = (randGrain(gl_FragCoord.xy * 0.5) - 0.5) * 2.0;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col += vec3(gNoise * uGrain * (1.0 - lum * 0.45));
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/**
 * 构建 HalfFloatType 离屏 HDR 后期处理管线：
 * RenderPass (HalfFloat HDR) -> UnrealBloomPass (高阈值防糊化) -> OutputPass (ACESFilmic + sRGB) -> CinematicFinalPass
 */
export function createPostProcessing(renderer, scene, camera, initialTier = 'high') {
  const cfg = QUALITY_PRESETS[initialTier] || QUALITY_PRESETS.high;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const size = new THREE.Vector2();
  renderer.getSize(size);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, cfg.dprMax);
  renderer.setPixelRatio(pixelRatio);

  const rtWidth = Math.max(2, Math.floor(size.x * pixelRatio));
  const rtHeight = Math.max(2, Math.floor(size.y * pixelRatio));

  // HalfFloatType HDR 离屏缓冲在 WebGL2 D3D11 下保持 samples=0 以兼容全部显卡，抗锯齿由后段内联 FXAA 完成
  const hdrTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    samples: 0,
  });

  const composer = new EffectComposer(renderer, hdrTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(size.x, size.y);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(size.x, size.y),
    cfg.bloomStrength,
    cfg.bloomRadius,
    cfg.bloomThreshold
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const finalPass = new ShaderPass(CinematicFinalShader);
  finalPass.uniforms.uResolution.value.set(rtWidth, rtHeight);
  finalPass.uniforms.uFxaa.value = cfg.fxaaEnabled ?? 1.0;
  finalPass.uniforms.uVignette.value = cfg.vignetteStrength;
  finalPass.uniforms.uGrain.value = cfg.grainAmount;
  composer.addPass(finalPass);

  function applyQuality(tier) {
    const q = QUALITY_PRESETS[tier] || QUALITY_PRESETS.high;
    const dpr = Math.min(window.devicePixelRatio || 1, q.dprMax);
    renderer.setPixelRatio(dpr);

    renderer.getSize(size);
    composer.setPixelRatio(dpr);
    composer.setSize(size.x, size.y);

    bloomPass.strength = q.bloomStrength;
    bloomPass.radius = q.bloomRadius;
    bloomPass.threshold = q.bloomThreshold;
    finalPass.uniforms.uResolution.value.set(Math.max(2, Math.floor(size.x * dpr)), Math.max(2, Math.floor(size.y * dpr)));
    finalPass.uniforms.uFxaa.value = q.fxaaEnabled ?? 1.0;
    finalPass.uniforms.uGrain.value = q.grainAmount;
    finalPass.uniforms.uVignette.value = q.vignetteStrength;
  }

  function resize(width, height) {
    renderer.setSize(width, height);
    // EffectComposer.setSize 内部已按 width * pixelRatio 同步更新包括 bloomPass 在内的全部 Pass，切勿再用 1x 覆盖
    composer.setSize(width, height);
    const dpr = renderer.getPixelRatio();
    finalPass.uniforms.uResolution.value.set(Math.max(2, Math.floor(width * dpr)), Math.max(2, Math.floor(height * dpr)));
  }

  function render(elapsed) {
    finalPass.uniforms.uTime.value = elapsed;
    composer.render();
  }

  function dispose() {
    composer.dispose();
    hdrTarget.dispose();
  }

  return {
    composer,
    bloomPass,
    finalPass,
    applyQuality,
    resize,
    render,
    dispose,
  };
}
