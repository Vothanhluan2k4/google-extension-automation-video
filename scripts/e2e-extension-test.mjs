import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PROFILE_DIR = path.join(ROOT_DIR, '.tmp-test-profile');

function findChrome() {
  const pwCache = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwCache)) {
    const dirs = fs
      .readdirSync(pwCache)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const d of dirs) {
      const candidate = path.join(pwCache, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(
      process.env.LOCALAPPDATA || '',
      'Google',
      'Chrome',
      'Application',
      'chrome.exe'
    ),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chromium / Google Chrome executable not found');
}

async function main() {
  // Verify dist artifacts first
  for (const file of [
    'manifest.json',
    'sidepanel.html',
    'background.js',
    'content.js',
    'icons/icon16.png',
    'icons/icon48.png',
    'icons/icon128.png',
  ]) {
    assert.ok(fs.existsSync(path.join(DIST_DIR, file)), `Missing dist/${file}`);
  }

  const contentJs = fs.readFileSync(path.join(DIST_DIR, 'content.js'), 'utf8');
  assert.equal(
    /^\s*import\s+/m.test(contentJs),
    false,
    'dist/content.js must be self-contained IIFE without top-level ES imports'
  );
  console.log('1. Verified dist/ MV3 artifacts and IIFE content.js');

  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  const chromePath = findChrome();

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath: chromePath,
    headless: false,
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  let page = null;
  try {
    let sw = context.serviceWorkers()[0];
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    }
    const swUrl = sw.url();
    const match = swUrl.match(/^chrome-extension:\/\/([^/]+)\//);
    assert.ok(match, `Could not parse extension ID from ${swUrl}`);
    const extensionId = match[1];
    console.log('2. MV3 Service Worker loaded, extensionId =', extensionId);

    page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        console.log(`[sidepanel ${msg.type()}]`, msg.text());
      }
    });

    await page.goto(`chrome-extension://${extensionId}/sidepanel.html`, {
      waitUntil: 'domcontentloaded',
    });
    await page.setViewportSize({ width: 440, height: 860 });

    // Switch to Mock Simulator and enable burn subtitles
    await page.getByRole('button', { name: 'Mock Simulator' }).click();
    const subtitleCheckbox = page.locator('label:has-text("Ghép phụ đề") input[type="checkbox"]');
    if (!(await subtitleCheckbox.isChecked())) {
      await subtitleCheckbox.check();
    }

    // Import 3-scene JSON script
    const scriptInput = JSON.stringify([
      {
        title: 'Scene 1 - Sunrise',
        mode: 'image_to_video',
        transition: 'cut',
        durationSec: 8,
        imagePrompt: 'Futuristic skyline at sunrise',
        videoPrompt: 'Slow aerial push forward',
        narration: 'Cảnh 1: Bình minh trên thành phố.',
      },
      {
        title: 'Scene 2 - Chained Zoom',
        mode: 'chain_last_frame',
        transition: 'fade',
        durationSec: 8,
        imagePrompt: '',
        videoPrompt: 'Smoothly zoom onto rooftop character',
        narration: 'Cảnh 2: Nối liền khung hình cuối.',
      },
      {
        title: 'Scene 3 - Finale',
        mode: 'image_to_video',
        transition: 'dissolve',
        durationSec: 8,
        imagePrompt: 'High speed train crossing bridge',
        videoPrompt: 'Tracking shot beside train',
        narration: 'Cảnh 3: Kết thúc hành trình.',
      },
    ]);

    const scriptTextarea = page.locator('textarea[placeholder*="Dán kịch bản"]');
    await scriptTextarea.fill(scriptInput);
    await page.getByRole('button', { name: 'Chia thành các Scene' }).click();

    await page.waitForSelector('text=3 cảnh', { timeout: 10_000 });
    console.log('3. Imported 3 scenes in Side Panel UI');

    // Step 1: Generate batch images (Review Gate)
    await page.getByRole('button', { name: /1\. Tạo Ảnh/ }).click();
    await page.waitForSelector('text=Ảnh 3/3', { timeout: 25_000 });
    console.log('4. Batch images ready (Ảnh 3/3)');

    // Step 2: Generate batch videos (includes chain_last_frame extraction for Scene 2)
    await page.getByRole('button', { name: /2\. Tạo Video/ }).click();
    await page.waitForSelector('text=Video 3/3', { timeout: 45_000 });
    console.log('5. Batch videos + chain_last_frame ready (Video 3/3)');

    // Step 3: Assemble final video
    await page.getByRole('button', { name: /3\. Ghép Video/ }).click();
    await page.getByText('Video Hoàn Chỉnh', { exact: true }).waitFor({ state: 'visible', timeout: 45_000 });
    await page.getByRole('button', { name: /Tải về/ }).waitFor({ state: 'visible', timeout: 45_000 });
    const finalVideoEl = page.locator('video').first();
    await finalVideoEl.waitFor({ state: 'visible', timeout: 10_000 });

    const videoStats = await finalVideoEl.evaluate(async (vid) => {
      if (vid.readyState < 1) {
        await new Promise((r) => {
          vid.onloadedmetadata = r;
          setTimeout(r, 4000);
        });
      }
      if (!Number.isFinite(vid.duration)) {
        await new Promise((r) => {
          vid.ontimeupdate = () => {
            vid.ontimeupdate = null;
            vid.currentTime = 0;
            r();
          };
          vid.currentTime = 1e10;
          setTimeout(r, 2000);
        });
      }
      return {
        readyState: vid.readyState,
        duration: vid.duration,
        videoWidth: vid.videoWidth,
        videoHeight: vid.videoHeight,
      };
    });
    console.log('6. Final assembled video stats:', videoStats);
    assert.ok(videoStats.readyState >= 1, 'Final video did not load metadata');
    assert.ok(videoStats.videoWidth > 0, 'Final video width is 0');
    assert.ok(
      Number.isFinite(videoStats.duration) && videoStats.duration > 4,
      `Expected duration > 4s, got ${videoStats.duration}`
    );

    // Verify dist/content.js executes cleanly on a mock Flow DOM page
    const mockFlowPage = await context.newPage();
    mockFlowPage.on('pageerror', (err) => pageErrors.push(err.message));
    await mockFlowPage.setContent(`
      <html><body>
        <button role="tab">Image</button>
        <button role="tab">Video</button>
        <textarea placeholder="Describe your scene"></textarea>
        <button>Generate</button>
      </body></html>
    `);
    await mockFlowPage.addScriptTag({ path: path.join(DIST_DIR, 'content.js') });
    const loadedFlag = await mockFlowPage.evaluate(
      () => window.__FLOW_STUDIO_CONTENT_LOADED__ === true
    );
    assert.equal(loadedFlag, true, 'content.js did not set __FLOW_STUDIO_CONTENT_LOADED__');
    console.log('7. Verified dist/content.js executes with zero errors');

    assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join('; ')}`);
    console.log('CHROME EXTENSION E2E TEST PASSED!');
  } catch (err) {
    try {
      if (page) {
        const snapshot = await page.evaluate(() => document.body.innerText.slice(0, 1500));
        console.error('--- SidePanel UI Snapshot on failure ---\n' + snapshot);
      }
    } catch {
      // Ignore
    }
    throw err;
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('CHROME EXTENSION E2E TEST FAILED:', err);
  process.exit(1);
});
