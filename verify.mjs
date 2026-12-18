import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const DIST_HTML_PATH = path.resolve('dist/index.html');
const SCREENSHOTS_DIR = path.resolve('screenshots');
const VIEWPORT = { width: 1280, height: 720 };

const WEBGL_ARGS = [
  '--use-gl=angle',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--enable-unsafe-swiftshader',
  '--autoplay-policy=no-user-gesture-required',
];

async function waitFrames(page, count = 6) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let left = n;
        function step() {
          left -= 1;
          if (left <= 0) return resolve();
          requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      }),
    count
  );
}

async function measureFps(page, durationMs = 1300) {
  return page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        let frames = 0;
        let start = 0;
        function tick(now) {
          if (!start) start = now;
          frames += 1;
          const elapsed = now - start;
          if (elapsed >= ms) {
            const fps = elapsed > 0 ? ((frames - 1) * 1000) / elapsed : 0;
            resolve(Number(fps.toFixed(1)));
            return;
          }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
    durationMs
  );
}

function prepareScreenshotsDir() {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  for (const file of fs.readdirSync(SCREENSHOTS_DIR)) {
    if (file.startsWith('stage4-') && file.endsWith('.png')) {
      fs.unlinkSync(path.join(SCREENSHOTS_DIR, file));
    }
  }
}

