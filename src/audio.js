/**
 * 《霓虹回响》（Neon Echo）阶段 3 — 100% 纯代码 Web Audio API 3A 军工重质感音效引擎
 * 零外部音频文件，主总线配备 DynamicsCompressorNode 压限器 + 透明软削波防爆音。
 * 1. 硬核动能脉冲步枪枪声（重低频击锤 + 重度过载宽带枪口爆裂 + 天台回荡尾音 + <20% 克制金属电磁尾音）
 * 2. 湿水泥连续金属滚落抛壳声（2-3 次时间微错位递减弹跳，非谐波短衰减 + 混凝土微粒敲击）
 * 3. 差异化材质受击反馈（强化干练 FPS Hitmarker + 核心高频 AM 过载电流裂响/护盾震荡 + 护甲硬钢撞击与跳弹擦音）
 * 4. 重钢机械咬合换弹音（枪身 160-240Hz 低中频拍击共振 + 双窄带 1.8k/3.6kHz 过载钢铁滑轨与弹簧释放）
 * 5. 加厚雨夜大雨包裹底噪 + 远处全息巨塔低鸣 + 冷峻赛博战术雷达阶梯锁定预警音
 */

const MUTE_STORAGE_KEY = 'neon_echo_audio_muted';

function getAudioContextCtor() {
  return window.AudioContext || window.webkitAudioContext || null;
}

function getOfflineAudioContextCtor() {
  return window.OfflineAudioContext || window.webkitOfflineAudioContext || null;
}

export function createNoiseBuffers(ctx) {
  const sr = ctx.sampleRate;

  // 1. 立体声白噪声（2 秒）
  const whiteLen = Math.floor(sr * 2.0);
  const white = ctx.createBuffer(2, whiteLen, sr);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = white.getChannelData(ch);
    for (let i = 0; i < whiteLen; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  // 2. 立体声粉红噪声（3 秒，Paul Kellet 滤波逼近，用于浑厚雨夜天台雨幕与低频枪口余波）
  const pinkLen = Math.floor(sr * 3.0);
  const pink = ctx.createBuffer(2, pinkLen, sr);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = pink.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < pinkLen; i += 1) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.12;
      b6 = w * 0.115926;
    }
  }

  return { white, pink };
}

export function createSoftClipCurve(amount = 2.4, asymmetry = 0.0) {
  const n = 512;
  const curve = new Float32Array(n);
  const norm = Math.tanh(amount);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / (n - 1) - 1;
    const shaped = x + asymmetry * x * x;
    curve[i] = Math.tanh(shaped * amount) / norm;
  }
  return curve;
}

/**
 * 构建主总线母带处理链：轻度 DynamicsCompressorNode 压缩器 + 透明软削波防爆音 + 主音量
 * 实时上下文与离线导出脚本共用同一母带链，确保听感 100% 一致
 */
export function createMasterBus(ctx, initialGain = 0.86) {
  const now = ctx.currentTime || 0;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-14, now);
  compressor.knee.setValueAtTime(12, now);
  compressor.ratio.setValueAtTime(5.5, now);
  compressor.attack.setValueAtTime(0.002, now);
  compressor.release.setValueAtTime(0.11, now);

  const softClipper = ctx.createWaveShaper();
  softClipper.curve = createSoftClipCurve(1.45, 0.0);
  softClipper.oversample = '2x';

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(initialGain, now);

  const sfxGain = ctx.createGain();
  sfxGain.gain.setValueAtTime(0.96, now);

  const ambienceGain = ctx.createGain();
  ambienceGain.gain.setValueAtTime(0.0001, now);

  sfxGain.connect(compressor);
  ambienceGain.connect(compressor);
  compressor.connect(softClipper);
  softClipper.connect(masterGain);
  masterGain.connect(ctx.destination);

  return {
    compressor,
    softClipper,
    masterGain,
    sfxGain,
    ambienceGain,
  };
}

/**
 * 构建加厚版雨夜天台大雨底噪 + 远处全息巨塔低频电流嗡鸣
 */
export function buildAmbienceNodes(ctx, ambienceDest, noiseBuffers, startTime = 0, stopTime = null) {
  const t = Math.max(ctx.currentTime || 0, startTime);

  // 1A. 加厚天台大雨中低频粉红噪点层（营造暴雨敲击混凝土/金属护栏的浑厚包裹感）
  const rainHeavy = ctx.createBufferSource();
  rainHeavy.buffer = noiseBuffers.pink;
  rainHeavy.loop = true;

  const heavyLp = ctx.createBiquadFilter();
  heavyLp.type = 'lowpass';
  heavyLp.frequency.setValueAtTime(760, t);
  heavyLp.Q.value = 0.7;

  const heavyHp = ctx.createBiquadFilter();
  heavyHp.type = 'highpass';
  heavyHp.frequency.setValueAtTime(110, t);

  const heavyGain = ctx.createGain();
  heavyGain.gain.setValueAtTime(0.24, t);

  rainHeavy.connect(heavyHp);
  heavyHp.connect(heavyLp);
  heavyLp.connect(heavyGain);
  heavyGain.connect(ambienceDest);

  // 1B. 细腻雨丝空气高频底噪层
  const rainMist = ctx.createBufferSource();
  rainMist.buffer = noiseBuffers.pink;
  rainMist.loop = true;

  const mistBp = ctx.createBiquadFilter();
  mistBp.type = 'bandpass';
  mistBp.frequency.setValueAtTime(1450, t);
  mistBp.Q.value = 0.55;

  const mistLp = ctx.createBiquadFilter();
  mistLp.type = 'lowpass';
  mistLp.frequency.setValueAtTime(3600, t);

  const mistGain = ctx.createGain();
  mistGain.gain.setValueAtTime(0.16, t);

  rainMist.connect(mistBp);
  mistBp.connect(mistLp);
  mistLp.connect(mistGain);
  mistGain.connect(ambienceDest);

  // 2. 远处全息巨塔低沉电流嗡鸣（58Hz 基频 + 116.4Hz 泛音 + 极慢呼吸 LFO）
  const humBase = ctx.createOscillator();
  const humHarm = ctx.createOscillator();
  const humLp = ctx.createBiquadFilter();
  const humGain = ctx.createGain();
  const humLfo = ctx.createOscillator();
  const humLfoDepth = ctx.createGain();

  humBase.type = 'sawtooth';
  humBase.frequency.setValueAtTime(58, t);
  humHarm.type = 'triangle';
  humHarm.frequency.setValueAtTime(116.4, t);

  humLp.type = 'lowpass';
  humLp.frequency.setValueAtTime(180, t);
  humLp.Q.value = 2.2;

  humGain.gain.setValueAtTime(0.072, t);

  humLfo.type = 'sine';
  humLfo.frequency.setValueAtTime(0.20, t);
  humLfoDepth.gain.setValueAtTime(0.018, t);
  humLfo.connect(humLfoDepth);
  humLfoDepth.connect(humGain.gain);

  humBase.connect(humLp);
  humHarm.connect(humLp);
  humLp.connect(humGain);
  humGain.connect(ambienceDest);

  rainHeavy.start(t, 0.15);
  rainMist.start(t, 1.35);
  humBase.start(t);
  humHarm.start(t);
  humLfo.start(t);

  if (stopTime !== null) {
    rainHeavy.stop(stopTime);
    rainMist.stop(stopTime);
    humBase.stop(stopTime);
    humHarm.stop(stopTime);
    humLfo.stop(stopTime);
  }

  return [rainHeavy, rainMist, humBase, humHarm, humLfo];
}

/**
 * 通用 3A 军工重质感合成核心（供实时 AudioContext 与 OfflineAudioContext 复用）
 */
