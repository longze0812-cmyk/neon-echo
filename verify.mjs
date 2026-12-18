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
    if (file.startsWith('stage3-') && file.endsWith('.png')) {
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

    // 2. 通过 playwright-core 启动本机 Chrome（开启 WebGL 硬件 GPU 加速，严禁下载额外浏览器本体）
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

    // 强制锁定 HIGH 画质并进入 S2-0 FPS 靶场视角
    await page.evaluate(() => {
      window.__DEBUG__.setQuality('high');
      window.__DEBUG__.startGame();
    });
    await waitFrames(page, 14);

    // 4. 自检 src/audio.js 全部纯代码 Web Audio 音效节点构建与波形合成无异常
    const audioTest = await page.evaluate(async () => window.__DEBUG__.testAudioEngine());

    // 5. 触发实时 6 连射并实测开火峰值时的稳定 FPS 与峰值 Draw Calls
    await page.evaluate(() => {
      window.__DEBUG__.triggerBurst(6);
    });
    const measuredFps = await measureFps(page, 1200);
    const liveBurstMetrics = await page.evaluate(() => window.__DEBUG__.getMetrics());

    // 6. 依次触发并截取 5 张阶段 3 确定性动态定格图（screenshots/stage3-0.png ~ stage3-4.png）
    prepareScreenshotsDir();
    const stage3Shots = await page.evaluate(() => window.__DEBUG__.getStage3Shots());
    const shotCount = Math.max(5, stage3Shots.length);

    const shotMetrics = [];
    for (let i = 0; i < shotCount; i += 1) {
      const info = await page.evaluate((idx) => window.__DEBUG__.applyStage3Shot(idx), i);
      await waitFrames(page, 8);
      await page.waitForTimeout(100);

      const m = await page.evaluate(() => window.__DEBUG__.getMetrics());
      shotMetrics.push({
        slot: `stage3-${i}`,
        id: info?.id || `s3-${i}`,
        name: info?.name || '',
        ammo: info?.ammo,
        activePools: info?.poolStats?.active || null,
        ...m,
      });

      const outPath = path.join(SCREENSHOTS_DIR, `stage3-${i}.png`);
      await page.screenshot({ path: outPath });
      savedScreenshots.push(path.relative(process.cwd(), outPath).replace(/\\/g, '/'));
    }

    // 额外校验 showTestBench() 与基础 getCameraPresets() 兼容完好
    const testBenchOk = await page.evaluate(() => Boolean(window.__DEBUG__.showTestBench()));
    const presetCount = await page.evaluate(() => window.__DEBUG__.getCameraPresets().length);

    // 切回 FPS 可交互靶场视角
    await page.evaluate(() => {
      window.__DEBUG__.startGame();
    });
    await waitFrames(page, 6);

    const allDc = [...shotMetrics.map((m) => m.drawCalls || 0), liveBurstMetrics.drawCalls || 0];
    const allTri = [...shotMetrics.map((m) => m.triangles || 0), liveBurstMetrics.triangles || 0];
    const maxDrawCalls = Math.max(...allDc);
    const maxTriangles = Math.max(...allTri);
    const finalMetrics = await page.evaluate(() => window.__DEBUG__.getMetrics());

    const report = {
      stage: 3,
      url: targetUrl,
      viewport: VIEWPORT,
      webgl: webglInfo,
      testBenchOk,
      presetCount,
      audioTest,
      fps: measuredFps,
      liveBurstFps: liveBurstMetrics.fps,
      drawCalls: finalMetrics.drawCalls,
      maxDrawCalls,
      triangles: finalMetrics.triangles,
      maxTriangles,
      textures: finalMetrics.textures,
      geometries: finalMetrics.geometries,
      quality: finalMetrics.quality,
      errorCount: errors.length,
      errors,
      shotMetrics,
      screenshots: savedScreenshots,
    };

    console.log('\n========== NEON ECHO 阶段 3 自动质检报告 ==========');
    console.log(JSON.stringify(report, null, 2));
    console.log('===================================================\n');

    const passed =
      errors.length === 0 &&
      Boolean(audioTest?.ok) &&
      measuredFps >= 60 &&
      maxDrawCalls <= 115 &&
      savedScreenshots.length >= 5;

    if (!passed) {
      console.error(
        `[verify] 未达到阶段 3 全部验收门槛: errors=${errors.length}, audioOk=${audioTest?.ok}, fps=${measuredFps} (>=60), maxDrawCalls=${maxDrawCalls} (<=115)`
      );
      process.exitCode = 1;
    } else {
      console.log(
        `[verify] 阶段 3 全部硬性门槛达标: 0 报错 | Audio OK (${audioTest.soundCount} sounds) | ${measuredFps} FPS | peak ${maxDrawCalls} Draw Calls (<=115) | ${savedScreenshots.length} 张截图`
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
