/**
 * 挂载 window.__DEBUG__ 视觉自检与验收接口
 * 严格遵循项目铁律：startGame / showTestBench / getCameraPresets / applyCameraPreset / getMetrics
 */
export function initDebugInterface(context) {
  let readyResolved = false;
  let resolveReady;
  const readyPromise = new Promise((resolve) => {
    resolveReady = resolve;
  });

  const debugApi = {
    get ready() {
      return readyResolved;
    },

    isReady() {
      return readyResolved;
    },

    waitForReady() {
      return readyPromise;
    },

    markReady() {
      if (!readyResolved) {
        readyResolved = true;
        resolveReady(true);
      }
    },

    startGame() {
      context.hideLoadingScreen?.();
      context.applyCameraPreset(context.defaultPresetIndex ?? 0);
      return true;
    },

    showTestBench() {
      context.hideLoadingScreen?.();
      return context.applyCameraPreset(2);
    },

    getCameraPresets() {
      return context.getCameraPresets().map((p) => ({
        index: p.index,
        id: p.id,
        stage: p.stage || 1,
        name: p.name,
        position: [...p.position],
        target: [...p.target],
        fov: p.fov,
      }));
    },

    applyCameraPreset(indexOrId) {
      return context.applyCameraPreset(indexOrId);
    },

    getMetrics() {
      return context.getMetrics();
    },

    setQuality(tier) {
      return context.setQuality(tier);
    },

    setUiVisible(visible) {
      context.setUiVisible?.(Boolean(visible));
      return Boolean(visible);
    },

    // =========================================================================
    // 阶段 3 确定性打击感展示 & Web Audio 音效自检接口
    // =========================================================================
    getStage3Shots() {
      return context.getStage3Shots?.() || [];
    },

    applyStage3Shot(slotIndex) {
      return context.applyStage3Shot?.(slotIndex) ?? null;
    },

    triggerFire() {
      return context.triggerFire?.() ?? false;
    },

    triggerBurst(count = 5) {
      return context.triggerBurst?.(count) ?? false;
    },

    triggerReload() {
      return context.triggerReload?.() ?? false;
    },

    setMuted(muted) {
      return context.setMuted?.(Boolean(muted)) ?? false;
    },

    setDroneWarningCharge(level) {
      return context.setDroneWarningCharge?.(Number(level) || 0) ?? false;
    },

    async testAudioEngine() {
      if (!context.testAudioEngine) {
        return { ok: false, error: 'audio engine not mounted' };
      }
      return context.testAudioEngine();
    },

    getCombatState() {
      return context.getCombatState?.() ?? null;
    },
  };

  window.__DEBUG__ = debugApi;
  return debugApi;
}
