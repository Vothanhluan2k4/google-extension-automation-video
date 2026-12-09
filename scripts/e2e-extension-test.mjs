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

  const manifest = JSON.parse(
    fs.readFileSync(path.join(DIST_DIR, 'manifest.json'), 'utf8')
  );
  assert.ok(
    manifest.host_permissions?.includes('https://generativelanguage.googleapis.com/*'),
    'dist/manifest.json must allow https://generativelanguage.googleapis.com/*'
  );

  const contentJs = fs.readFileSync(path.join(DIST_DIR, 'content.js'), 'utf8');
  assert.equal(
    /^\s*import\s+/m.test(contentJs),
    false,
    'dist/content.js must be self-contained IIFE without top-level ES imports'
  );
  console.log('1. Verified dist/ MV3 artifacts, Gemini host permission, and IIFE content.js');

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

    // Mock Gemini REST API endpoint on browser context and assert default model is gemini-3.5-flash-lite
    await context.route('https://generativelanguage.googleapis.com/**', async (route) => {
      assert.ok(
        route.request().url().includes('gemini-3.5-flash-lite'),
        `Expected Gemini request to use gemini-3.5-flash-lite, got ${route.request().url()}`
      );
      const payload = {
        projectTitle: 'Sài Gòn Tương Lai',
        stylePrompt: 'Cyberpunk cinematic 35mm neon rain',
        scenes: [
          {
            title: 'Cảnh 1: Toàn cảnh Sài Gòn đêm',
            imagePrompt: 'Futuristic Saigon skyline glowing with neon rain',
            videoPrompt: 'Slow aerial drone push through neon mist',
            narration: 'Đêm buông xuống trên thành phố ánh sáng.',
            transition: 'cut',
          },
          {
            title: 'Cảnh 2: Sân thượng ngắm phố',
            imagePrompt: 'Main character on rooftop overlooking neon city',
            videoPrompt: 'Camera orbits character looking at horizon',
            narration: 'Hành trình khám phá bắt đầu từ trên cao.',
            transition: 'fade',
          },
          {
            title: 'Cảnh 3: Tàu cao tốc xuyên đêm',
            imagePrompt: 'Bullet train speeding across glowing bridge',
            videoPrompt: 'Smooth tracking shot beside train',
            narration: 'Chuyến tàu đưa ta qua những chân trời mới.',
            transition: 'dissolve',
          },
        ],
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(payload) }],
              },
            },
          ],
        }),
      });
    });

    // Save Gemini API Key in Settings tab
    await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    const apiKeyInput = page.locator('input[placeholder*="Dán Gemini API Key"]');
    await apiKeyInput.fill('AIzaSyMockTestKey12345');
    await page.getByRole('button', { name: /Lưu cài đặt/ }).click();
    await page.waitForSelector('text=Đã lưu cài đặt', { timeout: 5_000 });
    console.log('3. Saved Gemini API key in Settings tab');

    // Switch back to Kịch bản, enable Mock Simulator + Subtitles, generate scenes with Gemini
    await page.getByRole('button', { name: 'Kịch bản' }).click();
    await page.getByRole('button', { name: 'Mock Simulator' }).click();
    const subtitleCheckbox = page.locator('label:has-text("Ghép phụ đề") input[type="checkbox"]');
    if (!(await subtitleCheckbox.isChecked())) {
      await subtitleCheckbox.check();
    }

    await page
      .locator('textarea[placeholder*="Nhập chủ đề"]')
      .fill('Khám phá Sài Gòn về đêm phong cách tương lai');
    await page
      .locator('select')
      .filter({ has: page.locator('option[value="chain_last_frame"]') })
      .first()
      .selectOption('chain_last_frame');
    await page.getByRole('button', { name: /Đề xuất cảnh bằng Gemini/ }).click();

    await page.waitForSelector('text=3 cảnh', { timeout: 10_000 });
    console.log('4. Generated 3 scenes via Gemini AI storyboard planner');

    // Run 1-click Full Auto pipeline: Images -> Chained Videos -> Final Video Assembly
    await page.getByRole('button', { name: /Tự Động Chạy Trọn Bộ/ }).click();
    await page
      .getByText('Video Hoàn Chỉnh', { exact: true })
      .waitFor({ state: 'visible', timeout: 60_000 });
    await page.getByRole('button', { name: /Tải về/ }).waitFor({ state: 'visible', timeout: 60_000 });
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
    console.log('5. 1-click Full Auto assembled video stats:', videoStats);
    assert.ok(videoStats.readyState >= 1, 'Final video did not load metadata');
    assert.ok(videoStats.videoWidth > 0, 'Final video width is 0');
    assert.ok(
      Number.isFinite(videoStats.duration) && videoStats.duration > 4,
      `Expected duration > 4s, got ${videoStats.duration}`
    );

    // Verify dist/content.js executes cleanly on a mock Vietnamese Flow project DOM
    const mockFlowPage = await context.newPage();
    mockFlowPage.on('pageerror', (err) => pageErrors.push(err.message));
    await mockFlowPage.setContent(`
      <html><body>
        <main>
          <div>Bắt đầu tạo hoặc thả nội dung nghe nhìn</div>
        </main>
        <div>
          <textarea placeholder="Bạn muốn tạo gì?"></textarea>
          <button type="button">+</button>
          <button type="button" aria-label="Gửi">→</button>
        </div>
      </body></html>
    `);
    await mockFlowPage.addScriptTag({ path: path.join(DIST_DIR, 'content.js') });
    const loadedFlag = await mockFlowPage.evaluate(
      () => window.__FLOW_STUDIO_CONTENT_LOADED__ === true
    );
    assert.equal(loadedFlag, true, 'content.js did not set __FLOW_STUDIO_CONTENT_LOADED__');
    console.log('6. Verified dist/content.js executes cleanly on mock Vietnamese Flow DOM');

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
