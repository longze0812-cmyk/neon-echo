import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const SCREENSHOTS_DIR = path.resolve('screenshots');
const VIEWPORT = { width: 1280, height: 720 };

const WEBGL_ARGS = [
  '--use-gl=angle',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--enable-unsafe-swiftshader',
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

async function measureFps(page, durationMs = 1200) {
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
    if (file.startsWith('stage2-') && file.endsWith('.png')) {
      fs.unlinkSync(path.join(SCREENSHOTS_DIR, file));
    }
  }
}

async function main() {
  let viteServer = null;
  let browser = null;
  const errors = [];
  const savedScreenshots = [];

  try {
    // 1. 直接通过 Vite Node API 启动开发服务（端口 0 自动分配，避免子进程挂起）
    viteServer = await createServer({
      root: process.cwd(),
      logLevel: 'error',
      server: {
        host: '127.0.0.1',
        port: 0,
        strictPort: false,
      },
    });
    await viteServer.listen();

    const address = viteServer.httpServer?.address();
    const port = typeof address === 'object' && address ? address.port : 5173;
    const targetUrl = `http://127.0.0.1:${port}/`;
    console.log(`[verify] Vite 内部服务已启动: ${targetUrl}`);

    // 2. 通过 playwright-core 启动本机 Chrome（开启 WebGL 硬件 GPU 加速，不下载浏览器本体）
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: WEBGL_ARGS,
    });

    const context = await browser.newContext({ viewport: VIEWPORT });
    const page = await context.newPage();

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

    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    // 3. 等待异步 GPU PBR 贴图烘焙完毕并完成首帧预热
    await page.waitForFunction(() => Boolean(window.__DEBUG__), { timeout: 10000 });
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

    // 强制锁定 HIGH 画质并调用 startGame() 等待帧率与着色器稳定
    await page.evaluate(() => {
      window.__DEBUG__.setQuality('high');
      window.__DEBUG__.startGame();
    });
    await waitFrames(page, 14);

    const measuredFps = await measureFps(page, 1200);

    // 4. 依次遍历 5 个阶段 2 英雄资产验收机位（s2-0 ~ s2-4），截图保存至 screenshots/stage2-0.png ~ stage2-4.png
    prepareScreenshotsDir();
    const presets = await page.evaluate(() => window.__DEBUG__.getCameraPresets());
    const stage2Presets = presets.filter((p) => p.stage === 2 || String(p.id || '').startsWith('s2-'));
    const targetPresets = stage2Presets.length >= 5 ? stage2Presets.slice(0, 5) : presets.slice(-5);

    const presetMetrics = [];
    for (let i = 0; i < targetPresets.length; i += 1) {
      const p = targetPresets[i];
      await page.evaluate((idx) => {
        window.__DEBUG__.applyCameraPreset(idx);
      }, p.index);
      await waitFrames(page, 10);
      await page.waitForTimeout(140);

      const m = await page.evaluate(() => window.__DEBUG__.getMetrics());
      presetMetrics.push({ slot: `stage2-${i}`, presetIndex: p.index, id: p.id, name: p.name, ...m });

      const outPath = path.join(SCREENSHOTS_DIR, `stage2-${i}.png`);
      await page.screenshot({ path: outPath });
      savedScreenshots.push(path.relative(process.cwd(), outPath).replace(/\\/g, '/'));
    }

    // 额外校验 showTestBench() 接口可用
    const testBenchOk = await page.evaluate(() => Boolean(window.__DEBUG__.showTestBench()));

    // 切回 S2-0 并汇总最大 Draw Calls 与代表性渲染指标
    await page.evaluate((idx) => {
      window.__DEBUG__.applyCameraPreset(idx);
    }, targetPresets[0].index);
    await waitFrames(page, 6);

    const maxDrawCalls = Math.max(...presetMetrics.map((m) => m.drawCalls || 0));
    const maxTriangles = Math.max(...presetMetrics.map((m) => m.triangles || 0));
    const finalMetrics = await page.evaluate(() => window.__DEBUG__.getMetrics());
    const report = {
      stage: 2,
      url: targetUrl,
      viewport: VIEWPORT,
      webgl: webglInfo,
      testBenchOk,
      fps: measuredFps,
      debugFps: finalMetrics.fps,
      drawCalls: finalMetrics.drawCalls,
      maxDrawCalls,
      triangles: finalMetrics.triangles,
      maxTriangles,
      textures: finalMetrics.textures,
      geometries: finalMetrics.geometries,
      quality: finalMetrics.quality,
      errorCount: errors.length,
      errors,
      presetMetrics,
      screenshots: savedScreenshots,
    };

    console.log('\n========== NEON ECHO 自动质检报告 ==========');
    console.log(JSON.stringify(report, null, 2));
    console.log('============================================\n');

    const passed =
      errors.length === 0 &&
      measuredFps >= 45 &&
      maxDrawCalls <= 150 &&
      savedScreenshots.length >= 5;

    if (!passed) {
      console.error(
        `[verify] 未达到全部验收门槛: errors=${errors.length}, fps=${measuredFps} (>=45), maxDrawCalls=${maxDrawCalls} (<=150)`
      );
      process.exitCode = 1;
    } else {
      console.log(
        `[verify] 全部硬性门槛达标: 0 报错 | ${measuredFps} FPS | max ${maxDrawCalls} Draw Calls | ${savedScreenshots.length} 张截图`
      );
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (viteServer) {
      await viteServer.close().catch(() => {});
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
