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
  };

  window.__DEBUG__ = debugApi;
  return debugApi;
}
