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
      return context.startMission?.({ lockPointer: false }) ?? true;
    },

    showTestBench() {
      context.hideLoadingScreen?.();
      return context.applyCameraPreset?.(2) ?? false;
    },

    getCameraPresets() {
      return (context.getCameraPresets?.() || []).map((p) => ({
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
      return context.applyCameraPreset?.(indexOrId) ?? false;
    },

    getMetrics() {
      return context.getMetrics?.() ?? {};
    },

    setQuality(tier) {
      return context.setQuality?.(tier);
    },

    setDevBarVisible(visible) {
      return context.setDevBarVisible?.(Boolean(visible)) ?? false;
    },

    // =========================================================================
    // 阶段 4 实战循环 & 确定性 5 场景验收接口
    // =========================================================================
    getStage4Shots() {
      return context.getStage4Shots?.() || [];
    },

    applyStage4Shot(slotIndex) {
      return context.applyStage4Shot?.(slotIndex) ?? null;
    },

    enterBriefing() {
      context.enterBriefing?.();
      return true;
    },

    triggerFire() {
      return context.triggerFire?.() ?? false;
    },

    triggerReload() {
      return context.triggerReload?.() ?? false;
    },

    setMuted(muted) {
      return context.setMuted?.(Boolean(muted)) ?? false;
    },

    async testAudioEngine() {
      if (!context.testAudioEngine) {
        return { ok: false, error: 'audio engine not mounted' };
      }
      return context.testAudioEngine();
    },

    getGameState() {
      return context.getGameState?.() ?? null;
    },
  };

  window.__DEBUG__ = debugApi;
  return debugApi;
}
