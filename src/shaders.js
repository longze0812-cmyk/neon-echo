import * as THREE from 'three';

/**
 * 全局共享雨夜湿滑着色器 Uniform 状态
 */
export const wetShaderUniforms = {
  uTime: { value: 0 },
  uRainIntensity: { value: 1.0 },
  uPuddleLevel: { value: 0.56 },
  // 阶段 3 零额外 Draw Call 局部世界空间受击闪白（xyz=受击点, w=闪白强度 0..1）
  uHitFlashOrigin: { value: new THREE.Vector4(0, -100, 0, 0) },
  uHitFlashRadius: { value: 1.25 },
  uHitFlashColor: { value: new THREE.Color(0xc8f8ff) },
};

/**
 * 向 Three.js MeshStandardMaterial 注入湿滑积水反光、雨滴涟漪与立面雨痕流动效果。
 * 严格保留原生 PBR 光照、PMREM IBL 环境反射与实时动态阴影。
 */
export function applyWetSurfaceShader(material, options = {}) {
  const {
    wetness = 0.85,
    puddleStrength = 0.0,
    puddleScale = 0.22,
    rainStreakStrength = 0.55,
    neonReflectStrength = 0.0,
    splashHeight = 0.45,
    frostedGlass = false,
    useVertexPbrProps = false,
    instUvDensity = 0.0,
  } = options;

  // 仅按真正影响 GLSL 源码分支的编译期选项生成 cache key，减少冗余着色器编译
  const key = useVertexPbrProps ? 'wet_v4_V' : 'wet_v4_v';

  material.customProgramCacheKey = () => key;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wetShaderUniforms.uTime;
    shader.uniforms.uRainIntensity = wetShaderUniforms.uRainIntensity;
    shader.uniforms.uPuddleLevel = wetShaderUniforms.uPuddleLevel;
    shader.uniforms.uHitFlashOrigin = wetShaderUniforms.uHitFlashOrigin;
    shader.uniforms.uHitFlashRadius = wetShaderUniforms.uHitFlashRadius;
    shader.uniforms.uHitFlashColor = wetShaderUniforms.uHitFlashColor;
    shader.uniforms.uWetness = { value: wetness };
    shader.uniforms.uPuddleStrength = { value: puddleStrength };
    shader.uniforms.uPuddleScale = { value: puddleScale };
    shader.uniforms.uRainStreakStrength = { value: rainStreakStrength };
    shader.uniforms.uNeonReflectStrength = { value: neonReflectStrength };
    shader.uniforms.uSplashHeight = { value: splashHeight };
    shader.uniforms.uFrostedGlass = { value: frostedGlass ? 1.0 : 0.0 };
    shader.uniforms.uInstUvDensity = { value: instUvDensity };

    const vertPropsDecl = useVertexPbrProps
      ? `attribute vec4 aMatProps;\nvarying vec4 vMatProps;\n`
      : '';
    const vertPropsAssign = useVertexPbrProps ? `vMatProps = aMatProps;\n` : '';

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uInstUvDensity;
        varying vec3 vWetWorldPos;
        varying vec3 vWetWorldNormal;
        ${vertPropsDecl}`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_INSTANCING
          if ( uInstUvDensity > 0.001 ) {
            vec3 wetInstS = vec3(
              length( instanceMatrix[0].xyz ),
              length( instanceMatrix[1].xyz ),
              length( instanceMatrix[2].xyz )
            );
            vec3 wetAbsN = abs( normal );
            float wetSideW = ( wetAbsN.x * wetAbsN.x ) / max( 0.0001, wetAbsN.x * wetAbsN.x + wetAbsN.z * wetAbsN.z );
            vec2 wetFaceScale = wetAbsN.y > 0.5
              ? wetInstS.xz
              : vec2( mix( wetInstS.x, wetInstS.z, wetSideW ), wetInstS.y );
            vec2 wetUvScale = max( vec2( 0.25 ), wetFaceScale * uInstUvDensity );
            #ifdef USE_MAP
              vMapUv *= wetUvScale;
            #endif
            #ifdef USE_NORMALMAP
              vNormalMapUv *= wetUvScale;
            #endif
            #ifdef USE_ROUGHNESSMAP
              vRoughnessMapUv *= wetUvScale;
            #endif
          }
        #endif`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        ${vertPropsAssign}
        vec4 wetWp = vec4( transformed, 1.0 );
        vec3 wetWn = objectNormal;
        #ifdef USE_BATCHING
          wetWp = batchingMatrix * wetWp;
          wetWn = mat3( batchingMatrix ) * wetWn;
        #endif
        #ifdef USE_INSTANCING
          wetWp = instanceMatrix * wetWp;
          mat3 wetIm = mat3( instanceMatrix );
          wetWn /= vec3( dot( wetIm[0], wetIm[0] ), dot( wetIm[1], wetIm[1] ), dot( wetIm[2], wetIm[2] ) );
          wetWn = wetIm * wetWn;
        #endif
        wetWp = modelMatrix * wetWp;
        vWetWorldPos = wetWp.xyz;
        vWetWorldNormal = normalize( mat3( modelMatrix ) * wetWn );
        `
      );

    const wetFunctionsGLSL = /* glsl */ `
      uniform float uTime;
      uniform float uRainIntensity;
      uniform float uPuddleLevel;
      uniform float uWetness;
      uniform float uPuddleStrength;
      uniform float uPuddleScale;
      uniform float uRainStreakStrength;
      uniform float uNeonReflectStrength;
      uniform float uSplashHeight;
      uniform float uFrostedGlass;

      varying vec3 vWetWorldPos;
      varying vec3 vWetWorldNormal;

      float wetHash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      vec2 wetHash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
      }

      float wetNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = wetHash12(i);
        float b = wetHash12(i + vec2(1.0, 0.0));
        float c = wetHash12(i + vec2(0.0, 1.0));
        float d = wetHash12(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float wetFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * wetNoise(p);
          p = rot * p * 2.04 + vec2(17.3, 9.2);
          a *= 0.5;
        }
        return v;
      }

      // 抗锯齿平滑同心雨滴涟漪（随摄像机距离衰减，消除远景方格火点伪影）
      vec2 computeRainRipples(vec2 xz, float t, float camDist) {
        float distFade = smoothstep(22.0, 2.5, camDist);
        if (distFade <= 0.005) return vec2(0.0);
        vec2 grad = vec2(0.0);
        for (int layer = 0; layer < 2; layer++) {
          float scale = layer == 0 ? 1.45 : 2.55;
          vec2 p = xz * scale + vec2(float(layer) * 19.7, float(layer) * 7.3);
          vec2 cell = floor(p);
          vec2 f = fract(p);

          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 nb = vec2(float(x), float(y));
              vec2 rnd = wetHash22(cell + nb);
              vec2 center = nb + 0.18 + 0.64 * rnd;
              vec2 d = f - center;
              float dist = length(d);

              float cycle = fract(t * (0.62 + 0.30 * rnd.x) + rnd.y);
              float radius = cycle * 0.64;
              float ringDelta = dist - radius;
              float envelope = exp(-ringDelta * ringDelta * 46.0) * (1.0 - cycle) * smoothstep(0.0, 0.1, cycle);
              float wave = sin(ringDelta * 28.0) * envelope;
              grad += (d / (dist + 0.002)) * wave * (layer == 0 ? 0.085 : 0.055);
            }
          }
        }
        return grad * uRainIntensity * distFade;
      }

      // 竖直面雨痕滑落水线
      float computeRainStreaks(vec3 wp, vec3 wn, float t) {
        float horizCoord = abs(wn.x) > abs(wn.z) ? wp.z : wp.x;
        float col1 = horizCoord * 5.2;
        float id1 = floor(col1);
        float fx1 = fract(col1) - 0.5;
        float speed1 = 1.4 + 1.1 * wetHash12(vec2(id1, 3.1));
        float yFlow = wp.y * 0.92 + t * speed1 + wetHash12(vec2(id1, 8.7)) * 12.0;
        float wobble = sin(yFlow * 3.1 + id1) * 0.12;
        float trail1 = smoothstep(0.24, 0.03, abs(fx1 + wobble)) * smoothstep(0.32, 0.85, fract(yFlow * 0.35));

        float col2 = horizCoord * 11.5 + 4.3;
        float id2 = floor(col2);
        float fx2 = fract(col2) - 0.5;
        float speed2 = 2.0 + 1.5 * wetHash12(vec2(id2, 11.4));
        float yFlow2 = wp.y * 1.35 + t * speed2 + wetHash12(vec2(id2, 2.9)) * 19.0;
        float bead = smoothstep(0.22, 0.02, length(vec2(fx2 * 1.6, fract(yFlow2) - 0.5)));

        return clamp(trail1 * 0.62 + bead * 0.88, 0.0, 1.0) * uRainIntensity;
      }

      // 柔和椭圆高斯灯牌水面倒影（彻底消除高角俯视下生硬矩形反光块，保留低机位波纹拉伸质感）
      vec3 evalRectNeonReflection(vec3 ro, vec3 rd, vec3 center, vec3 rightAxis, vec3 upAxis, vec2 halfSize, vec3 color, float rough) {
        vec3 planeN = normalize(cross(rightAxis, upAxis));
        float denom = dot(rd, planeN);
        if (abs(denom) < 0.001) return vec3(0.0);
        float t = dot(center - ro, planeN) / denom;
        if (t <= 0.15) return vec3(0.0);
        vec3 hit = ro + rd * t;
        vec3 rel = hit - center;
        float u = dot(rel, rightAxis);
        float v = dot(rel, upAxis);

        float blur = max(0.55, rough * t * 0.48 + 0.28);
        vec2 normUv = vec2(u, v) / (halfSize + vec2(blur));
        float r2 = dot(normUv, normUv);
        float softCore = exp(-r2 * 1.65);
        float softHalo = exp(-r2 * 0.55) * 0.42;
        float distFade = 1.0 / (1.0 + t * t * 0.016);
        return color * (softCore * 0.78 + softHalo) * distFade;
      }

      vec3 computeAnalyticalNeonReflections(vec3 wp, vec3 worldN, float puddleMask, float rough) {
        if (uNeonReflectStrength <= 0.001 || puddleMask <= 0.01) return vec3(0.0);
        vec3 V = normalize(cameraPosition - wp);
        vec3 R = reflect(-V, worldN);
        if (R.y < -0.05) return vec3(0.0);

        float ndv = clamp(dot(worldN, V), 0.0, 1.0);
        float fresnel = 0.06 + 0.94 * pow(1.0 - ndv, 3.8);
        // 俯视高角时平滑减弱解析灯面投影，避免近地面矩形硬斑
        float grazingFade = smoothstep(0.90, 0.22, ndv);

        vec3 refl = vec3(0.0);

        // 1. 主霓虹灯牌：霓虹回响 / NEON ECHO (-6.8, 4.35, -6.2)
        vec3 s1Right = normalize(vec3(0.847, 0.0, -0.531));
        refl += evalRectNeonReflection(wp, R, vec3(-6.8, 4.35, -6.2), s1Right, vec3(0.0, 1.0, 0.0), vec2(2.15, 0.80), vec3(0.04, 1.05, 1.38), rough);

        // 2. 橙色高压危险灯牌 (-7.65, 2.05, -3.5) —— 柔和暖琥珀水波倒影
        vec3 s2Right = normalize(vec3(0.228, 0.0, -0.974));
        refl += evalRectNeonReflection(wp, R, vec3(-7.65, 2.05, -3.5), s2Right, vec3(0.0, 1.0, 0.0), vec2(1.25, 0.52), vec3(1.38, 0.56, 0.08), rough) * (0.35 + 0.65 * grazingFade);

        // 3. 洋红停机坪灯牌 (-4.1, 2.55, -8.9) —— 精准对应停机坪牌下洋红倒影
        vec3 s3Right = normalize(vec3(0.913, 0.0, -0.408));
        refl += evalRectNeonReflection(wp, R, vec3(-4.1, 2.55, -8.9), s3Right, vec3(0.0, 1.0, 0.0), vec2(1.48, 0.58), vec3(1.45, 0.14, 0.62), rough);

        // 4. 右侧空调工业区暖琥珀灯带 (+8.4, 3.4, -6.8)
        refl += evalRectNeonReflection(wp, R, vec3(8.4, 3.4, -6.8), vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), vec2(2.4, 0.30), vec3(1.10, 0.48, 0.12), rough);

        // 4B. 阶段 4 扩建战区 3 块巨型灯牌水面倒影（东区机电琥珀 / 西侧赛博回廊洋红 / 西南高压中枢青色）
        refl += evalRectNeonReflection(wp, R, vec3(24.2, 6.05, -6.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), vec2(3.2, 1.12), vec3(1.25, 0.56, 0.10), rough);
        refl += evalRectNeonReflection(wp, R, vec3(-24.05, 3.85, -3.5), vec3(0.0, 0.0, -1.0), vec3(0.0, 1.0, 0.0), vec2(3.1, 1.10), vec3(1.32, 0.14, 0.56), rough);
        refl += evalRectNeonReflection(wp, R, vec3(-23.4, 3.15, 9.2), vec3(0.0, 0.0, -1.0), vec3(0.0, 1.0, 0.0), vec2(2.3, 0.82), vec3(0.06, 0.96, 1.25), rough);

        // 5. 远处全息巨塔垂直倒影 (0.5, 24.0, -94.0)
        vec3 toTower = normalize(vec3(0.5, 24.0, -94.0) - wp);
        float azim = abs(R.x - toTower.x * (R.z / (toTower.z - 0.0001)));
        float forwardMask = smoothstep(0.0, -0.35, R.z);
        float towerColumn = exp(-azim * azim * 135.0 / (1.0 + rough * 18.0)) * forwardMask * smoothstep(0.0, 0.36, R.y) * smoothstep(0.82, 0.22, R.y);
        float scanBand = 0.78 + 0.22 * sin(R.y * 44.0 - uTime * 2.2);
        refl += vec3(0.05, 0.62, 0.88) * towerColumn * scanBand;
        refl += vec3(0.66, 0.10, 0.42) * exp(-azim * azim * 44.0) * forwardMask * smoothstep(0.06, 0.22, R.y) * smoothstep(0.46, 0.15, R.y) * 0.32;

        // 6. 深午夜雨云天际线微弱靛青倒影
        float skyHorizon = exp(-abs(R.y - 0.14) * 7.5);
        refl += vec3(0.015, 0.055, 0.105) * skyHorizon * 0.40;

        refl = refl / (vec3(1.0) + refl * 0.78);

        return refl * fresnel * puddleMask * uNeonReflectStrength;
      }
    `;

    const fragPropsDecl = useVertexPbrProps
      ? `varying vec4 vMatProps;\nuniform vec4 uHitFlashOrigin;\nuniform float uHitFlashRadius;\nuniform vec3 uHitFlashColor;\n`
      : '';
    const fragMapOverride = useVertexPbrProps
      ? `
        if ( vMatProps.w > 0.5 ) {
          // 程序化黑黄工业斜纹警示带（共享同一 PBR Draw Call，保留完整法线与湿滑高光）
          float diag = fract( ( vMapUv.x + vMapUv.y ) * 2.4 );
          float stripe = smoothstep( 0.46, 0.50, diag ) - smoothstep( 0.96, 1.0, diag );
          vec3 hazBlack = vec3( 0.020, 0.024, 0.030 );
          vec3 hazAmber = vec3( 0.72, 0.31, 0.02 );
          float scuff = smoothstep( 0.62, 0.90, wetNoise( vMapUv * 18.0 ) );
          vec3 hazCol = mix( hazBlack, hazAmber, stripe );
          hazCol = mix( hazCol, hazBlack * 1.4, scuff * 0.25 );
          diffuseColor.rgb = hazCol;
        }
        if ( vMatProps.z > 0.5 ) {
          diffuseColor.rgb = vec3( 0.0 );
        }
      `
      : '';
    const fragRoughApply = useVertexPbrProps ? `roughnessFactor *= vMatProps.y;\n` : '';
    const fragMetalApply = useVertexPbrProps ? `metalnessFactor *= vMatProps.x;\n` : '';
    const fragEmissiveApply = useVertexPbrProps
      ? `
        if ( vMatProps.z > 0.5 ) {
          totalEmissiveRadiance += vColor.rgb;
        }
      `
      : '';

    const fragHitFlashApply = useVertexPbrProps
      ? `
        if ( uHitFlashOrigin.w > 0.005 ) {
          float hfDist = distance( vWetWorldPos, uHitFlashOrigin.xyz );
          float hfMask = smoothstep( uHitFlashRadius, uHitFlashRadius * 0.18, hfDist ) * uHitFlashOrigin.w;
          if ( hfMask > 0.002 ) {
            vec3 hfV = normalize( cameraPosition - vWetWorldPos );
            float hfRim = pow( 1.0 - clamp( dot( wetWorldN, hfV ), 0.0, 1.0 ), 2.2 );
            float hfCore = smoothstep( uHitFlashRadius * 0.36, 0.0, hfDist );
            // 克制受击高亮：保留装甲 PBR 倒角细节，仅在受击核心与边缘产生锐利电弧受击光
            outgoingLight += uHitFlashColor * hfMask * ( 0.24 + hfRim * 0.88 + hfCore * 0.56 );
          }
        }
      `
      : '';

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fragPropsDecl}${wetFunctionsGLSL}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${fragMapOverride}
        vec3 wetWorldN = normalize( vWetWorldNormal );
        float wetUpMask = smoothstep( 0.42, 0.85, wetWorldN.y );
        float wetSideMask = 1.0 - wetUpMask;
        float wetCamDist = length( cameraPosition - vWetWorldPos );

        float wetPuddleMask = 0.0;
        if ( uPuddleStrength > 0.001 ) {
          float pNoise = wetFbm( vWetWorldPos.xz * uPuddleScale + vec2( 3.7, -5.2 ) );
          float pDetail = wetNoise( vWetWorldPos.xz * ( uPuddleScale * 3.1 ) );
          float pField = pNoise * 0.78 + pDetail * 0.22;
          float heroZone = exp( -dot( vWetWorldPos.xz - vec2( -0.8, -1.8 ), vWetWorldPos.xz - vec2( -0.8, -1.8 ) ) * 0.032 );
          float threshold = 1.0 - clamp( uPuddleLevel * uPuddleStrength + heroZone * 0.20, 0.0, 0.90 );
          wetPuddleMask = smoothstep( threshold - 0.08, threshold + 0.09, pField ) * wetUpMask;
        }

        float wetStreaks = 0.0;
        if ( uRainStreakStrength > 0.001 ) {
          wetStreaks = computeRainStreaks( vWetWorldPos, wetWorldN, uTime ) * wetSideMask * uRainStreakStrength;
        }

        float splashWet = ( 1.0 - smoothstep( 0.0, max( 0.05, uSplashHeight ), vWetWorldPos.y ) ) * wetSideMask;
        float totalWet = clamp( uWetness * ( 0.52 + 0.48 * wetUpMask ) + wetPuddleMask * 0.5 + wetStreaks * 0.45 + splashWet * 0.55, 0.0, 1.0 );

        float darkenFactor = mix( 1.0, 0.52, totalWet * 0.68 );
        diffuseColor.rgb *= mix( darkenFactor, 0.42, wetPuddleMask * 0.72 );
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        ${fragEmissiveApply}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${fragRoughApply}
        float wetRoughDrop = mix( roughnessFactor, roughnessFactor * 0.56, clamp( uWetness * 0.75 + splashWet * 0.5, 0.0, 1.0 ) );
        wetRoughDrop = mix( wetRoughDrop, 0.16, wetStreaks * 0.70 );
        // 抬高最小粗糙度 + Specular AA 抑制单像素 HDR 尖峰，根治 Bloom 方形马赛克火点
        float minPuddleRough = mix( 0.115, 0.185, smoothstep( 5.0, 26.0, wetCamDist ) );
        roughnessFactor = mix( wetRoughDrop, minPuddleRough, wetPuddleMask );
        if ( uFrostedGlass > 0.5 ) {
          float glassBead = computeRainStreaks( vWetWorldPos * 1.45, wetWorldN, uTime * 0.85 );
          roughnessFactor = mix( roughnessFactor, 0.085, glassBead * 0.85 );
        }
        roughnessFactor = clamp( roughnessFactor, 0.085, 0.96 );
        `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        ${fragMetalApply}`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 wetWorldPerturb = vec3( 0.0 );
        if ( wetPuddleMask > 0.02 ) {
          vec3 flatViewN = normalize( mat3( viewMatrix ) * wetWorldN );
          normal = normalize( mix( normal, flatViewN, wetPuddleMask * 0.86 ) );
          vec2 ripGrad = computeRainRipples( vWetWorldPos.xz, uTime, wetCamDist );
          wetWorldPerturb = vec3( ripGrad.x, 0.0, ripGrad.y ) * wetPuddleMask;
          normal = normalize( normal + mat3( viewMatrix ) * wetWorldPerturb * 1.25 );
        }
        if ( wetStreaks > 0.05 ) {
          vec3 streakBump = vec3( sin( vWetWorldPos.x * 34.0 ) * 0.04, -0.035, cos( vWetWorldPos.z * 34.0 ) * 0.04 ) * wetStreaks;
          normal = normalize( normal + mat3( viewMatrix ) * streakBump );
        }
        `
      )
      .replace(
        '#include <opaque_fragment>',
        `
        if ( uNeonReflectStrength > 0.001 && wetPuddleMask > 0.01 ) {
          vec3 puddleWorldN = normalize( wetWorldN + wetWorldPerturb * 1.55 );
          vec3 neonRefl = computeAnalyticalNeonReflections( vWetWorldPos, puddleWorldN, wetPuddleMask, roughnessFactor );
          outgoingLight += neonRefl;
        }
        if ( uFrostedGlass > 0.5 ) {
          vec3 glassV = normalize( cameraPosition - vWetWorldPos );
          float glassFresnel = pow( 1.0 - clamp( dot( wetWorldN, glassV ), 0.0, 1.0 ), 2.8 );
          outgoingLight += vec3( 0.16, 0.62, 0.84 ) * glassFresnel * 0.58;
        }
        ${fragHitFlashApply}
        // 非自发光湿滑表面软钳位单像素高光尖峰，彻底杜绝 UnrealBloomPass 方形火点伪影
        ${
          useVertexPbrProps
            ? `if ( vMatProps.z < 0.5 ) {
          float wetPeak = max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) );
          if ( wetPeak > 1.35 ) {
            float softPeak = 1.35 + ( wetPeak - 1.35 ) / ( 1.0 + ( wetPeak - 1.35 ) * 0.72 );
            outgoingLight *= softPeak / wetPeak;
          }
        }`
            : `{
          float wetPeak = max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) );
          if ( wetPeak > 1.35 ) {
            float softPeak = 1.35 + ( wetPeak - 1.35 ) / ( 1.0 + ( wetPeak - 1.35 ) * 0.72 );
            outgoingLight *= softPeak / wetPeak;
          }
        }`
        }
        #include <opaque_fragment>
        `
      );
  };

  return material;
}

