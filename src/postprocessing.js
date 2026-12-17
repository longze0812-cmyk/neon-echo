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
 * 电影级微暗角 + 轻胶片颗粒 + 极微弱边缘色散后期 Pass（位于 ACESFilmic OutputPass 之后）
 */
const CinematicFinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.36 },
    uGrain: { value: 0.020 },
    uChromatic: { value: 0.0008 },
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
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChromatic;
    varying vec2 vUv;

    float randGrain(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233)) + uTime * 17.3) * 43758.5453);
    }

    void main() {
      vec2 offset = vUv - vec2(0.5);
      float dist = length(offset);

      vec2 caShift = offset * dist * uChromatic;
      float r = texture2D(tDiffuse, vUv + caShift).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - caShift).b;
      vec3 col = vec3(r, g, b);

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
    finalPass.uniforms.uGrain.value = q.grainAmount;
    finalPass.uniforms.uVignette.value = q.vignetteStrength;
  }

  function resize(width, height) {
    renderer.setSize(width, height);
    composer.setSize(width, height);
    bloomPass.setSize(width, height);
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
