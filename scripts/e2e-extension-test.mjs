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
    manifest.permissions?.includes('debugger'),
    'dist/manifest.json must include debugger permission for trusted click/Enter fallback'
  );
  assert.ok(
    manifest.host_permissions?.includes('https://generativelanguage.googleapis.com/*'),
    'dist/manifest.json must allow https://generativelanguage.googleapis.com/*'
  );
  assert.ok(
    manifest.host_permissions?.includes('https://storage.googleapis.com/*'),
    'dist/manifest.json must allow https://storage.googleapis.com/*'
  );
  assert.ok(
    manifest.host_permissions?.includes('https://*.googlevideo.com/*'),
    'dist/manifest.json must allow https://*.googlevideo.com/*'
  );
  assert.ok(
    manifest.host_permissions?.includes('https://*.google.com/*'),
    'dist/manifest.json must allow https://*.google.com/*'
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

    // Mock Gemini REST API endpoint: fail 1st request with 503 high demand, succeed on automatic retry;
    // also inspect multimodal TikTok Ad requests (Character + Product + Reference Video).
    let geminiGenerateCalls = 0;
    let lastTikTokGeminiInspection = null;
    await context.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const reqUrl = route.request().url();
      if (!reqUrl.includes(':generateContent')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            models: [
              {
                name: 'models/gemini-3.5-flash-lite',
                displayName: 'Gemini 3.5 Flash-Lite',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-3.5-flash',
                displayName: 'Gemini 3.5 Flash',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
        });
        return;
      }

      geminiGenerateCalls++;
      if (geminiGenerateCalls === 1) {
        assert.ok(
          reqUrl.includes('gemini-3.5-flash-lite'),
          `Expected Gemini request to use gemini-3.5-flash-lite, got ${reqUrl}`
        );
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              message:
                'This model is currently experiencing high demand. Spikes in demand are usually temporary.',
            },
          }),
        });
        return;
      }

      const reqBody = route.request().postDataJSON();
      const parts = reqBody?.contents?.[0]?.parts ?? [];
      const inlineParts = parts.filter((p) => p?.inlineData);
      const joinedText = parts.map((p) => p?.text || '').join('\n');

      if (inlineParts.length > 0 && joinedText.includes('TikTok Product Ad')) {
        lastTikTokGeminiInspection = {
          imagePartsCount: inlineParts.filter((p) =>
            String(p.inlineData?.mimeType || '').startsWith('image/')
          ).length,
          videoPartsCount: inlineParts.filter((p) =>
            String(p.inlineData?.mimeType || '').startsWith('video/')
          ).length,
          hasCharacterLabel: joinedText.includes('CHARACTER / MODEL REFERENCE IMAGE'),
          hasProductLabel: joinedText.includes('PRODUCT / OBJECT REFERENCE IMAGE'),
          hasRefVideoLabel: joinedText.includes('REFERENCE TIKTOK VIDEO'),
        };

        const tiktokPayload = {
          projectTitle: 'TikTok Ads — Son Kem Lì Velvet',
          stylePrompt:
            'Authentic Vietnamese TikTok creator portrait @badhandle123, exact Velvet matte lipstick tube, crisp 9:16 vertical UGC lighting',
          scenes: [
            {
              title: 'Cảnh 1: Hook gây tò mò 3 giây đầu',
              adBeat: 'hook',
              subjectFocus: 'both',
              imagePrompt:
                'Young Vietnamese TikTok creator @testuser holding the exact Velvet lipstick tube near cheek, bright natural 9:16 vertical framing',
              videoPrompt:
                'Creator leans slightly toward camera holding lipstick with excited TikTok expression',
              narration: 'Tìm được thỏi son kem lì đánh cả ngày không trôi siêu mê luôn!',
              transition: 'cut',
            },
            {
              title: 'Cảnh 2: Cận cảnh chất son B-roll',
              adBeat: 'demo',
              subjectFocus: 'product',
              imagePrompt:
                'Macro commercial shot of the exact Velvet matte lipstick tube opened on clean vanity, crisp label visible',
              videoPrompt:
                'Smooth macro orbit highlighting velvety texture and packaging details',
              narration: 'Chất son mịn như nhung, lên màu chuẩn ngay lần quẹt đầu tiên.',
              transition: 'cut',
            },
            {
              title: 'Cảnh 3: Chốt đơn giỏ hàng TikTok',
              adBeat: 'cta',
              subjectFocus: 'both',
              imagePrompt:
                'Smiling Vietnamese creator showing the exact Velvet lipstick clearly toward lens in 9:16 safe zone',
              videoPrompt:
                'Creator gestures warmly presenting lipstick toward camera with confident smile',
              narration: 'Bấm ngay giỏ hàng góc trái đang giảm giá cực hời nha!',
              transition: 'cut',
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
                  parts: [{ text: JSON.stringify(tiktokPayload) }],
                },
              },
            ],
          }),
        });
        return;
      }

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
    const videoPromptValues = await page
      .locator('textarea')
      .evaluateAll((els) => els.map((e) => e.value));
    assert.ok(
      videoPromptValues.some(
        (v) =>
          v.includes('Vietnamese voiceover') &&
          v.includes('Đêm buông xuống trên thành phố ánh sáng.')
      ),
      'Expected Gemini storyboard scenes to embed Vietnamese voiceover audio cue in videoPrompt'
    );
    assert.ok(
      geminiGenerateCalls >= 2,
      `Expected automatic retry after 503, got ${geminiGenerateCalls} call(s)`
    );
    console.log(
      `4. Generated 3 scenes with Vietnamese voiceover cues (auto-recovered from 503 in ${geminiGenerateCalls} calls)`
    );

    // Run 1-click Full Auto pipeline: Images -> Chained Videos -> Final Video Assembly
    await page.getByRole('button', { name: /Tự Động Chạy Trọn Bộ/ }).click();
    await page
      .getByText('Video Hoàn Chỉnh', { exact: true })
      .waitFor({ state: 'visible', timeout: 60_000 });
    await page.getByRole('button', { name: /Tải về \(\.mp4\)/ }).waitFor({ state: 'visible', timeout: 60_000 });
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

    // Grab the real assembled video bytes to reuse as a genuine Reference TikTok Video sample (Option B)
    const sampleVideoBase64 = await finalVideoEl.evaluate(async (vid) => {
      const res = await fetch(vid.currentSrc || vid.src);
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const fr = new FileReader();
        fr.onloadend = () => resolve(String(fr.result || ''));
        fr.readAsDataURL(blob);
      });
    });
    const sampleVideoBuffer = Buffer.from(
      sampleVideoBase64.slice(sampleVideoBase64.indexOf(',') + 1),
      'base64'
    );

    // Verify TikTok Product Ad Mode (Option A: Character + Product + Option B: Reference TikTok Video -> 9:16 export)
    await page.getByRole('button', { name: 'Kịch bản' }).click();
    await page.getByRole('button', { name: 'Quảng cáo TikTok' }).click();
    const ratioSelectVal = await page
      .locator('select')
      .filter({ has: page.locator('option[value="9:16"]') })
      .first()
      .inputValue();
    assert.equal(ratioSelectVal, '9:16', 'TikTok Ad mode must auto-switch aspectRatio to 9:16');

    await page
      .locator('input[data-testid="character-upload-input"]')
      .setInputFiles(path.join(ROOT_DIR, 'public/icons/icon128.png'));
    await page
      .locator('input[data-testid="product-upload-input"]')
      .setInputFiles(path.join(ROOT_DIR, 'public/icons/icon48.png'));
    await page.locator('input[data-testid="ref-video-upload-input"]').setInputFiles({
      name: 'tiktok-sample.mp4',
      mimeType: 'video/mp4',
      buffer: sampleVideoBuffer,
    });
    await page.waitForSelector('text=Đã gắn Video mẫu TikTok', { timeout: 5_000 });

    await page
      .locator('input[placeholder*="Để trống AI tự đọc từ ảnh"]')
      .fill('Son kem lì Velvet');
    await page
      .locator('textarea[placeholder*="Giữ lạnh 12h"]')
      .fill('Bền màu 12h, tặng cọ, giảm 40%');
    await page.getByRole('button', { name: /Tạo kịch bản TikTok/ }).click();

    await page.waitForSelector('text=HOOK', { timeout: 10_000 });
    await page.waitForSelector('text=DEMO', { timeout: 10_000 });
    await page.waitForSelector('text=CTA', { timeout: 10_000 });
    assert.ok(lastTikTokGeminiInspection, 'Expected Gemini Vision multimodal request for TikTok Ad');
    assert.ok(
      lastTikTokGeminiInspection.imagePartsCount >= 2,
      `Expected >= 2 image inlineData parts (Character + Product), got ${lastTikTokGeminiInspection.imagePartsCount}`
    );
    assert.ok(
      lastTikTokGeminiInspection.videoPartsCount >= 1 ||
        lastTikTokGeminiInspection.imagePartsCount >= 5,
      `Expected reference video inlineData or extracted keyframes, got ${JSON.stringify(lastTikTokGeminiInspection)}`
    );
    assert.equal(lastTikTokGeminiInspection.hasCharacterLabel, true);
    assert.equal(lastTikTokGeminiInspection.hasProductLabel, true);
    assert.equal(lastTikTokGeminiInspection.hasRefVideoLabel, true);

    const focusSelectCount = await page.locator('select[aria-label="Đối tượng tham chiếu"]').count();
    assert.equal(focusSelectCount, 3, 'Expected per-scene subjectFocus selector on all 3 TikTok scenes');
    // Scene 2 has subjectFocus='product' -> useOriginalProductForBroll automatically sets keyframe IMAGE_READY (Ảnh 1/3)
    await page.waitForSelector('text=Ảnh 1/3', { timeout: 5_000 });
    const directProdBtnCount = await page.getByRole('button', { name: 'Dùng ảnh SP gốc' }).count();
    assert.equal(directProdBtnCount, 3, 'Expected "Dùng ảnh SP gốc" button on Storyboard scene cards');
    // Verify TikTok brand words and @handles were stripped from visual prompts to prevent fake TikTok ID watermarks
    const storyboardPrompts = await page
      .locator('textarea')
      .evaluateAll((els) => els.map((e) => e.value));
    assert.ok(
      storyboardPrompts.every((v) => !/\btiktok\b/i.test(v) && !/@[a-z0-9_.-]{2,}/i.test(v)),
      `Expected zero "TikTok" or "@username" watermark triggers in prompts, got: ${JSON.stringify(storyboardPrompts)}`
    );

    // Run 1-click Full Auto in 9:16 TikTok mode and verify vertical assembled output
    await page.getByRole('button', { name: /Tự Động Chạy Trọn Bộ/ }).click();
    await page
      .getByText('Video Hoàn Chỉnh', { exact: true })
      .waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForTimeout(400);
    const tiktokVideoStats = await page
      .locator('video')
      .first()
      .evaluate(async (vid) => {
        if (vid.readyState < 1) {
          await new Promise((r) => {
            vid.onloadedmetadata = r;
            setTimeout(r, 4000);
          });
        }
        return {
          videoWidth: vid.videoWidth,
          videoHeight: vid.videoHeight,
          duration: vid.duration,
        };
      });
    assert.ok(
      tiktokVideoStats.videoHeight > tiktokVideoStats.videoWidth,
      `Expected 9:16 vertical video (height > width), got ${JSON.stringify(tiktokVideoStats)}`
    );
    console.log(
      '5b. Verified TikTok Product Ad (Character + Product + Reference Video -> Gemini Vision -> 9:16 export):',
      tiktokVideoStats
    );

    // Verify dist/content.js executes cleanly on a mock Vietnamese Flow project DOM:
    // - Never clicks starter suggestion chips ("Tạo một vài phiên bản của một hình ảnh")
    // - Fills "Bạn muốn tạo gì?" and clicks icon-only "->" send button
    // - Ignores passive invisible reCAPTCHA badges while still flagging real visible CAPTCHA frames
    const mockFlowPage = await context.newPage();
    mockFlowPage.on('pageerror', (err) => pageErrors.push(err.message));
    await mockFlowPage.setContent(`
      <html><body>
        <main id="gallery">
          <div>Bắt đầu tạo hoặc thả nội dung nghe nhìn</div>
        </main>
        <div id="starter-chips">
          <button id="chip-variants" type="button">Tạo một vài phiên bản của một hình ảnh</button>
          <button id="chip-board" type="button">Tạo bản vẽ ý tưởng</button>
        </div>
        <div id="feedback-bar">
          <button id="btn-thumb-up" type="button" aria-label="Tốt">👍</button>
          <button id="btn-thumb-down" type="button" aria-label="Không tốt">👎</button>
        </div>
        <div id="composer" style="width:360px;height:480px;position:relative;display:flex;flex-direction:column;justify-content:space-between;">
          <div><div><div><div><div><div><div><div>
            <textarea id="flow-prompt" placeholder="Bạn muốn tạo gì?" style="width:100%;height:380px;"></textarea>
          </div></div></div></div></div></div></div></div>
          <button id="btn-clear" type="button" style="position:absolute;top:8px;right:8px;width:28px;height:28px;">×</button>
          <div id="composer-footer" style="display:flex;justify-content:space-between;align-items:center;">
            <button id="btn-attach" type="button" style="width:32px;height:32px;">+</button>
            <div id="btn-send" role="button" tabindex="0" style="width:36px;height:36px;display:flex;align-items:center;justify-content:center;">→</div>
          </div>
        </div>
        <div class="grecaptcha-badge">
          <iframe src="about:blank#recaptcha/enterprise/anchor?size=invisible" style="width:256px;height:60px;"></iframe>
        </div>
        <div style="visibility:hidden;opacity:0;position:absolute;top:-10000px;">
          <iframe src="about:blank#recaptcha/enterprise/bframe" style="width:400px;height:580px;"></iframe>
        </div>
      </body></html>
    `);
    await mockFlowPage.evaluate(() => {
      window.__chipClicks = 0;
      window.__clearClicks = 0;
      window.__feedbackClicks = 0;
      window.__sendClicks = 0;
      window.__trustedClicks = 0;
      window.__sentPrompt = '';
      document.getElementById('chip-variants').addEventListener('click', () => {
        window.__chipClicks++;
      });
      document.getElementById('chip-board').addEventListener('click', () => {
        window.__chipClicks++;
      });
      document.getElementById('btn-clear').addEventListener('click', () => {
        window.__clearClicks++;
      });
      document.getElementById('btn-thumb-up').addEventListener('click', () => {
        window.__feedbackClicks++;
      });
      document.getElementById('btn-thumb-down').addEventListener('click', () => {
        window.__feedbackClicks++;
      });
      // Simulate Google Flow ignoring untrusted DOM clicks
      document.getElementById('btn-send').addEventListener('click', (e) => {
        window.__sendClicks++;
        if (!e.isTrusted) return;
      });

      window.__portEvents = [];
      window.chrome = {
        runtime: {
          sendMessage(msg) {
            if (msg?.type === 'BG_TRUSTED_CLICK') {
              const sendRect = document.getElementById('btn-send').getBoundingClientRect();
              const hitBtn =
                msg.x >= sendRect.left &&
                msg.x <= sendRect.right &&
                msg.y >= sendRect.top &&
                msg.y <= sendRect.bottom;
              if (hitBtn) {
                window.__trustedClicks++;
                const promptEl = document.getElementById('flow-prompt');
                window.__sentPrompt = promptEl.value;
                promptEl.value = '';
                const canvas = document.createElement('canvas');
                canvas.width = 256;
                canvas.height = 256;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#4f46e5';
                ctx.fillRect(0, 0, 256, 256);
                const img = document.createElement('img');
                img.src = canvas.toDataURL('image/png');
                document.getElementById('gallery').appendChild(img);
              }
              return Promise.resolve({ ok: hitBtn });
            }
            return Promise.resolve({ ok: true });
          },
          onMessage: {
            addListener(fn) {
              window.__testOnMsg = fn;
            },
          },
          onConnect: {
            addListener(fn) {
              window.__testOnConnect = fn;
            },
          },
        },
      };
    });
    await mockFlowPage.addScriptTag({ path: path.join(DIST_DIR, 'content.js') });
    const loadedFlag = await mockFlowPage.evaluate(
      () => window.__FLOW_STUDIO_CONTENT_LOADED__ === true
    );
    assert.equal(loadedFlag, true, 'content.js did not set __FLOW_STUDIO_CONTENT_LOADED__');

    // Run RUN_IMAGE through the registered port handler on a deeply nested 480px composer with div[role="button"]
    const runImageRes = await mockFlowPage.evaluate(async () => {
      return await new Promise((resolve) => {
        const port = {
          name: 'flow-automation',
          onMessage: {
            addListener(cb) {
              port._onMessage = cb;
            },
          },
          postMessage(ev) {
            window.__portEvents.push(ev);
            if (ev.type === 'DONE' || ev.type === 'ERROR' || ev.type === 'PAUSE_FOR_USER') {
              resolve({
                finalEvent: ev,
                chipClicks: window.__chipClicks,
                clearClicks: window.__clearClicks,
                feedbackClicks: window.__feedbackClicks,
                sendClicks: window.__sendClicks,
                trustedClicks: window.__trustedClicks,
                promptValue: window.__sentPrompt,
              });
            }
          },
        };
        window.__testOnConnect(port);
        port._onMessage({
          type: 'RUN_IMAGE',
          requestId: 'test-img-1',
          prompt: 'Cinematic rainy Saigon street',
          aspectRatio: '16:9',
          referenceDataUrls: [],
          timeoutMs: 10000,
          selectors: {
            flowUrl: 'https://flow.google.com/?pli=1',
            newProjectButton: ['button:has-text("Dự án mới")'],
            imageModeTab: ['button[role="tab"]:has-text("Image")', '[role="tab"]:has-text("Hình ảnh")'],
            videoModeTab: ['button[role="tab"]:has-text("Video")'],
            framesToVideoTab: [],
            ingredientsTab: [],
            promptTextarea: ['textarea[placeholder*="Bạn muốn tạo gì" i]', 'textarea'],
            attachButton: ['button[aria-label*="Thêm" i]'],
            fileUploadInput: ['input[type="file"]'],
            aspectRatioButton: ['button[aria-label*="aspect" i]'],
            aspect16x9Option: ['[role="option"]:has-text("16:9")'],
            aspect9x16Option: ['[role="option"]:has-text("9:16")'],
            generateButton: ['button[aria-label*="Gửi" i]', 'button[type="submit"]'],
            generatingIndicator: ['[role="progressbar"]'],
            latestResultMedia: ['video[src]', 'main img'],
            downloadButton: [],
            errorToast: ['[role="alert"]'],
          },
        });
      });
    });
    assert.equal(runImageRes.finalEvent.type, 'DONE', `Expected DONE, got ${JSON.stringify(runImageRes.finalEvent)}`);
    assert.equal(runImageRes.chipClicks, 0, 'Starter suggestion chips must NEVER be clicked');
    assert.equal(runImageRes.clearClicks, 0, 'Top-right x clear button must NEVER be clicked');
    assert.equal(runImageRes.feedbackClicks, 0, 'Feedback buttons above composer must NEVER be clicked');
    assert.equal(runImageRes.sendClicks, 1, 'Composer -> role=button send must be targeted');
    assert.equal(runImageRes.trustedClicks, 1, 'Must fall back to BG_TRUSTED_CLICK with exact coordinates when DOM click is ignored');
    assert.ok(
      runImageRes.promptValue.includes('without asking follow-up questions'),
      'Expected direct zero-question prompt framing'
    );

    // Run RUN_VIDEO through the port handler and verify auto-approve + nested <video><source> + CORS-free mediaUrl
    await mockFlowPage.route('https://storage.googleapis.com/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'video/mp4',
        body: Buffer.from([0x00, 0x00, 0x00, 0x18]),
      });
    });

    const runVideoRes = await mockFlowPage.evaluate(async () => {
      window.__alwaysApproveClicks = 0;
      window.__approveClicks = 0;
      window.__rejectClicks = 0;
      window.__videoCardAutoClicks = 0;
      window.__videoSubmitCount = 0;

      const onVideoSend = (e) => {
        if (!e.isTrusted && !e.__fromMock) return;
        window.__videoSubmitCount++;
        const card = document.createElement('div');
        card.id = 'approval-card';
        card.innerHTML = `
          <div>Bạn có muốn tôi bắt đầu tạo 1 video này với chi phí là 24 tín dụng không?</div>
          <button id="btn-approve" type="button">✓ Phê duyệt</button>
          <button id="btn-always-approve" type="button">✓ Luôn phê duyệt trong dự án</button>
          <button id="btn-reject" type="button">× Từ chối</button>
        `;
        document.getElementById('gallery').appendChild(card);

        document.getElementById('btn-approve').addEventListener('click', () => {
          window.__approveClicks++;
        });
        document.getElementById('btn-reject').addEventListener('click', () => {
          window.__rejectClicks++;
        });
        document.getElementById('btn-always-approve').addEventListener('click', () => {
          window.__alwaysApproveClicks++;
          card.remove();
          // Simulate exact live Flow behavior: chat says generation started + renders clickable thumbnail card with play icon
          // and mounts <video> ONLY after that thumbnail card is clicked!
          const chatMsg = document.createElement('div');
          chatMsg.textContent =
            'Quá trình tạo video của bạn đã bắt đầu. Bạn có thể hỏi lại mình sau ít phút để kiểm tra tiến độ nhé.';
          const thumbCard = document.createElement('div');
          thumbCard.id = 'video-thumb-card';
          thumbCard.setAttribute('role', 'button');
          thumbCard.style.cssText = 'width:120px;height:180px;cursor:pointer;position:relative;';
          const playSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          playSvg.setAttribute('width', '20');
          playSvg.setAttribute('height', '20');
          const canvas = document.createElement('canvas');
          canvas.width = 180;
          canvas.height = 240;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#facc15';
          ctx.fillRect(0, 0, 180, 240);
          const thumbImg = document.createElement('img');
          thumbImg.src = canvas.toDataURL('image/png');
          thumbImg.style.cssText = 'width:120px;height:180px;';
          thumbCard.appendChild(playSvg);
          thumbCard.appendChild(thumbImg);
          thumbCard.addEventListener('click', () => {
            window.__videoCardAutoClicks++;
            if (!document.getElementById('video-preview-dialog')) {
              const dlg = document.createElement('div');
              dlg.id = 'video-preview-dialog';
              dlg.setAttribute('role', 'dialog');
              const vid = document.createElement('video');
              const source = document.createElement('source');
              source.src = 'https://storage.googleapis.com/flow-test/scene1.mp4';
              vid.appendChild(source);
              dlg.appendChild(vid);
              document.getElementById('gallery').appendChild(dlg);
            }
          });
          document.getElementById('gallery').appendChild(thumbCard);
          document.getElementById('gallery').appendChild(chatMsg);
        });
      };

      const prevSend = window.chrome.runtime.sendMessage;
      window.chrome.runtime.sendMessage = (msg) => {
        if (msg?.type === 'BG_TRUSTED_CLICK') {
          const card = document.getElementById('approval-card');
          const thumb = document.getElementById('video-thumb-card');
          if (!card && !thumb) {
            const promptEl = document.getElementById('flow-prompt');
            promptEl.value = '';
            onVideoSend({ isTrusted: true, __fromMock: true });
            return Promise.resolve({ ok: true });
          }
        }
        return prevSend(msg);
      };

      return await new Promise((resolve) => {
        const port = {
          name: 'flow-automation',
          onMessage: {
            addListener(cb) {
              port._onMessage = cb;
            },
          },
          postMessage(ev) {
            if (ev.type === 'DONE' || ev.type === 'ERROR' || ev.type === 'PAUSE_FOR_USER') {
              resolve({
                finalEvent: ev,
                alwaysApproveClicks: window.__alwaysApproveClicks,
                approveClicks: window.__approveClicks,
                rejectClicks: window.__rejectClicks,
                videoCardAutoClicks: window.__videoCardAutoClicks,
                videoSubmitCount: window.__videoSubmitCount,
              });
            }
          },
        };
        window.__testOnConnect(port);
        port._onMessage({
          type: 'RUN_VIDEO',
          requestId: 'test-vid-1',
          mode: 'image_to_video',
          prompt: 'Avo wakes up in cozy kitchen',
          aspectRatio: '9:16',
          startFrameDataUrl: null,
          endFrameDataUrl: null,
          referenceDataUrls: [],
          timeoutMs: 18000,
          selectors: {
            flowUrl: 'https://flow.google.com/?pli=1',
            newProjectButton: ['button:has-text("Dự án mới")'],
            imageModeTab: ['button[role="tab"]:has-text("Image")'],
            videoModeTab: ['button[role="tab"]:has-text("Video")'],
            framesToVideoTab: [],
            ingredientsTab: [],
            promptTextarea: ['textarea[placeholder*="Bạn muốn tạo gì" i]', 'textarea'],
            attachButton: ['button[aria-label*="Thêm" i]'],
            fileUploadInput: ['input[type="file"]'],
            aspectRatioButton: ['button[aria-label*="aspect" i]'],
            aspect16x9Option: ['[role="option"]:has-text("16:9")'],
            aspect9x16Option: ['[role="option"]:has-text("9:16")'],
            generateButton: ['button[aria-label*="Gửi" i]', 'button[type="submit"]'],
            generatingIndicator: ['[role="progressbar"]'],
            latestResultMedia: ['video[src]', 'main img'],
            downloadButton: [],
            errorToast: ['[role="alert"]'],
          },
        });
      });
    });
    assert.equal(runVideoRes.finalEvent.type, 'DONE', `Expected RUN_VIDEO DONE, got ${JSON.stringify(runVideoRes.finalEvent)}`);
    assert.equal(
      runVideoRes.finalEvent.mediaUrl,
      'https://storage.googleapis.com/flow-test/scene1.mp4',
      'Expected https:// video result to be returned via mediaUrl for CORS-free Side Panel fetch'
    );
    assert.equal(runVideoRes.alwaysApproveClicks, 1, 'Expected auto-approve to click "Luôn phê duyệt trong dự án"');
    assert.equal(runVideoRes.rejectClicks, 0, 'Reject button must NEVER be clicked');
    assert.ok(runVideoRes.videoCardAutoClicks >= 1, 'Expected content.js to auto-click the video thumbnail card');
    assert.equal(runVideoRes.videoSubmitCount, 1, 'Must NOT send duplicate clarification prompts while video is generating');

    const passiveResult = await mockFlowPage.evaluate(() => {
      let out = null;
      window.__testOnMsg({ type: 'INSPECT_DOM' }, {}, (res) => {
        out = res;
      });
      return out;
    });
    assert.equal(
      passiveResult?.needsLogin,
      false,
      'Passive invisible reCAPTCHA badge/hidden bframe must NOT trigger CAPTCHA pause'
    );

    const visibleChallengeResult = await mockFlowPage.evaluate(() => {
      const iframe = document.createElement('iframe');
      iframe.src = 'about:blank#recaptcha/enterprise/bframe';
      iframe.style.cssText =
        'position:fixed;top:100px;left:100px;width:400px;height:500px;visibility:visible;opacity:1;';
      document.body.appendChild(iframe);
      let out = null;
      window.__testOnMsg({ type: 'INSPECT_DOM' }, {}, (res) => {
        out = res;
      });
      return out;
    });
    assert.equal(
      visibleChallengeResult?.needsLogin,
      true,
      'Visible interactive CAPTCHA challenge frame MUST trigger CAPTCHA pause'
    );
    console.log('6. Verified dist/content.js composer targeting, zero chip clicks, and CAPTCHA checks');

    // 7. Verify dist/content.js multi-role (Character + Product) upload, stale attachment cleanup & ingredients_to_video
    const tiktokFlowPage = await context.newPage();
    tiktokFlowPage.on('pageerror', (err) => pageErrors.push(err.message));
    await tiktokFlowPage.setContent(`
      <html><body>
        <div id="tabs">
          <button id="tab-ingredients" type="button">Ingredients to Video</button>
        </div>
        <main id="gallery"></main>
        <div id="composer" style="width:360px;height:480px;position:relative;display:flex;flex-direction:column;justify-content:space-between;">
          <div id="attachments-row" style="display:flex;gap:8px;">
            <div id="stale-chip" style="position:relative;width:48px;height:48px;">
              <img id="stale-thumb" width="44" height="44" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" />
              <button id="btn-remove-stale" type="button" aria-label="Remove attachment" style="width:16px;height:16px;">×</button>
            </div>
          </div>
          <textarea id="flow-prompt" placeholder="Bạn muốn tạo gì?" style="width:100%;height:300px;"></textarea>
          <button id="btn-clear" type="button" style="position:absolute;top:8px;right:8px;width:28px;height:28px;">×</button>
          <input id="flow-file-input" type="file" multiple style="display:none;" />
          <div id="composer-footer" style="display:flex;justify-content:space-between;align-items:center;">
            <button id="btn-attach" type="button" style="width:32px;height:32px;">+</button>
            <div id="btn-send" role="button" tabindex="0" style="width:36px;height:36px;">→</div>
          </div>
        </div>
      </body></html>
    `);
    await tiktokFlowPage.evaluate(() => {
      window.__staleRemoved = 0;
      window.__clearClicks = 0;
      window.__ingredientsTabClicks = 0;
      window.__uploadedFilenames = [];
      window.__lastSentPrompt = '';

      document.getElementById('btn-remove-stale').addEventListener('click', () => {
        window.__staleRemoved++;
        document.getElementById('stale-chip')?.remove();
      });
      document.getElementById('btn-clear').addEventListener('click', () => {
        window.__clearClicks++;
      });
      document.getElementById('tab-ingredients').addEventListener('click', () => {
        window.__ingredientsTabClicks++;
      });
      document.getElementById('flow-file-input').addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        window.__uploadedFilenames.push(files.map((f) => f.name));
        const row = document.getElementById('attachments-row');
        for (const f of files) {
          const chip = document.createElement('div');
          chip.className = 'attached-chip';
          chip.style.cssText = 'position:relative;width:48px;height:48px;';
          const thumb = document.createElement('img');
          thumb.width = 44;
          thumb.height = 44;
          thumb.alt = f.name;
          thumb.src =
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.setAttribute('aria-label', 'Remove attachment');
          rm.textContent = '×';
          rm.style.cssText = 'width:16px;height:16px;';
          rm.addEventListener('click', () => chip.remove());
          chip.appendChild(thumb);
          chip.appendChild(rm);
          row.appendChild(chip);
        }
      });
      document.getElementById('btn-send').addEventListener('click', () => {
        const promptEl = document.getElementById('flow-prompt');
        window.__lastSentPrompt = promptEl.value;
        promptEl.value = '';
        if (window.__nextResultKind === 'video') {
          const vid = document.createElement('video');
          vid.src = 'https://storage.googleapis.com/flow-test/tiktok-ingredients.mp4';
          document.getElementById('gallery').appendChild(vid);
        } else {
          const canvas = document.createElement('canvas');
          canvas.width = 256;
          canvas.height = 440;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ec4899';
          ctx.fillRect(0, 0, 256, 440);
          const img = document.createElement('img');
          img.src = canvas.toDataURL('image/png');
          document.getElementById('gallery').appendChild(img);
        }
      });

      window.chrome = {
        runtime: {
          sendMessage: () => Promise.resolve({ ok: true }),
          onMessage: { addListener: () => {} },
          onConnect: {
            addListener(fn) {
              window.__testOnConnect = fn;
            },
          },
        },
      };
    });
    await tiktokFlowPage.addScriptTag({ path: path.join(DIST_DIR, 'content.js') });

    const multiRefRes = await tiktokFlowPage.evaluate(async () => {
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const baseSelectors = {
        flowUrl: 'https://flow.google.com/?pli=1',
        newProjectButton: [],
        imageModeTab: [],
        videoModeTab: [],
        framesToVideoTab: [],
        ingredientsTab: ['button:has-text("Ingredients to Video")'],
        promptTextarea: ['textarea[placeholder*="Bạn muốn tạo gì" i]'],
        attachButton: ['button:has-text("+")'],
        fileUploadInput: ['input[type="file"]'],
        aspectRatioButton: [],
        aspect16x9Option: [],
        aspect9x16Option: [],
        generateButton: ['#btn-send'],
        generatingIndicator: [],
        latestResultMedia: ['video[src]', 'main img'],
        downloadButton: [],
        errorToast: [],
      };

      const sendPortMsg = (msg) =>
        new Promise((resolve) => {
          const port = {
            name: 'flow-automation',
            onMessage: {
              addListener(cb) {
                port._onMessage = cb;
              },
            },
            postMessage(ev) {
              if (ev.type === 'DONE' || ev.type === 'ERROR' || ev.type === 'PAUSE_FOR_USER') {
                resolve(ev);
              }
            },
          };
          window.__testOnConnect(port);
          port._onMessage(msg);
        });

      window.__nextResultKind = 'image';
      const imgEv = await sendPortMsg({
        type: 'RUN_IMAGE',
        requestId: 'tiktok-img-1',
        prompt: 'Creator holding Velvet lipstick in 9:16',
        aspectRatio: '9:16',
        subjectFocus: 'both',
        referenceDataUrls: [
          { dataUrl: tinyPng, filename: 'character_1.png', role: 'character' },
          { dataUrl: tinyPng, filename: 'product_1.png', role: 'product' },
        ],
        timeoutMs: 10000,
        selectors: baseSelectors,
      });
      const imgPromptSent = window.__lastSentPrompt;

      window.__nextResultKind = 'video';
      const vidEv = await sendPortMsg({
        type: 'RUN_VIDEO',
        requestId: 'tiktok-ing-1',
        mode: 'ingredients_to_video',
        prompt: 'Creator smiles and presents Velvet lipstick',
        aspectRatio: '9:16',
        subjectFocus: 'both',
        referenceDataUrls: [
          { dataUrl: tinyPng, filename: 'character_1.png', role: 'character' },
          { dataUrl: tinyPng, filename: 'product_1.png', role: 'product' },
        ],
        timeoutMs: 10000,
        selectors: baseSelectors,
      });

      return {
        imgEv,
        vidEv,
        imgPromptSent,
        staleRemoved: window.__staleRemoved,
        clearClicks: window.__clearClicks,
        ingredientsTabClicks: window.__ingredientsTabClicks,
        uploadedFilenames: window.__uploadedFilenames,
      };
    });

    assert.equal(multiRefRes.imgEv.type, 'DONE');
    assert.equal(multiRefRes.vidEv.type, 'DONE');
    assert.equal(multiRefRes.staleRemoved, 1, 'Expected stale attachment chip to be cleared before upload');
    assert.equal(multiRefRes.clearClicks, 0, 'Prompt clear button must NEVER be clicked by attachment cleanup');
    assert.equal(multiRefRes.ingredientsTabClicks, 1, 'Expected ingredients_to_video to click Ingredients tab');
    assert.deepEqual(
      multiRefRes.uploadedFilenames[0],
      ['character_1.png', 'product_1.png'],
      'Expected both character and product reference files uploaded for RUN_IMAGE'
    );
    assert.deepEqual(
      multiRefRes.uploadedFilenames[1],
      ['character_1.png', 'product_1.png'],
      'Expected both character and product ingredient files uploaded for ingredients_to_video'
    );
    assert.ok(
      multiRefRes.imgPromptSent.includes('Image 1 shows the EXACT human character') &&
        multiRefRes.imgPromptSent.includes('Image 2 shows the EXACT product'),
      `Expected numbered Image 1 / Image 2 role preservation hint in RUN_IMAGE prompt, got: ${multiRefRes.imgPromptSent}`
    );
    console.log(
      '7. Verified dist/content.js stale attachment cleanup, verified DOM upload, numbered role prompt, and Ingredients to Video mode'
    );

    // 8. Verify 4-tier verified attachment strategies (Drag&Drop, Clipboard Paste, + Menu) + Strict Attachment Guard + Manual Resume reuse
    const attachLayersPage = await context.newPage();
    attachLayersPage.on('pageerror', (err) => pageErrors.push(err.message));
    await attachLayersPage.setContent(`
      <html><body>
        <main id="gallery"></main>
        <div id="composer" style="width:360px;height:420px;position:relative;display:flex;flex-direction:column;justify-content:space-between;">
          <div id="attachments-row" style="display:flex;gap:8px;min-height:48px;"></div>
          <textarea id="flow-prompt" placeholder="Bạn muốn tạo gì?" style="width:100%;height:260px;"></textarea>
          <div id="composer-footer" style="display:flex;justify-content:space-between;align-items:center;">
            <div id="btn-plus" role="button" tabindex="0" aria-label="Thêm ảnh" style="width:32px;height:32px;">+</div>
            <div id="btn-send" role="button" tabindex="0" style="width:36px;height:36px;">→</div>
          </div>
        </div>
        <div id="popup-menu" role="menu" style="display:none;position:fixed;bottom:80px;left:20px;">
          <button id="menu-upload" role="menuitem" type="button">Tải ảnh từ thiết bị</button>
        </div>
      </body></html>
    `);
    await attachLayersPage.evaluate(() => {
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      window.__mode = 'drop';
      window.__sendClicks = 0;

      const addThumbs = (files) => {
        const row = document.getElementById('attachments-row');
        for (const f of Array.from(files || [])) {
          const chip = document.createElement('div');
          chip.style.cssText = 'width:48px;height:48px;';
          const img = document.createElement('img');
          img.width = 44;
          img.height = 44;
          img.alt = f.name;
          img.src = tinyPng;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.setAttribute('aria-label', 'Remove attachment');
          rm.textContent = '×';
          rm.style.cssText = 'width:16px;height:16px;';
          rm.addEventListener('click', () => chip.remove());
          chip.appendChild(img);
          chip.appendChild(rm);
          row.appendChild(chip);
        }
      };

      document.getElementById('composer').addEventListener('drop', (e) => {
        if (window.__mode !== 'drop') return;
        e.preventDefault();
        addThumbs(e.dataTransfer?.files);
      });
      document.getElementById('flow-prompt').addEventListener('paste', (e) => {
        if (window.__mode !== 'paste') return;
        e.preventDefault();
        addThumbs(e.clipboardData?.files);
      });
      document.getElementById('btn-plus').addEventListener('click', () => {
        if (window.__mode !== 'menu') return;
        document.getElementById('popup-menu').style.display = 'block';
      });
      document.getElementById('menu-upload').addEventListener('click', () => {
        if (window.__mode !== 'menu') return;
        document.getElementById('popup-menu').style.display = 'none';
        let inp = document.getElementById('dynamic-file-input');
        if (!inp) {
          inp = document.createElement('input');
          inp.id = 'dynamic-file-input';
          inp.type = 'file';
          inp.multiple = true;
          inp.style.display = 'none';
          inp.addEventListener('change', (ev) => addThumbs(ev.target.files));
          document.getElementById('composer').appendChild(inp);
        }
      });
      document.getElementById('btn-send').addEventListener('click', () => {
        window.__sendClicks++;
        const promptEl = document.getElementById('flow-prompt');
        promptEl.value = '';
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 440;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#10b981';
        ctx.fillRect(0, 0, 256, 440);
        const img = document.createElement('img');
        img.src = canvas.toDataURL('image/png');
        document.getElementById('gallery').appendChild(img);
      });

      window.__addManualThumbs = () =>
        addThumbs([{ name: 'character_1.png' }, { name: 'product_1.png' }]);

      window.chrome = {
        runtime: {
          sendMessage: () => Promise.resolve({ ok: true }),
          onMessage: {
            addListener(fn) {
              window.__testOnMsg = fn;
            },
          },
          onConnect: {
            addListener(fn) {
              window.__testOnConnect = fn;
            },
          },
        },
      };
    });
    await attachLayersPage.addScriptTag({ path: path.join(DIST_DIR, 'content.js') });

    const layersRes = await attachLayersPage.evaluate(async () => {
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const files = [
        { dataUrl: tinyPng, filename: 'character_1.png', role: 'character' },
        { dataUrl: tinyPng, filename: 'product_1.png', role: 'product' },
      ];
      const selectors = {
        flowUrl: 'https://flow.google.com/?pli=1',
        newProjectButton: [],
        imageModeTab: [],
        videoModeTab: [],
        framesToVideoTab: [],
        ingredientsTab: [],
        promptTextarea: ['textarea[placeholder*="Bạn muốn tạo gì" i]'],
        attachButton: ['[role="button"][aria-label*="Thêm" i]'],
        fileUploadInput: ['input[type="file"]'],
        aspectRatioButton: [],
        aspect16x9Option: [],
        aspect9x16Option: [],
        generateButton: ['#btn-send'],
        generatingIndicator: [],
        latestResultMedia: ['video[src]', 'main img'],
        downloadButton: [],
        errorToast: [],
      };

      const callTestAttach = () =>
        new Promise((resolve) => {
          window.__testOnMsg({ type: 'TEST_ATTACH_FILES', files, selectors }, {}, resolve);
        });

      const sendImage = (requestId) =>
        new Promise((resolve) => {
          const port = {
            name: 'flow-automation',
            onMessage: {
              addListener(cb) {
                port._onMessage = cb;
              },
            },
            postMessage(ev) {
              if (ev.type === 'DONE' || ev.type === 'ERROR' || ev.type === 'PAUSE_FOR_USER') {
                resolve(ev);
              }
            },
          };
          window.__testOnConnect(port);
          port._onMessage({
            type: 'RUN_IMAGE',
            requestId,
            prompt: 'Strict guard test prompt for TikTok ad',
            aspectRatio: '9:16',
            subjectFocus: 'both',
            referenceDataUrls: files,
            timeoutMs: 10000,
            selectors,
          });
        });

      // 8a: Tier 1 Drag & Drop
      window.__mode = 'drop';
      const dropRes = await callTestAttach();

      // 8b: Tier 2 Clipboard Paste
      window.__mode = 'paste';
      const pasteRes = await callTestAttach();

      // 8c: Tier 4 '+' role=button -> Upload menu -> dynamic file input
      window.__mode = 'menu';
      const menuRes = await callTestAttach();

      // 8d: Strict Attachment Guard (page rejects all 4 strategies -> MUST PAUSE_FOR_USER & 0 sendClicks)
      document.getElementById('dynamic-file-input')?.remove();
      window.__mode = 'reject-all';
      window.__sendClicks = 0;
      const guardEv = await sendImage('strict-guard-1');
      const sendsAfterGuard = window.__sendClicks;

      // 8e: User manually attaches images on Flow then clicks Resume -> MUST preserve & succeed!
      window.__addManualThumbs();
      const resumeEv = await sendImage('strict-guard-2');

      return {
        dropRes,
        pasteRes,
        menuRes,
        guardEv,
        sendsAfterGuard,
        resumeEv,
        finalSends: window.__sendClicks,
      };
    });

    assert.equal(layersRes.dropRes.ok, true, `Expected Drag&Drop ok: ${JSON.stringify(layersRes.dropRes)}`);
    assert.equal(layersRes.dropRes.strategy, 'drag-and-drop');
    assert.equal(layersRes.dropRes.addedCount, 2);

    assert.equal(layersRes.pasteRes.ok, true, `Expected Clipboard Paste ok: ${JSON.stringify(layersRes.pasteRes)}`);
    assert.equal(layersRes.pasteRes.strategy, 'clipboard-paste');
    assert.equal(layersRes.pasteRes.addedCount, 2);

    assert.equal(layersRes.menuRes.ok, true, `Expected + Menu Upload ok: ${JSON.stringify(layersRes.menuRes)}`);
    assert.equal(layersRes.menuRes.strategy, 'attach-button-hook');
    assert.equal(layersRes.menuRes.addedCount, 2);

    assert.equal(
      layersRes.guardEv.type,
      'PAUSE_FOR_USER',
      `Strict Attachment Guard MUST pause instead of sending text-only prompt, got ${JSON.stringify(layersRes.guardEv)}`
    );
    assert.equal(
      layersRes.sendsAfterGuard,
      0,
      'Strict Attachment Guard MUST NEVER click Send when images failed to attach'
    );
    assert.equal(
      layersRes.resumeEv.type,
      'DONE',
      `Manual Resume reuse MUST keep user-attached images and succeed, got ${JSON.stringify(layersRes.resumeEv)}`
    );
    assert.equal(layersRes.finalSends, 1);
    console.log(
      '8. Verified 4-tier verified attachment engine (Drop, Paste, + Menu/Hook), Strict Attachment Guard (0 wasted sends), and Manual Resume reuse!'
    );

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