/**
 * 赛博雨夜阴云天空穹顶着色器（仅用于背景天空盒）
 */
export function createCyberSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldDir;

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

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec2(13.1, 7.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // 深邃赛博午夜蓝 (#050b16) 到低亮度深靛青 (#0a192b) 线性色阶，彻底消除阴天灰白感
        vec3 zenith = vec3(0.0014, 0.0032, 0.0078);
        vec3 midSky = vec3(0.0024, 0.0068, 0.0165);
        vec3 horizon = vec3(0.0042, 0.0125, 0.0285);

        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.26, h));
        col = mix(col, zenith, smoothstep(0.22, 0.82, h));
        // 地平线以下渐变沉入深午夜都市深渊，高空俯瞰视野零穿帮且省 1 Draw Call
        col = mix(col, vec3(0.0012, 0.0028, 0.0068), smoothstep(0.0, -0.28, d.y));

        vec2 cloudUv = d.xz / (h + 0.22) * 1.15 + vec2(uTime * 0.012, -uTime * 0.008);
        float clouds = fbm(cloudUv);
        float cloudMask = smoothstep(0.02, 0.46, h) * smoothstep(0.88, 0.16, h);

        float towerDir = max(0.0, dot(normalize(vec2(d.x, d.z)), normalize(vec2(0.01, -1.0))));
        vec3 cityBounce = mix(vec3(0.006, 0.024, 0.044), vec3(0.032, 0.008, 0.028), smoothstep(0.25, 0.9, -d.x));
        col += cityBounce * clouds * cloudMask * 0.65;
        // 远处全息巨塔方向克制深青夜空辉晕
        col += vec3(0.006, 0.042, 0.072) * pow(towerDir, 8.0) * smoothstep(0.58, 0.0, h) * (0.48 + 0.52 * clouds);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 远处全息巨塔锐利全息网格与数据环着色器（克制发光，呈现精密科幻建筑纹理而非模糊光斑）
 */