export function createSynthCore(ctx, destination, noiseBuffers, softClipCurve) {
  const heavyPunchCurve = softClipCurve || createSoftClipCurve(3.0, 0.12);
  const hardBlastCurve = createSoftClipCurve(8.5, 0.18);
  const steelGrindCurve = createSoftClipCurve(4.2, 0.10);

  /**
   * 辅助：双窄带钢铁共振通道（1.85kHz + 3.65kHz + 轻度过载失真），用于冷硬枪械钢铁件
   */
  function createSteelResonator(t, targetNode, gainValue = 1.0, freqShift = 1.0) {
    const input = ctx.createGain();
    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.setValueAtTime(1820 * freqShift, t);
    bp1.Q.value = 6.2;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.setValueAtTime(3620 * freqShift, t);
    bp2.Q.value = 7.4;

    const shaper = ctx.createWaveShaper();
    shaper.curve = steelGrindCurve;

    const out = ctx.createGain();
    out.gain.setValueAtTime(gainValue, t);

    input.connect(bp1);
    input.connect(bp2);
    bp1.connect(shaper);
    bp2.connect(shaper);
    shaper.connect(out);
    out.connect(targetNode);
    return input;
  }

  /**
   * 辅助：清脆干练 3A FPS Hitmarker 命中提示音
   */
  function scheduleHitmarker(t, isCrit = false) {
    const j = 0.97 + Math.random() * 0.06;
    const hmGain = ctx.createGain();
    hmGain.gain.setValueAtTime(0.001, t);
    hmGain.gain.linearRampToValueAtTime(isCrit ? 0.48 : 0.30, t + 0.0015);
    hmGain.gain.exponentialRampToValueAtTime(0.0006, t + (isCrit ? 0.036 : 0.025));
    hmGain.connect(destination);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime((isCrit ? 2920 : 2280) * j, t);
    osc1.frequency.exponentialRampToValueAtTime((isCrit ? 2040 : 1580) * j, t + 0.026);
    osc1.connect(hmGain);
    osc1.start(t);
    osc1.stop(t + 0.042);

    if (isCrit) {
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(4560 * j, t);
      osc2.frequency.exponentialRampToValueAtTime(3480 * j, t + 0.024);
      osc2.connect(hmGain);
      osc2.start(t);
      osc2.stop(t + 0.042);

      // 极短 3ms 清脆起音高频点击，强化爆头/弱点确认爽感
      const snap = ctx.createBufferSource();
      snap.buffer = noiseBuffers.white;
      const snapHp = ctx.createBiquadFilter();
      snapHp.type = 'highpass';
      snapHp.frequency.setValueAtTime(5600, t);
      const snapG = ctx.createGain();
      snapG.gain.setValueAtTime(0.28, t);
      snapG.gain.exponentialRampToValueAtTime(0.0008, t + 0.008);
      snap.connect(snapHp);
      snapHp.connect(snapG);
      snapG.connect(destination);
      snap.start(t, Math.random() * 1.4, 0.012);
    }
  }

  // =========================================================================
  // 1. 重写脉冲步枪枪声：硬核动能实弹重锤 + 重度过载枪口爆裂 + 极克制金属电磁尾音（<20%）
  // =========================================================================
  function scheduleGunshot(startTime, comboIndex = 0) {
    const t = Math.max(ctx.currentTime, startTime);
    const pitchJ = 0.94 + Math.random() * 0.12;
    const filterJ = 0.88 + Math.random() * 0.24;
    const heat = Math.min(0.10, comboIndex * 0.012);

    const shotBus = ctx.createGain();
    shotBus.gain.setValueAtTime(0.95, t);
    shotBus.connect(destination);

    // ---- Layer 1：胸口低频重锤层（150Hz -> 42Hz / ~75ms，带轻微饱和失真，占主体厚度）----
    const punchOsc = ctx.createOscillator();
    const punchBody = ctx.createOscillator();
    const punchDrive = ctx.createWaveShaper();
    const punchLp = ctx.createBiquadFilter();
    const punchGain = ctx.createGain();

    punchOsc.type = 'sine';
    punchOsc.frequency.setValueAtTime(154 * pitchJ, t);
    punchOsc.frequency.exponentialRampToValueAtTime(42 * pitchJ, t + 0.074);

    punchBody.type = 'triangle';
    punchBody.frequency.setValueAtTime(118 * pitchJ, t);
    punchBody.frequency.exponentialRampToValueAtTime(38, t + 0.088);

    punchDrive.curve = heavyPunchCurve;
    punchLp.type = 'lowpass';
    punchLp.frequency.setValueAtTime(290, t);

    punchGain.gain.setValueAtTime(0.001, t);
    punchGain.gain.linearRampToValueAtTime(0.92, t + 0.0025);
    punchGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.115);

    punchOsc.connect(punchDrive);
    punchBody.connect(punchDrive);
    punchDrive.connect(punchLp);
    punchLp.connect(punchGain);
    punchGain.connect(shotBus);

    punchOsc.start(t);
    punchBody.start(t);
    punchOsc.stop(t + 0.125);
    punchBody.stop(t + 0.125);

    // ---- Layer 2：重度非线性过载爆裂瞬态层（20-35ms 极短宽带噪 + 1.2k-4.5kHz 硬削波，占爽感核心）----
    const blastSrc = ctx.createBufferSource();
    blastSrc.buffer = noiseBuffers.white;

    const blastHp = ctx.createBiquadFilter();
    blastHp.type = 'highpass';
    blastHp.frequency.setValueAtTime(980 * filterJ, t);

    const blastLp = ctx.createBiquadFilter();
    blastLp.type = 'lowpass';
    blastLp.frequency.setValueAtTime((4450 + heat * 2600) * filterJ, t);

    const blastPeak = ctx.createBiquadFilter();
    blastPeak.type = 'peaking';
    blastPeak.frequency.setValueAtTime(2350 * filterJ, t);
    blastPeak.Q.value = 1.1;
    blastPeak.gain.setValueAtTime(7.5, t);

    const blastPreGain = ctx.createGain();
    blastPreGain.gain.setValueAtTime(2.6, t);

    const blastClipper = ctx.createWaveShaper();
    blastClipper.curve = hardBlastCurve;

    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(0.001, t);
    blastGain.gain.linearRampToValueAtTime(0.68, t + 0.0018);
    blastGain.gain.setValueAtTime(0.60, t + 0.018);
    blastGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.058);

    blastSrc.connect(blastHp);
    blastHp.connect(blastLp);
    blastLp.connect(blastPeak);
    blastPeak.connect(blastPreGain);
    blastPreGain.connect(blastClipper);
    blastClipper.connect(blastGain);
    blastGain.connect(shotBus);
    blastSrc.start(t, Math.random() * 1.4, 0.072);

    // 机械枪机闭锁硬钢瞬态（14ms 干脆金属击发脆响）
    const mechSrc = ctx.createBufferSource();
    mechSrc.buffer = noiseBuffers.white;
    const mechSteel = createSteelResonator(t, shotBus, 0.28, pitchJ);
    const mechEnv = ctx.createGain();
    mechEnv.gain.setValueAtTime(0.001, t);
    mechEnv.gain.linearRampToValueAtTime(1.0, t + 0.0012);
    mechEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    mechSrc.connect(mechEnv);
    mechEnv.connect(mechSteel);
    mechSrc.start(t, Math.random() * 1.2, 0.028);

    // ---- Layer 3：天台雨夜实弹空间回荡尾韵（厚重低沉，无任何激光味）----
    const tailSrc = ctx.createBufferSource();
    tailSrc.buffer = noiseBuffers.pink;
    const tailLp = ctx.createBiquadFilter();
    tailLp.type = 'lowpass';
    tailLp.frequency.setValueAtTime(1120 * filterJ, t);
    tailLp.frequency.exponentialRampToValueAtTime(340, t + 0.22);
    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, t);
    tailGain.gain.linearRampToValueAtTime(0.36, t + 0.014);
    tailGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);

    tailSrc.connect(tailLp);
    tailLp.connect(tailGain);
    tailGain.connect(shotBus);
    tailSrc.start(t, Math.random() * 1.8, 0.26);

    // ---- Layer 4：克制赛博电磁导轨尾音（< 16% 占比，固定高频 AM 金属电流微撕裂，绝无 biu-biu 滑音！）----
    const railCarrier = ctx.createOscillator();
    const railMod = ctx.createOscillator();
    const railModGain = ctx.createGain();
    const railAmGain = ctx.createGain();
    const railHp = ctx.createBiquadFilter();
    const railOut = ctx.createGain();

    railCarrier.type = 'sawtooth';
    railCarrier.frequency.setValueAtTime(3680 * pitchJ, t + 0.008);
    railMod.type = 'square';
    railMod.frequency.setValueAtTime(215 * pitchJ, t + 0.008);

    railAmGain.gain.setValueAtTime(0.5, t + 0.008);
    railModGain.gain.setValueAtTime(0.5, t + 0.008);
    railMod.connect(railModGain);
    railModGain.connect(railAmGain.gain);

    railHp.type = 'bandpass';
    railHp.frequency.setValueAtTime(3950 * filterJ, t + 0.008);
    railHp.Q.value = 3.2;

    railOut.gain.setValueAtTime(0.0005, t + 0.008);
    railOut.gain.linearRampToValueAtTime(0.11, t + 0.014);
    railOut.gain.exponentialRampToValueAtTime(0.0005, t + 0.068);

    railCarrier.connect(railAmGain);
    railAmGain.connect(railHp);
    railHp.connect(railOut);
    railOut.connect(shotBus);

    railCarrier.start(t + 0.008);
    railMod.start(t + 0.008);
    railCarrier.stop(t + 0.078);
    railMod.stop(t + 0.078);
  }

  // =========================================================================
  // 2. 升级抛壳落地声：湿水泥 2-3 次连续金属弹跳滚落（3.8k + 5.4k + 7.1kHz，15-25ms 短促衰减）
  // =========================================================================
  function scheduleSingleShellTap(t, amp = 1.0) {
    const jitter = 0.95 + Math.random() * 0.11;
    const modes = [3820, 5410, 7140];
    const weights = [0.52, 0.36, 0.24];

    const tapBus = ctx.createGain();
    tapBus.gain.setValueAtTime(0.24 * amp, t);
    tapBus.connect(destination);

    for (let i = 0; i < modes.length; i += 1) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      const f = modes[i] * jitter;
      osc.frequency.setValueAtTime(f, t);

      // 极短 15-24ms 衰减，呈现真实硬铜壳磕碰而非风铃长鸣
      const decay = 0.016 + (2 - i) * 0.004 + Math.random() * 0.004;
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(weights[i], t + 0.0012);
      g.gain.exponentialRampToValueAtTime(0.0004, t + decay);

      osc.connect(g);
      g.connect(tapBus);
      osc.start(t);
      osc.stop(t + decay + 0.008);
    }

    // 湿混凝土颗粒微敲击噪
    const grit = ctx.createBufferSource();
    grit.buffer = noiseBuffers.white;
    const gritBp = ctx.createBiquadFilter();
    gritBp.type = 'bandpass';
    gritBp.frequency.setValueAtTime(5200 * jitter, t);
    gritBp.Q.value = 1.6;
    const gritG = ctx.createGain();
    gritG.gain.setValueAtTime(0.28 * amp, t);
    gritG.gain.exponentialRampToValueAtTime(0.0005, t + 0.011);

    grit.connect(gritBp);
    gritBp.connect(gritG);
    gritG.connect(tapBus);
    grit.start(t, Math.random() * 1.4, 0.016);
  }

  function scheduleShellDrop(startTime, intensity = 1.0, multiBounce = true) {
    const t0 = Math.max(ctx.currentTime, startTime);
    scheduleSingleShellTap(t0, intensity);

    if (multiBounce) {
      // 二次与三次错位轻滚落（总计 3 声，如 +0ms, +85ms, +155ms）
      const dt2 = 0.078 + Math.random() * 0.022;
      const dt3 = dt2 + 0.062 + Math.random() * 0.024;
      scheduleSingleShellTap(t0 + dt2, intensity * 0.56);
      scheduleSingleShellTap(t0 + dt3, intensity * 0.27);
    }
  }

  // =========================================================================
  // 3A. 命中无人机/哨戒炮金属护甲：强化硬钢撞击爆噪 + 干脆跳弹金属擦音（零多余电子尾调）+ Hitmarker
  // =========================================================================
  function scheduleHitArmor(startTime) {
    const t = Math.max(ctx.currentTime, startTime);
    const j = 0.92 + Math.random() * 0.16;

    // 1. 保留并强化清脆标准 Hitmarker
    scheduleHitmarker(t, false);

    // 2. 重钢护甲闷击厚实体感（290Hz -> 125Hz，模拟高速弹头砸中厚装甲板）
    const thud = ctx.createOscillator();
    const thudG = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(295 * j, t);
    thud.frequency.exponentialRampToValueAtTime(118 * j, t + 0.036);
    thudG.gain.setValueAtTime(0.32, t);
    thudG.gain.exponentialRampToValueAtTime(0.0008, t + 0.044);
    thud.connect(thudG);
    thudG.connect(destination);
    thud.start(t);
    thud.stop(t + 0.050);

    // 3. 短促尖锐金属撞击过载爆噪（冷硬钢铁共振）
    const clangSrc = ctx.createBufferSource();
    clangSrc.buffer = noiseBuffers.white;
    const steelNode = createSteelResonator(t, destination, 0.44, 1.18 * j);
    const clangEnv = ctx.createGain();
    clangEnv.gain.setValueAtTime(0.001, t);
    clangEnv.gain.linearRampToValueAtTime(1.15, t + 0.0018);
    clangEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
    clangSrc.connect(clangEnv);
    clangEnv.connect(steelNode);
    clangSrc.start(t, Math.random() * 1.4, 0.058);

    // 4. 干脆利落的跳弹金属刮擦火花噪（无卡通电子扫频）
    const scrapeSrc = ctx.createBufferSource();
    scrapeSrc.buffer = noiseBuffers.white;
    const scrapeBp = ctx.createBiquadFilter();
    scrapeBp.type = 'bandpass';
    scrapeBp.frequency.setValueAtTime(5100 * j, t + 0.008);
    scrapeBp.frequency.exponentialRampToValueAtTime(3200 * j, t + 0.068);
    scrapeBp.Q.value = 3.6;

    const scrapeShaper = ctx.createWaveShaper();
    scrapeShaper.curve = steelGrindCurve;

    const scrapeG = ctx.createGain();
    scrapeG.gain.setValueAtTime(0.001, t + 0.008);
    scrapeG.gain.linearRampToValueAtTime(0.28, t + 0.014);
    scrapeG.gain.exponentialRampToValueAtTime(0.0006, t + 0.075);

    scrapeSrc.connect(scrapeBp);
    scrapeBp.connect(scrapeShaper);
    scrapeShaper.connect(scrapeG);
    scrapeG.connect(destination);
    scrapeSrc.start(t + 0.008, Math.random() * 1.3, 0.082);
  }

  // =========================================================================
  // 3B. 命中干扰塔核心/无人机弱点：强化干练 Hitmarker + 高频 AM 过载电流劈啪炸裂 + 闷重护盾震荡
  // =========================================================================
  function scheduleHitWeakpoint(startTime) {
    const t = Math.max(ctx.currentTime, startTime);
    const j = 0.95 + Math.random() * 0.10;

    // 1. 保留并强化清脆暴击 FPS Hitmarker
    scheduleHitmarker(t, true);

    // 2. 闷重能量护盾低频震荡（132Hz -> 50Hz，带 34Hz 振幅震颤）
    const shieldOsc = ctx.createOscillator();
    const shieldTrem = ctx.createOscillator();
    const shieldTremG = ctx.createGain();
    const shieldAmp = ctx.createGain();
    const shieldDrive = ctx.createWaveShaper();
    const shieldLp = ctx.createBiquadFilter();
    const shieldOut = ctx.createGain();

    shieldOsc.type = 'sawtooth';
    shieldOsc.frequency.setValueAtTime(132 * j, t);
    shieldOsc.frequency.exponentialRampToValueAtTime(52 * j, t + 0.145);

    shieldTrem.type = 'sine';
    shieldTrem.frequency.setValueAtTime(36, t);
    shieldTremG.gain.setValueAtTime(0.38, t);
    shieldAmp.gain.setValueAtTime(0.65, t);
    shieldTrem.connect(shieldTremG);
    shieldTremG.connect(shieldAmp.gain);

    shieldDrive.curve = heavyPunchCurve;
    shieldLp.type = 'lowpass';
    shieldLp.frequency.setValueAtTime(340, t);

    shieldOut.gain.setValueAtTime(0.001, t);
    shieldOut.gain.linearRampToValueAtTime(0.46, t + 0.005);
    shieldOut.gain.exponentialRampToValueAtTime(0.0008, t + 0.165);

    shieldOsc.connect(shieldAmp);
    shieldAmp.connect(shieldDrive);
    shieldDrive.connect(shieldLp);
    shieldLp.connect(shieldOut);
    shieldOut.connect(destination);

    shieldOsc.start(t);
    shieldTrem.start(t);
    shieldOsc.stop(t + 0.175);
    shieldTrem.stop(t + 0.175);

    // 3. 高频 AM 调制 + 重度过载的宽带电流劈啪炸裂（多簇高压电弧撕裂，取代干净合成器）
    const arcBursts = [
      { delay: 0.003, dur: 0.055, freq: 3800, gain: 0.38 },
      { delay: 0.032, dur: 0.048, freq: 5200, gain: 0.30 },
      { delay: 0.068, dur: 0.062, freq: 4400, gain: 0.24 },
    ];

    for (const burst of arcBursts) {
      const tb = t + burst.delay;
      const arcNoise = ctx.createBufferSource();
      arcNoise.buffer = noiseBuffers.white;

      const arcBp = ctx.createBiquadFilter();
      arcBp.type = 'bandpass';
      arcBp.frequency.setValueAtTime(burst.freq * j, tb);
      arcBp.Q.value = 1.4;

      // 高频 AM 斩波调制（135Hz 方波撕裂，营造真实高压电弧噼啪炸响）
      const amOsc = ctx.createOscillator();
      const amDepth = ctx.createGain();
      const amGate = ctx.createGain();
      amOsc.type = 'square';
      amOsc.frequency.setValueAtTime((128 + Math.random() * 65) * j, tb);
      amGate.gain.setValueAtTime(0.55, tb);
      amDepth.gain.setValueAtTime(0.55, tb);
      amOsc.connect(amDepth);
      amDepth.connect(amGate.gain);

      const arcClip = ctx.createWaveShaper();
      arcClip.curve = hardBlastCurve;

      const arcEnv = ctx.createGain();
      arcEnv.gain.setValueAtTime(0.001, tb);
      arcEnv.gain.linearRampToValueAtTime(burst.gain, tb + 0.0025);
      arcEnv.gain.exponentialRampToValueAtTime(0.0008, tb + burst.dur);

      arcNoise.connect(arcBp);
      arcBp.connect(amGate);
      amGate.connect(arcClip);
      arcClip.connect(arcEnv);
      arcEnv.connect(destination);

      arcNoise.start(tb, Math.random() * 1.3, burst.dur + 0.015);
      amOsc.start(tb);
      amOsc.stop(tb + burst.dur + 0.015);
    }
  }

  // =========================================================================
  // 4. 重钢机械咬合换弹音（空仓点击 / 卸弹匣 / 插弹匣低中频拍响 / 重钢滑轨拉栓）
  // =========================================================================
  // 4A. 空仓空击：双窄带 1.8k/3.6kHz + 过载钢铁撞针与机匣闷震
  function scheduleDryFire(startTime) {
    const t = Math.max(ctx.currentTime, startTime);

    const strikeSrc = ctx.createBufferSource();
    strikeSrc.buffer = noiseBuffers.white;
    const steel = createSteelResonator(t, destination, 0.42, 1.05);
    const strikeEnv = ctx.createGain();
    strikeEnv.gain.setValueAtTime(0.001, t);
    strikeEnv.gain.linearRampToValueAtTime(1.2, t + 0.0015);
    strikeEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.024);
    strikeSrc.connect(strikeEnv);
    strikeEnv.connect(steel);
    strikeSrc.start(t, Math.random() * 1.2, 0.030);

    // 机匣内部弹簧击锤实心短撞
    const hammer = ctx.createOscillator();
    const hg = ctx.createGain();
    hammer.type = 'triangle';
    hammer.frequency.setValueAtTime(380, t);
    hammer.frequency.exponentialRampToValueAtTime(155, t + 0.018);
    hg.gain.setValueAtTime(0.24, t);
    hg.gain.exponentialRampToValueAtTime(0.0007, t + 0.024);
    hammer.connect(hg);
    hg.connect(destination);
    hammer.start(t);
    hammer.stop(t + 0.030);
  }

  // 4B. 卸弹匣：重钢卡笋释放 + 沉重弹匣滑出井壁摩擦
  function scheduleMagOut(startTime) {
    const t = Math.max(ctx.currentTime, startTime);

    // 钢制弹匣释放钮清脆重响
    const latchSrc = ctx.createBufferSource();
    latchSrc.buffer = noiseBuffers.white;
    const latchSteel = createSteelResonator(t, destination, 0.36, 0.96);
    const latchEnv = ctx.createGain();
    latchEnv.gain.setValueAtTime(0.001, t);
    latchEnv.gain.linearRampToValueAtTime(1.1, t + 0.002);
    latchEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
    latchSrc.connect(latchEnv);
    latchEnv.connect(latchSteel);
    latchSrc.start(t, Math.random() * 1.2, 0.04);

    // 枪身脱扣轻低频共振
    const bodyPop = ctx.createOscillator();
    const popG = ctx.createGain();
    bodyPop.type = 'sine';
    bodyPop.frequency.setValueAtTime(215, t);
    bodyPop.frequency.exponentialRampToValueAtTime(98, t + 0.032);
    popG.gain.setValueAtTime(0.26, t);
    popG.gain.exponentialRampToValueAtTime(0.0008, t + 0.040);
    bodyPop.connect(popG);
    popG.connect(destination);
    bodyPop.start(t);
    bodyPop.stop(t + 0.048);

    // 弹匣沿钢制弹匣井滑出摩擦声
    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = noiseBuffers.white;
    const slideBp = ctx.createBiquadFilter();
    slideBp.type = 'bandpass';
    slideBp.frequency.setValueAtTime(1650, t + 0.026);
    slideBp.frequency.exponentialRampToValueAtTime(780, t + 0.165);
    slideBp.Q.value = 3.2;
    const slideClip = ctx.createWaveShaper();
    slideClip.curve = steelGrindCurve;
    const slideG = ctx.createGain();
    slideG.gain.setValueAtTime(0.001, t + 0.022);
    slideG.gain.linearRampToValueAtTime(0.26, t + 0.048);
    slideG.gain.exponentialRampToValueAtTime(0.0008, t + 0.175);

    slideSrc.connect(slideBp);
    slideBp.connect(slideClip);
    slideClip.connect(slideG);
    slideG.connect(destination);
    slideSrc.start(t + 0.022, Math.random() * 1.2, 0.18);
  }

  // 4C. 插弹匣：实心 160-240Hz 枪身受拍低中频闷响 + 重钢卡榫硬朗咬合
  function scheduleMagIn(startTime) {
    const t = Math.max(ctx.currentTime, startTime);

    // 引导插入短磨擦
    const guideSrc = ctx.createBufferSource();
    guideSrc.buffer = noiseBuffers.white;
    const guideBp = ctx.createBiquadFilter();
    guideBp.type = 'bandpass';
    guideBp.frequency.setValueAtTime(1180, t);
    guideBp.frequency.linearRampToValueAtTime(1760, t + 0.036);
    guideBp.Q.value = 2.8;
    const guideG = ctx.createGain();
    guideG.gain.setValueAtTime(0.001, t);
    guideG.gain.linearRampToValueAtTime(0.18, t + 0.012);
    guideG.gain.exponentialRampToValueAtTime(0.0008, t + 0.040);
    guideSrc.connect(guideBp);
    guideBp.connect(guideG);
    guideG.connect(destination);
    guideSrc.start(t, Math.random() * 1.2, 0.046);

    // 拍入到位：厚实 235Hz -> 165Hz -> 72Hz 枪身受拍低中频共振闷响！
    const tSeat = t + 0.032;
    const bodyRes = ctx.createOscillator();
    const subThump = ctx.createOscillator();
    const seatDrive = ctx.createWaveShaper();
    const seatLp = ctx.createBiquadFilter();
    const seatG = ctx.createGain();

    bodyRes.type = 'triangle';
    bodyRes.frequency.setValueAtTime(235, tSeat);
    bodyRes.frequency.exponentialRampToValueAtTime(158, tSeat + 0.035);
    bodyRes.frequency.exponentialRampToValueAtTime(76, tSeat + 0.085);

    subThump.type = 'sine';
    subThump.frequency.setValueAtTime(175, tSeat);
    subThump.frequency.exponentialRampToValueAtTime(64, tSeat + 0.075);

    seatDrive.curve = heavyPunchCurve;
    seatLp.type = 'lowpass';
    seatLp.frequency.setValueAtTime(420, tSeat);

    seatG.gain.setValueAtTime(0.001, tSeat);
    seatG.gain.linearRampToValueAtTime(0.68, tSeat + 0.004);
    seatG.gain.exponentialRampToValueAtTime(0.0008, tSeat + 0.095);

    bodyRes.connect(seatDrive);
    subThump.connect(seatDrive);
    seatDrive.connect(seatLp);
    seatLp.connect(seatG);
    seatG.connect(destination);
    bodyRes.start(tSeat);
    subThump.start(tSeat);
    bodyRes.stop(tSeat + 0.105);
    subThump.stop(tSeat + 0.105);

    // 重钢锁扣咬合双响（双窄带 1.8k / 3.6kHz 过载钢音）
    const lockSrc = ctx.createBufferSource();
    lockSrc.buffer = noiseBuffers.white;
    const lockSteel = createSteelResonator(tSeat + 0.012, destination, 0.46, 0.98);
    const lockEnv = ctx.createGain();
    lockEnv.gain.setValueAtTime(0.001, tSeat + 0.012);
    lockEnv.gain.linearRampToValueAtTime(1.25, tSeat + 0.015);
    lockEnv.gain.exponentialRampToValueAtTime(0.001, tSeat + 0.056);
    lockSrc.connect(lockEnv);
    lockEnv.connect(lockSteel);
    lockSrc.start(tSeat + 0.012, Math.random() * 1.2, 0.065);
  }

  // 4D. 拉动枪栓：双窄带 1.8kHz + 3.6kHz 过载冷硬钢轨后拉 + 弹簧释放猛烈闭锁
  function scheduleBoltRack(startTime) {
    const t = Math.max(ctx.currentTime, startTime);

    // 第一段：后拉枪栓（金属滑轨冷硬摩擦 + 复进簧压缩）
    const pullSrc = ctx.createBufferSource();
    pullSrc.buffer = noiseBuffers.white;
    const pullSteel = createSteelResonator(t, destination, 0.34, 0.92);
    const pullEnv = ctx.createGain();
    pullEnv.gain.setValueAtTime(0.001, t);
    pullEnv.gain.linearRampToValueAtTime(0.95, t + 0.022);
    pullEnv.gain.setValueAtTime(0.85, t + 0.072);
    pullEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.108);
    pullSrc.connect(pullEnv);
    pullEnv.connect(pullSteel);
    pullSrc.start(t, Math.random() * 1.1, 0.12);

    // 后拉到底金属止点轻磕
    const stopOsc = ctx.createOscillator();
    const stopG = ctx.createGain();
    stopOsc.type = 'triangle';
    stopOsc.frequency.setValueAtTime(240, t + 0.088);
    stopOsc.frequency.exponentialRampToValueAtTime(125, t + 0.115);
    stopG.gain.setValueAtTime(0.24, t + 0.088);
    stopG.gain.exponentialRampToValueAtTime(0.0008, t + 0.122);
    stopOsc.connect(stopG);
    stopG.connect(destination);
    stopOsc.start(t + 0.088);
    stopOsc.stop(t + 0.128);

    // 第二段：松手弹簧猛烈释放复进闭锁（重钢双窄带硬撞 + 210Hz 枪膛共振）
    const tRel = t + 0.145;
    const slamSrc = ctx.createBufferSource();
    slamSrc.buffer = noiseBuffers.white;
    const slamSteel = createSteelResonator(tRel, destination, 0.54, 1.04);
    const slamEnv = ctx.createGain();
    slamEnv.gain.setValueAtTime(0.001, tRel);
    slamEnv.gain.linearRampToValueAtTime(1.35, tRel + 0.002);
    slamEnv.gain.exponentialRampToValueAtTime(0.001, tRel + 0.062);
    slamSrc.connect(slamEnv);
    slamEnv.connect(slamSteel);
    slamSrc.start(tRel, Math.random() * 1.1, 0.072);

    const chamberThud = ctx.createOscillator();
    const chamberG = ctx.createGain();
    chamberThud.type = 'sine';
    chamberThud.frequency.setValueAtTime(218, tRel);
    chamberThud.frequency.exponentialRampToValueAtTime(84, tRel + 0.056);
    chamberG.gain.setValueAtTime(0.46, tRel);
    chamberG.gain.exponentialRampToValueAtTime(0.0008, tRel + 0.068);
    chamberThud.connect(chamberG);
    chamberG.connect(destination);
    chamberThud.start(tRel);
    chamberThud.stop(tRel + 0.075);
  }

  // =========================================================================
  // 5. 重做敌方红线锁定预警音：冷峻压迫的赛博战术阶梯雷达短脉冲 + 克制底层充能低鸣 + 锋利锁定“哔”
  // =========================================================================
  function scheduleWarningCharge(startTime, duration = 0.72) {
    const t = Math.max(ctx.currentTime, startTime);
    const scale = Math.max(0.55, duration / 0.72);

    // 底层：极克制上升锯齿波充能低鸣（严格压低过滤，毫无卡通警笛滑音！）
    const humOsc = ctx.createOscillator();
    const humLp = ctx.createBiquadFilter();
    const humG = ctx.createGain();
    humOsc.type = 'sawtooth';
    humOsc.frequency.setValueAtTime(115, t);
    humOsc.frequency.exponentialRampToValueAtTime(265, t + 0.60 * scale);

    humLp.type = 'lowpass';
    humLp.frequency.setValueAtTime(420, t);
    humLp.frequency.linearRampToValueAtTime(880, t + 0.60 * scale);
    humLp.Q.value = 1.6;

    humG.gain.setValueAtTime(0.001, t);
    humG.gain.linearRampToValueAtTime(0.09, t + 0.52 * scale);
    humG.gain.exponentialRampToValueAtTime(0.0007, t + 0.66 * scale);

    humOsc.connect(humLp);
    humLp.connect(humG);
    humG.connect(destination);
    humOsc.start(t);
    humOsc.stop(t + 0.68 * scale);

    // 主体：4 声间隔逐渐加快的冷冽高频战术雷达短脉冲（1400 -> 1650 -> 1920 -> 2200 Hz）
    const pulses = [
      { offset: 0.00, freq: 1400, dur: 0.042, amp: 0.14 },
      { offset: 0.21, freq: 1650, dur: 0.038, amp: 0.16 },
      { offset: 0.37, freq: 1920, dur: 0.034, amp: 0.18 },
      { offset: 0.49, freq: 2200, dur: 0.030, amp: 0.20 },
    ];

    for (const p of pulses) {
      const tp = t + p.offset * scale;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const hp = ctx.createBiquadFilter();
      const g = ctx.createGain();

      oscA.type = 'square';
      oscB.type = 'triangle';
      oscA.frequency.setValueAtTime(p.freq, tp);
      oscB.frequency.setValueAtTime(p.freq * 0.5, tp);

      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(p.freq, tp);
      hp.Q.value = 2.4;

      g.gain.setValueAtTime(0.0008, tp);
      g.gain.linearRampToValueAtTime(p.amp, tp + 0.0025);
      g.gain.setValueAtTime(p.amp * 0.92, tp + p.dur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0006, tp + p.dur);

      oscA.connect(hp);
      oscB.connect(hp);
      hp.connect(g);
      g.connect(destination);

      oscA.start(tp);
      oscB.start(tp);
      oscA.stop(tp + p.dur + 0.008);
      oscB.stop(tp + p.dur + 0.008);
    }

    // 锁定完成：一声短促锋利、极具压迫感的火控锁定警告“哔！”
    const tLock = t + 0.60 * scale;
    const lockDur = 0.088;
    const lockHi = ctx.createOscillator();
    const lockMid = ctx.createOscillator();
    const lockBp = ctx.createBiquadFilter();
    const lockG = ctx.createGain();

    lockHi.type = 'square';
    lockMid.type = 'triangle';
    lockHi.frequency.setValueAtTime(2640, tLock);
    lockMid.frequency.setValueAtTime(1320, tLock);

    lockBp.type = 'lowpass';
    lockBp.frequency.setValueAtTime(4600, tLock);

    lockG.gain.setValueAtTime(0.001, tLock);
    lockG.gain.linearRampToValueAtTime(0.24, tLock + 0.0025);
    lockG.gain.setValueAtTime(0.21, tLock + lockDur * 0.78);
    lockG.gain.exponentialRampToValueAtTime(0.0006, tLock + lockDur);

    lockHi.connect(lockBp);
    lockMid.connect(lockBp);
    lockBp.connect(lockG);
    lockG.connect(destination);

    lockHi.start(tLock);
    lockMid.start(tLock);
    lockHi.stop(tLock + lockDur + 0.01);
    lockMid.stop(tLock + lockDur + 0.01);
  }

  // =========================================================================
  // 6. 阶段 4 实战音效：湿滑地面/钢格栅脚步声、敌方能量炮、大爆炸、玩家受击、胜利/失联提示
  // =========================================================================
  function scheduleFootstep(startTime, isSprint = false, onMetal = false) {
    const t = Math.max(ctx.currentTime, startTime);
    const j = 0.88 + Math.random() * 0.24;
    const gainScale = isSprint ? 1.25 : 0.92;

    // 胶靴低频闷踏
    const thud = ctx.createOscillator();
    const thudG = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime((onMetal ? 148 : 112) * j, t);
    thud.frequency.exponentialRampToValueAtTime(44 * j, t + 0.055);
    thudG.gain.setValueAtTime(0.001, t);
    thudG.gain.linearRampToValueAtTime(0.22 * gainScale, t + 0.005);
    thudG.gain.exponentialRampToValueAtTime(0.0006, t + 0.068);
    thud.connect(thudG);
    thudG.connect(destination);
    thud.start(t);
    thud.stop(t + 0.075);

    // 湿滑积水轻巧飞溅（带通高频短促水花声）
    const splash = ctx.createBufferSource();
    splash.buffer = noiseBuffers.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((onMetal ? 2600 : 3250) * j, t);
    bp.Q.value = onMetal ? 2.4 : 1.4;
    const spG = ctx.createGain();
    spG.gain.setValueAtTime(0.001, t);
    spG.gain.linearRampToValueAtTime(0.11 * gainScale, t + 0.007);
    spG.gain.exponentialRampToValueAtTime(0.0006, t + 0.072);
    splash.connect(bp);
    bp.connect(spG);
    spG.connect(destination);
    splash.start(t, Math.random() * 1.4, 0.085);

    if (onMetal) {
      // 钢格栅高台金属空腔轻颤音
      const clang = ctx.createBufferSource();
      clang.buffer = noiseBuffers.white;
      const steel = createSteelResonator(t, destination, 0.14 * gainScale, 0.72 * j);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.8, t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      clang.connect(env);
      env.connect(steel);
      clang.start(t, Math.random() * 1.2, 0.065);
    }
  }

  function scheduleEnemyFire(startTime, isTurret = false) {
    const t = Math.max(ctx.currentTime, startTime);
    const j = 0.94 + Math.random() * 0.12;

    // 冷锐敌方高能电磁弹发射音（与玩家重锤实弹清晰区分）
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = isTurret ? 'sawtooth' : 'square';
    osc.frequency.setValueAtTime((isTurret ? 620 : 880) * j, t);
    osc.frequency.exponentialRampToValueAtTime((isTurret ? 145 : 220) * j, t + 0.11);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, t);
    lp.frequency.exponentialRampToValueAtTime(480, t + 0.12);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(isTurret ? 0.34 : 0.28, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0007, t + 0.13);

    osc.connect(lp);
    lp.connect(g);
    g.connect(destination);
    osc.start(t);
    osc.stop(t + 0.14);

    // 炮口高频放电爆裂
    const snap = ctx.createBufferSource();
    snap.buffer = noiseBuffers.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400 * j, t);
    bp.Q.value = 1.8;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.24, t);
    sg.gain.exponentialRampToValueAtTime(0.0007, t + 0.042);
    snap.connect(bp);
    bp.connect(sg);
    sg.connect(destination);
    snap.start(t, Math.random() * 1.2, 0.05);
  }

  function scheduleExplosion(startTime, scale = 1.0) {
    const t = Math.max(ctx.currentTime, startTime);
    const s = Math.max(0.65, Math.min(1.6, scale));
    const dur = 0.85 * s;

    const expBus = ctx.createGain();
    expBus.gain.setValueAtTime(Math.min(1.0, 0.72 * s), t);
    expBus.connect(destination);

    // 1. 胸腔冲击波超低频下潜（130Hz -> 24Hz）
    const sub = ctx.createOscillator();
    const subDrive = ctx.createWaveShaper();
    const subLp = ctx.createBiquadFilter();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(128, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.42 * s);
    subDrive.curve = heavyPunchCurve;
    subLp.type = 'lowpass';
    subLp.frequency.setValueAtTime(260, t);
    subG.gain.setValueAtTime(0.001, t);
    subG.gain.linearRampToValueAtTime(0.95, t + 0.008);
    subG.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.78);
    sub.connect(subDrive);
    subDrive.connect(subLp);
    subLp.connect(subG);
    subG.connect(expBus);
    sub.start(t);
    sub.stop(t + dur * 0.82);

    // 2. 重度削波宽带大爆炸轰鸣（粉红噪过载 + 低通扫落）
    const roar = ctx.createBufferSource();
    roar.buffer = noiseBuffers.pink;
    const roarLp = ctx.createBiquadFilter();
    roarLp.type = 'lowpass';
    roarLp.frequency.setValueAtTime(2800, t);
    roarLp.frequency.exponentialRampToValueAtTime(190, t + dur);
    const roarPre = ctx.createGain();
    roarPre.gain.setValueAtTime(3.2, t);
    const roarClip = ctx.createWaveShaper();
    roarClip.curve = hardBlastCurve;
    const roarG = ctx.createGain();
    roarG.gain.setValueAtTime(0.001, t);
    roarG.gain.linearRampToValueAtTime(0.82, t + 0.012);
    roarG.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    roar.connect(roarLp);
    roarLp.connect(roarPre);
    roarPre.connect(roarClip);
    roarClip.connect(roarG);
    roarG.connect(expBus);
    roar.start(t, Math.random() * 1.4, dur + 0.05);

    // 3. 金属碎片与电弧噼啪爆裂
    const crack = ctx.createBufferSource();
    crack.buffer = noiseBuffers.white;
    const crackSteel = createSteelResonator(t + 0.015, expBus, 0.42, 0.88);
    const crackEnv = ctx.createGain();
    crackEnv.gain.setValueAtTime(0.001, t + 0.015);
    crackEnv.gain.linearRampToValueAtTime(1.1, t + 0.022);
    crackEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.28 * s);
    crack.connect(crackEnv);
    crackEnv.connect(crackSteel);
    crack.start(t + 0.015, Math.random() * 1.1, 0.30 * s);
  }

  function schedulePlayerHit(startTime) {
    const t = Math.max(ctx.currentTime, startTime);

    // 护盾受击低频胸腔闷击
    const thump = ctx.createOscillator();
    const thumpDrive = ctx.createWaveShaper();
    const thumpG = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(140, t);
    thump.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    thumpDrive.curve = heavyPunchCurve;
    thumpG.gain.setValueAtTime(0.001, t);
    thumpG.gain.linearRampToValueAtTime(0.62, t + 0.006);
    thumpG.gain.exponentialRampToValueAtTime(0.0008, t + 0.17);
    thump.connect(thumpDrive);
    thumpDrive.connect(thumpG);
    thumpG.connect(destination);
    thump.start(t);
    thump.stop(t + 0.18);

    // 护盾扰动短电音
    const buzz = ctx.createBufferSource();
    buzz.buffer = noiseBuffers.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.13);
    bp.Q.value = 2.6;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.28, t);
    bg.gain.exponentialRampToValueAtTime(0.0007, t + 0.14);
    buzz.connect(bp);
    bp.connect(bg);
    bg.connect(destination);
    buzz.start(t, Math.random() * 1.2, 0.15);
  }

  function scheduleVictory(startTime) {
    const t = Math.max(ctx.currentTime, startTime);
    // 信号恢复：冷冽明澈的赛博大七和弦上升脉冲（D4 -> A4 -> C#5 -> E5 -> A5）
    const notes = [
      { freq: 293.66, offset: 0.00, dur: 0.72, amp: 0.16 },
      { freq: 440.00, offset: 0.10, dur: 0.76, amp: 0.18 },
      { freq: 554.37, offset: 0.22, dur: 0.84, amp: 0.18 },
      { freq: 659.25, offset: 0.34, dur: 0.92, amp: 0.20 },
      { freq: 880.00, offset: 0.48, dur: 1.10, amp: 0.22 },
    ];
    for (const n of notes) {
      const tn = t + n.offset;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      oscA.type = 'triangle';
      oscB.type = 'sine';
      oscA.frequency.setValueAtTime(n.freq, tn);
      oscB.frequency.setValueAtTime(n.freq * 2.0, tn);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2800, tn);
      lp.frequency.exponentialRampToValueAtTime(920, tn + n.dur);
      g.gain.setValueAtTime(0.0008, tn);
      g.gain.linearRampToValueAtTime(n.amp, tn + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0006, tn + n.dur);
      oscA.connect(lp);
      oscB.connect(lp);
      lp.connect(g);
      g.connect(destination);
      oscA.start(tn);
      oscB.start(tn);
      oscA.stop(tn + n.dur + 0.03);
      oscB.stop(tn + n.dur + 0.03);
    }
  }

  function scheduleDefeat(startTime) {
    const t = Math.max(ctx.currentTime, startTime);
    const notes = [
      { freq: 311.13, offset: 0.00, dur: 0.42 },
      { freq: 233.08, offset: 0.20, dur: 0.50 },
      { freq: 155.56, offset: 0.42, dur: 0.85 },
    ];
    for (const n of notes) {
      const tn = t + n.offset;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(n.freq, tn);
      osc.frequency.exponentialRampToValueAtTime(n.freq * 0.86, tn + n.dur);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(720, tn);
      lp.frequency.exponentialRampToValueAtTime(180, tn + n.dur);
      g.gain.setValueAtTime(0.001, tn);
      g.gain.linearRampToValueAtTime(0.20, tn + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0006, tn + n.dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(destination);
      osc.start(tn);
      osc.stop(tn + n.dur + 0.03);
    }
  }

  return {
    scheduleGunshot,
    scheduleShellDrop,
    scheduleHitArmor,
    scheduleHitWeakpoint,
    scheduleDryFire,
    scheduleMagOut,
    scheduleMagIn,
    scheduleBoltRack,
    scheduleWarningCharge,
    scheduleFootstep,
    scheduleEnemyFire,
    scheduleExplosion,
    schedulePlayerHit,
    scheduleVictory,
    scheduleDefeat,
  };
}