async function main() {
  let browser = null;
  const errors = [];
  const blockedExternalRequests = [];
  const savedScreenshots = [];

  try {
    // 1. 检查单文件离线产物 dist/index.html 并记录精确体积
    if (!fs.existsSync(DIST_HTML_PATH)) {
      throw new Error(`未找到打包产物 ${DIST_HTML_PATH}，请先运行 npm run build`);
    }
    const stat = fs.statSync(DIST_HTML_PATH);
    const sizeBytes = stat.size;
    const sizeKB = Number((sizeBytes / 1024).toFixed(2));
    const sizeMB = Number((sizeBytes / (1024 * 1024)).toFixed(3));
    const fileUrl = pathToFileURL(DIST_HTML_PATH).href;

    console.log(`[verify] 离线单文件目标: ${DIST_HTML_PATH}`);
    console.log(`[verify] 文件体积: ${sizeBytes} bytes (${sizeKB} KB / ${sizeMB} MB)`);

    // 2. 启动本机 Chrome（严禁下载浏览器本体）
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: WEBGL_ARGS,
    });

    const context = await browser.newContext({ viewport: VIEWPORT });
    const page = await context.newPage();

    // 3. 彻底断网隔离拦截器：放行仅限 file:/data:/blob:，强行拦截并记录任何外网请求
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith('file://') || url.startsWith('data:') || url.startsWith('blob:')) {
        return route.continue();
      }
      blockedExternalRequests.push(url);
      return route.abort('internetdisconnected');
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`[console.error] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      errors.push(`[pageerror] ${err.stack || err.message || String(err)}`);
    });
    page.on('requestfailed', (req) => {
      const reason = req.failure()?.errorText || 'unknown';
      if (reason !== 'net::ERR_ABORTED') {
        errors.push(`[requestfailed] ${req.url()} (${reason})`);
      }
    });

    // 4. 模拟彻底断网双击打开 dist/index.html
    await page.goto(fileUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    await page.waitForFunction(() => Boolean(window.__DEBUG__), { timeout: 12000 });
    await page.evaluate(async () => {
      if (typeof window.__DEBUG__.waitForReady === 'function') {
        await Promise.race([
          window.__DEBUG__.waitForReady(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('GPU 贴图烘焙超时 (25s)')), 25000)),
        ]);
      }
    });

    const webglInfo = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      if (!gl) return { supported: false };
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        supported: true,
        version: gl.getParameter(gl.VERSION),
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      };
    });

    // 强制锁定 HIGH 画质进行全面性能与画面验收
    await page.evaluate(() => {
      window.__DEBUG__.setQuality('high');
      window.__DEBUG__.setDevBarVisible(false);
    });
    await waitFrames(page, 10);

    // 5. Web Audio 16 类纯代码合成音效离线自检
    const audioTest = await page.evaluate(async () => window.__DEBUG__.testAudioEngine());

    // 6. 实战混战实测 FPS 与 Draw Calls（进入游戏并连续开火交战）
    await page.evaluate(() => {
      window.__DEBUG__.startGame();
      for (let i = 0; i < 4; i += 1) {
        setTimeout(() => window.__DEBUG__.triggerFire(), i * 110);
      }
    });
    await waitFrames(page, 10);
    const combatFps = await measureFps(page, 1300);
    const liveCombatMetrics = await page.evaluate(() => window.__DEBUG__.getMetrics());

    // 7. 依次截取 5 张阶段 4 实战高清验收图（screenshots/stage4-0.png ~ stage4-4.png）
    prepareScreenshotsDir();
    const stage4Shots = await page.evaluate(() => window.__DEBUG__.getStage4Shots());
    const shotCount = Math.max(5, stage4Shots.length);
    const shotMetrics = [];

    for (let i = 0; i < shotCount; i += 1) {
      const info = await page.evaluate((idx) => window.__DEBUG__.applyStage4Shot(idx), i);
      await waitFrames(page, 8);
      // 等待 UI 遮罩 CSS 过渡动画（280ms）彻底淡出完毕，杜绝任何跨画面残影
      await page.waitForTimeout(360);

      const m = await page.evaluate(() => window.__DEBUG__.getMetrics());
      shotMetrics.push({
        slot: `stage4-${i}`,
        id: info?.id || `stage4-${i}`,
        name: info?.name || '',
        ...m,
      });

      const outPath = path.join(SCREENSHOTS_DIR, `stage4-${i}.png`);
      await page.screenshot({ path: outPath });
      savedScreenshots.push(path.relative(process.cwd(), outPath).replace(/\\/g, '/'));
    }

    // 8. 兼容校验：showTestBench() 与 getCameraPresets() 必须完好
    const testBenchOk = await page.evaluate(() => Boolean(window.__DEBUG__.showTestBench()));
    const presetCount = await page.evaluate(() => window.__DEBUG__.getCameraPresets().length);

    // 恢复开局简报状态
    await page.evaluate(() => {
      window.__DEBUG__.enterBriefing();
    });

    const allDc = [...shotMetrics.map((m) => m.drawCalls || 0), liveCombatMetrics.drawCalls || 0];
    const allTri = [...shotMetrics.map((m) => m.triangles || 0), liveCombatMetrics.triangles || 0];
    const maxDrawCalls = Math.max(...allDc);
    const maxTriangles = Math.max(...allTri);

    const report = {
      stage: 4,
      mode: 'OFFLINE_SINGLEFILE_FILE_URL',
      bundle: {
        path: DIST_HTML_PATH,
        sizeBytes,
        sizeKB,
        sizeMB,
      },
      offlineIsolation: {
        blockedExternalRequestCount: blockedExternalRequests.length,
        blockedExternalRequests,
      },
      viewport: VIEWPORT,
      webgl: webglInfo,
      testBenchOk,
      presetCount,
      audioTest,
      combatFps,
      liveCombatMetrics,
      maxDrawCalls,
      maxTriangles,
      errorCount: errors.length,
      errors,
      shotMetrics,
      screenshots: savedScreenshots,
    };

    console.log('\n========== NEON ECHO 阶段 4 单文件离线自动质检报告 ==========');
    console.log(JSON.stringify(report, null, 2));
    console.log('============================================================\n');

    const passed =
      errors.length === 0 &&
      blockedExternalRequests.length === 0 &&
      Boolean(audioTest?.ok) &&
      Boolean(testBenchOk) &&
      presetCount >= 5 &&
      combatFps >= 45 &&
      maxDrawCalls <= 150 &&
      savedScreenshots.length >= 5;

    if (!passed) {
      console.error(
        `[verify] 未达到阶段 4 验收底线: errors=${errors.length}, externalReqs=${blockedExternalRequests.length}, audioOk=${audioTest?.ok}, fps=${combatFps} (>=45), maxDrawCalls=${maxDrawCalls} (<=150)`
      );
      process.exitCode = 1;
    } else {
      console.log(
        `[verify] 阶段 4 离线单文件验收全项达标: ${sizeKB} KB (${sizeMB} MB) | 0 报错 | 0 外网请求 | Audio OK (${audioTest.soundCount} sounds) | ${combatFps} FPS | peak ${maxDrawCalls} Draw Calls (<=150) | ${savedScreenshots.length} 张截图`
      );
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

main()
  .then(() => {
    process.exit(process.exitCode || 0);
  })
  .catch((err) => {
    console.error('[verify] 运行异常:', err?.stack || err);
    process.exit(1);
  });