export function createHologramVeilMaterial(colorHex = 0x00e8ff, accentHex = 0xff2a85, opacity = 0.52) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColor: { value: new THREE.Color(colorHex) },
      uAccent: { value: new THREE.Color(accentHex) },
      uOpacity: { value: opacity },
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
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;

      void main() {
        vec3 V = normalize(cameraPosition - vPosW);
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), V)), 2.2);

        // 锐利精密全息经纬网格 + 向上流动垂直数据光带 + 扫描遥测脉冲
        float horizLine = smoothstep(0.90, 0.99, abs(sin(vUv.y * 96.0)));
        float vertLine = smoothstep(0.91, 0.995, abs(sin(vUv.x * 75.398)));
        float dataBand = smoothstep(0.92, 0.995, sin(vUv.y * 20.0 - uTime * 1.2));
        float dataStream = smoothstep(0.84, 0.99, sin(vUv.x * 37.699 + floor(vUv.y * 26.0))) * smoothstep(0.45, 0.95, fract(vUv.y * 4.0 - uTime * 0.65));
        float fineScan = 0.74 + 0.26 * sin(vUv.y * 180.0 - uTime * 3.5);
        float edgeFade = smoothstep(0.0, 0.10, vUv.y) * smoothstep(1.0, 0.86, vUv.y);

        float pattern = max(horizLine * 0.72, vertLine * 0.62) + dataBand * 0.90 + dataStream * 0.65;
        vec3 col = mix(uColor, uAccent, dataBand * 0.72);
        float intensity = (0.18 + fresnel * 1.05 + pattern * 0.82) * fineScan * edgeFade;
        gl_FragColor = vec4(col * intensity * 1.15, uOpacity * edgeFade);
      }
    `,
  });
}

/**
 * 飘落雨丝粒子材质（GPU 顶点端驱动循环下落）
 */
export function createRainStreakMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColor: { value: new THREE.Color(0x98dcff) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRainParams;
      uniform float uTime;
      varying vec2 vUv;
      varying float vBright;
      varying float vDistFade;

      void main() {
        vUv = uv;
        vBright = aRainParams.w;

        vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float fallSpan = aRainParams.z;
        float yOffset = fallSpan - mod(uTime * aRainParams.x + aRainParams.y * fallSpan, fallSpan);

        // 围绕相机做 32m 周期包裹，确保 56m 大战区任意位置都有高密度细腻雨丝，零额外粒子开销
        vec2 relXZ = mod(instOrigin.xz - cameraPosition.xz + 16.0, 32.0) - 16.0;
        vec3 basePos = vec3(
          cameraPosition.x + relXZ.x,
          yOffset - 1.2 + max(0.0, cameraPosition.y - 3.0),
          cameraPosition.z + relXZ.y
        );

        vec3 toCam = cameraPosition - basePos;
        toCam.y = 0.0;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam + vec3(0.0001, 0.0, 0.0)));
        vec3 up = normalize(vec3(0.08, 1.0, 0.04));

        vec3 worldPos = basePos + right * position.x + up * position.y;
        float camDist = length(cameraPosition - worldPos);
        vDistFade = smoothstep(1.5, 4.2, camDist) * smoothstep(32.0, 12.0, camDist);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying float vBright;
      varying float vDistFade;

      void main() {
        float horiz = 1.0 - abs(vUv.x * 2.0 - 1.0);
        horiz = pow(horiz, 2.2);
        float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float alpha = horiz * vert * vBright * vDistFade * 0.30;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor * (0.85 + 0.35 * vBright), alpha);
      }
    `,
  });
}