export function createAudioEngine() {
  let ctx = null;
  let bus = null;
  let noiseBuffers = null;
  let softClipCurve = null;
  let synth = null;

  let ambienceStarted = false;
  let ambienceNodes = [];
  let muted = false;

  try {
    muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    muted = false;
  }

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return false;

    ctx = new AudioCtx();
    noiseBuffers = createNoiseBuffers(ctx);
    softClipCurve = createSoftClipCurve(3.0, 0.12);
    bus = createMasterBus(ctx, muted ? 0.0 : 0.86);
    synth = createSynthCore(ctx, bus.sfxGain, noiseBuffers, softClipCurve);
    return true;
  }

  function startAmbience() {
    if (!ensureContext() || ambienceStarted) return;
    ambienceStarted = true;

    const now = ctx.currentTime;
    ambienceNodes = buildAmbienceNodes(ctx, bus.ambienceGain, noiseBuffers, now, null);

    // 平滑淡入加厚雨夜天台氛围
    bus.ambienceGain.gain.cancelScheduledValues(now);
    bus.ambienceGain.gain.setValueAtTime(0.0001, now);
    bus.ambienceGain.gain.exponentialRampToValueAtTime(0.62, now + 1.3);
  }

  async function unlock() {
    if (!ensureContext()) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // 无用户手势环境静默等待下次交互
      }
    }
    startAmbience();
    return ctx.state === 'running';
  }

  const onFirstGesture = () => {
    unlock().then((running) => {
      if (running) {
        window.removeEventListener('pointerdown', onFirstGesture);
        window.removeEventListener('keydown', onFirstGesture);
      }
    });
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });

  // 高频音效并发节流时间戳，避免全自动扫射/多敌齐射瞬间堆积数百节点导致音频线程抖动
  let lastShellDropAt = -1;
  let lastEnemyFireAt = -1;
  let lastHitAt = -1;

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // 忽略受限存储
    }
    if (ctx && bus?.masterGain) {
      const now = ctx.currentTime;
      bus.masterGain.gain.cancelScheduledValues(now);
      bus.masterGain.gain.setTargetAtTime(muted ? 0.0 : 0.86, now, 0.02);
    }
    return muted;
  }

  function toggleMuted() {
    return setMuted(!muted);
  }

  function isMuted() {
    return muted;
  }

  function canTrigger() {
    if (!ensureContext()) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      // 挂起态跳过排程，杜绝用户首次点击恢复上下文时堆积音效瞬间炸响
      return false;
    }
    return ctx.state === 'running' && Boolean(synth);
  }

  function playGunshot(comboIndex = 0, autoShellDrop = false) {
    if (!canTrigger()) return false;
    const now = ctx.currentTime;
    synth.scheduleGunshot(now, comboIndex);
    if (autoShellDrop) {
      const delaySec = 0.25 + Math.random() * 0.04;
      synth.scheduleShellDrop(now + delaySec, 0.92, true);
    }
    return true;
  }

  function playShellDrop(delayMs = 0, intensity = 1.0) {
    if (!canTrigger()) return false;
    const now = ctx.currentTime + Math.max(0, delayMs) / 1000;
    if (now - lastShellDropAt < 0.055) return false;
    lastShellDropAt = now;
    synth.scheduleShellDrop(now, intensity, true);
    return true;
  }

  function playHitArmor() {
    if (!canTrigger()) return false;
    const now = ctx.currentTime;
    if (now - lastHitAt < 0.032) return false;
    lastHitAt = now;
    synth.scheduleHitArmor(now);
    return true;
  }

  function playHitWeakpoint() {
    if (!canTrigger()) return false;
    const now = ctx.currentTime;
    if (now - lastHitAt < 0.032) return false;
    lastHitAt = now;
    synth.scheduleHitWeakpoint(now);
    return true;
  }

  function playDryFire() {
    if (!canTrigger()) return false;
    synth.scheduleDryFire(ctx.currentTime);
    return true;
  }

  function playMagOut() {
    if (!canTrigger()) return false;
    synth.scheduleMagOut(ctx.currentTime);
    return true;
  }

  function playMagIn() {
    if (!canTrigger()) return false;
    synth.scheduleMagIn(ctx.currentTime);
    return true;
  }

  function playBoltRack() {
    if (!canTrigger()) return false;
    synth.scheduleBoltRack(ctx.currentTime);
    return true;
  }

  function playWarningCharge(duration = 0.72) {
    if (!canTrigger()) return false;
    synth.scheduleWarningCharge(ctx.currentTime, duration);
    return true;
  }

  function playFootstep(isSprint = false, onMetal = false) {
    if (!canTrigger()) return false;
    synth.scheduleFootstep(ctx.currentTime, isSprint, onMetal);
    return true;
  }

  function playEnemyFire(isTurret = false) {
    if (!canTrigger()) return false;
    const now = ctx.currentTime;
    if (now - lastEnemyFireAt < 0.055) return false;
    lastEnemyFireAt = now;
    synth.scheduleEnemyFire(now, isTurret);
    return true;
  }

  function playExplosion(scale = 1.0) {
    if (!canTrigger()) return false;
    synth.scheduleExplosion(ctx.currentTime, scale);
    return true;
  }

  function playPlayerHit() {
    if (!canTrigger()) return false;
    synth.schedulePlayerHit(ctx.currentTime);
    return true;
  }

  function playVictory() {
    if (!canTrigger()) return false;
    synth.scheduleVictory(ctx.currentTime);
    return true;
  }

  function playDefeat() {
    if (!canTrigger()) return false;
    synth.scheduleDefeat(ctx.currentTime);
    return true;
  }

  /**
   * 自动化无错自检：使用 OfflineAudioContext + 正式母带链渲染全部 16 类纯代码音效节点，
   * 验证零异常、生成饱满无削波失真且无 NaN 的真实 PCM 波形。
   */
  async function runSelfTest() {
    const testedSounds = [
      'gunshot',
      'shellDrop',
      'hitArmor',
      'hitWeakpoint',
      'dryFire',
      'magOut',
      'magIn',
      'boltRack',
      'warningCharge',
      'footstepWet',
      'footstepMetal',
      'enemyFire',
      'explosion',
      'playerHit',
      'victoryChime',
      'ambienceRainAndTowerHum',
    ];

    const OfflineCtx = getOfflineAudioContextCtor();
    if (!OfflineCtx) {
      return { ok: false, error: 'OfflineAudioContext unavailable', testedSounds };
    }

    const sampleRate = 22050;
    const durationSec = 2.0;
    const offline = new OfflineCtx(2, Math.floor(sampleRate * durationSec), sampleRate);
    const buffers = createNoiseBuffers(offline);
    const curve = createSoftClipCurve(3.0, 0.12);
    const testBus = createMasterBus(offline, 0.86);
    testBus.ambienceGain.gain.setValueAtTime(0.45, 0);

    const testSynth = createSynthCore(offline, testBus.sfxGain, buffers, curve);
    testSynth.scheduleGunshot(0.02, 0);
    testSynth.scheduleShellDrop(0.27, 1.0, true);
    testSynth.scheduleHitArmor(0.44);
    testSynth.scheduleHitWeakpoint(0.58);
    testSynth.scheduleDryFire(0.72);
    testSynth.scheduleMagOut(0.78);
    testSynth.scheduleMagIn(0.96);
    testSynth.scheduleBoltRack(1.12);
    testSynth.scheduleWarningCharge(0.48, 0.72);
    testSynth.scheduleFootstep(0.18, false, false);
    testSynth.scheduleFootstep(0.36, true, true);
    testSynth.scheduleEnemyFire(0.65, false);
    testSynth.scheduleExplosion(0.88, 1.25);
    testSynth.schedulePlayerHit(1.22);
    testSynth.scheduleVictory(1.30);
    buildAmbienceNodes(offline, testBus.ambienceGain, buffers, 0, 0.75);

    const rendered = await offline.startRendering();
    const ch0 = rendered.getChannelData(0);
    let peak = 0;
    let rmsAccum = 0;
    let hasNaN = false;
    for (let i = 0; i < ch0.length; i += 1) {
      const v = ch0[i];
      if (!Number.isFinite(v)) {
        hasNaN = true;
        break;
      }
      const av = Math.abs(v);
      if (av > peak) peak = av;
      rmsAccum += v * v;
    }
    const rms = Math.sqrt(rmsAccum / Math.max(1, ch0.length));

    ensureContext();
    return {
      ok: !hasNaN && peak > 0.05 && peak <= 1.0 && rms > 0.005,
      contextState: ctx?.state || 'uninitialized',
      muted,
      sampleRate,
      peak: Number(peak.toFixed(4)),
      rms: Number(rms.toFixed(4)),
      hasNaN,
      soundCount: testedSounds.length,
      testedSounds,
    };
  }

  function dispose() {
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
    for (const node of ambienceNodes) {
      try {
        node.stop();
      } catch {
        // 忽略已停止节点
      }
    }
    ambienceNodes = [];
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    setMuted,
    toggleMuted,
    isMuted,
    startAmbience,
    playGunshot,
    playShellDrop,
    playHitArmor,
    playHitWeakpoint,
    playDryFire,
    playMagOut,
    playMagIn,
    playBoltRack,
    playWarningCharge,
    playFootstep,
    playEnemyFire,
    playExplosion,
    playPlayerHit,
    playVictory,
    playDefeat,
    runSelfTest,
    dispose,
  };
}