/**
 * 天台排风蒸汽与雨雾层次薄片着色器
 */
export function createSteamPlumeMaterial(colorHex = 0x5ea8cc, opacity = 0.16, useVertexTint = false) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: wetShaderUniforms.uTime,
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      ${useVertexTint ? 'attribute vec4 aPlumeTint;\nvarying vec4 vPlumeTint;' : ''}
      varying vec2 vUv;
      void main() {
        vUv = uv;
        ${useVertexTint ? 'vPlumeTint = aPlumeTint;' : ''}
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      ${useVertexTint ? 'varying vec4 vPlumeTint;' : ''}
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
        vec2 centered = vUv - vec2(0.5);
        float radial = smoothstep(0.5, 0.08, length(centered * vec2(1.1, 1.0)));
        float n1 = noise(vUv * 4.5 + vec2(0.0, -uTime * 0.38));
        float n2 = noise(vUv * 9.0 + vec2(uTime * 0.12, -uTime * 0.62));
        float wisp = smoothstep(0.24, 0.85, n1 * 0.65 + n2 * 0.35);
        float bottomFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        vec3 baseCol = ${useVertexTint ? 'vPlumeTint.rgb' : 'uColor'};
        float baseOp = ${useVertexTint ? 'vPlumeTint.a' : 'uOpacity'};
        float alpha = radial * wisp * bottomFade * baseOp;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(baseCol, alpha);
      }
    `,
  });
}
