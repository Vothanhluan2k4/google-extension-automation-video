import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { probeVideo } from '../../media/ffmpeg';
import { getProjectDirs } from '../../paths';
import {
  GenerationError,
  type GeneratorProvider,
  type ImageGenRequest,
  type VideoGenRequest,
} from '../provider.interface';
import { browserManager } from './browser-manager';
import { loadSelectors } from './selectors-store';

async function findFirstVisible(
  page: Page,
  selectors: string[],
  timeoutMs = 4000
): Promise<{ locator: Locator; selector: string } | null> {
  const perCandidate = Math.max(400, Math.floor(timeoutMs / Math.max(1, selectors.length)));
  for (const sel of selectors) {
    try {
      const loc = page.locator(sel).first();
      await loc.waitFor({ state: 'visible', timeout: perCandidate });
      return { locator: loc, selector: sel };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function findFirstAttached(
  page: Page,
  selectors: string[]
): Promise<Locator | null> {
  for (const sel of selectors) {
    try {
      const loc = page.locator(sel).first();
      const count = await loc.count();
      if (count > 0) return loc;
    } catch {
      // Ignore invalid selector
    }
  }
  return null;
}

async function fillPrompt(locator: Locator, text: string): Promise<void> {
  await locator.click({ force: true });
  const tagName = await locator.evaluate((el) => el.tagName.toLowerCase());
  if (tagName === 'textarea' || tagName === 'input') {
    await locator.fill('');
    await locator.fill(text);
  } else {
    await locator.press('Control+A').catch(() => {});
    await locator.press('Backspace').catch(() => {});
    await locator.type(text, { delay: 8 });
  }
}

async function captureMediaFromPage(
  page: Page,
  mediaSelectors: string[],
  downloadSelectors: string[],
  prevSources: Set<string>,
  outputPath: string,
  expectedKind: 'image' | 'video'
): Promise<boolean> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  // 1. Prefer official Download button if present
  const dlFound = await findFirstVisible(page, downloadSelectors, 3500);
  if (dlFound) {
    try {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 25_000 }),
        dlFound.locator.click(),
      ]);
      await download.saveAs(outputPath);
      if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        return true;
      }
    } catch {
      // Fall through to media element capture
    }
  }

  // 2. Fallback: fetch newest matching media src from browser context
  const candidateSrc = await page.evaluate(
    ({ selectors, prevList, kind }) => {
      const prev = new Set(prevList);
      const urls: string[] = [];
      for (const sel of selectors) {
        const els = document.querySelectorAll(sel);
        for (const el of Array.from(els)) {
          const tag = el.tagName.toLowerCase();
          if (kind === 'video' && tag !== 'video') continue;
          if (kind === 'image' && tag !== 'img') continue;
          const src =
            (el as HTMLImageElement | HTMLVideoElement).currentSrc ||
            el.getAttribute('src') ||
            '';
          if (src && !prev.has(src)) {
            urls.push(src);
          }
        }
      }
      return urls.length > 0 ? urls[urls.length - 1] : null;
    },
    {
      selectors: mediaSelectors,
      prevList: Array.from(prevSources),
      kind: expectedKind,
    }
  );

  if (!candidateSrc) return false;

  const base64Data = await page.evaluate(async (url) => {
    const res = await fetch(url);
    const blob = await res.blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const idx = result.indexOf(',');
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }, candidateSrc);

  fs.writeFileSync(outputPath, Buffer.from(base64Data, 'base64'));
  return fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
}

async function snapshotMediaSources(
  page: Page,
  mediaSelectors: string[]
): Promise<Set<string>> {
  const list = await page.evaluate((selectors) => {
    const out: string[] = [];
    for (const sel of selectors) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        const src =
          (el as HTMLImageElement | HTMLVideoElement).currentSrc ||
          el.getAttribute('src') ||
          '';
        if (src) out.push(src);
      }
    }
    return out;
  }, mediaSelectors);
  return new Set(list);
}

export class FlowWebProvider implements GeneratorProvider {
  readonly name = 'flow-web' as const;

  private async waitForGeneration(
    page: Page,
    projectId: string,
    prevSources: Set<string>,
    timeoutMs: number,
    expectedKind: 'image' | 'video',
    onLog: (level: 'info' | 'warn' | 'error' | 'success', msg: string) => void
  ): Promise<void> {
    const selectors = loadSelectors();
    const dirs = getProjectDirs(projectId);
    const deadline = Date.now() + timeoutMs;

    await page.waitForTimeout(2000);

    while (Date.now() < deadline) {
      await browserManager.checkAuthOrChallenge(page, dirs.logs);

      const errorFound = await findFirstVisible(page, selectors.errorToast, 500);
      if (errorFound) {
        const errText = (await errorFound.locator.innerText().catch(() => '')).trim();
        if (errText) {
          const shot = await browserManager.captureScreenshot(
            path.join(dirs.logs, `flow-error-${Date.now()}.png`)
          );
          throw new GenerationError(
            'PAUSE_FOR_USER',
            `Google Flow báo lỗi: "${errText}". Kiểm tra trên Chrome rồi bấm Resume hoặc chỉnh prompt.`,
            shot ?? undefined
          );
        }
      }

      const busy = await findFirstVisible(page, selectors.generatingIndicator, 500);
      const hasNewMedia = await page.evaluate(
        ({ mediaSels, prevList, kind }) => {
          const prev = new Set(prevList);
          for (const sel of mediaSels) {
            for (const el of Array.from(document.querySelectorAll(sel))) {
              const tag = el.tagName.toLowerCase();
              if (kind === 'video' && tag !== 'video') continue;
              if (kind === 'image' && tag !== 'img') continue;
              const src =
                (el as HTMLImageElement | HTMLVideoElement).currentSrc ||
                el.getAttribute('src') ||
                '';
              if (src && !prev.has(src)) return true;
            }
          }
          return false;
        },
        {
          mediaSels: selectors.latestResultMedia,
          prevList: Array.from(prevSources),
          kind: expectedKind,
        }
      );

      if (!busy && hasNewMedia) {
        onLog('info', 'Flow đã render xong kết quả mới.');
        return;
      }

      await page.waitForTimeout(2500);
    }

    const shot = await browserManager.captureScreenshot(
      path.join(dirs.logs, `timeout-${Date.now()}.png`)
    );
    throw new GenerationError(
      'PAUSE_FOR_USER',
      `Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s) khi đợi Flow tạo ${expectedKind === 'image' ? 'ảnh' : 'video'}. Hãy kiểm tra cửa sổ Chrome rồi bấm Resume.`,
      shot ?? undefined
    );
  }

  async generateImage(req: ImageGenRequest): Promise<{ filePath: string }> {
    const selectors = loadSelectors();
    const dirs = getProjectDirs(req.projectId);
    const page = await browserManager.ensureFlowPage();
    await browserManager.checkAuthOrChallenge(page, dirs.logs);

    req.onLog('info', '[Flow Web] Đang chuẩn bị giao diện tạo ảnh...');

    const imgTab = await findFirstVisible(page, selectors.imageModeTab, 2500);
    if (imgTab) {
      await imgTab.locator.click().catch(() => {});
      await page.waitForTimeout(500);
    }

    const ratioBtn = await findFirstVisible(page, selectors.aspectRatioButton, 1500);
    if (ratioBtn) {
      await ratioBtn.locator.click().catch(() => {});
      const ratioOpts =
        req.aspectRatio === '9:16'
          ? selectors.aspect9x16Option
          : selectors.aspect16x9Option;
      const opt = await findFirstVisible(page, ratioOpts, 1500);
      if (opt) await opt.locator.click().catch(() => {});
    }

    const validRefs = req.referenceImages.filter((p) => fs.existsSync(p));
    if (validRefs.length > 0) {
      const uploadInput = await findFirstAttached(page, selectors.fileUploadInput);
      if (uploadInput) {
        await uploadInput.setInputFiles(validRefs.slice(0, 3)).catch(() => {});
        await page.waitForTimeout(800);
      }
    }

    const promptBox = await findFirstVisible(page, selectors.promptTextarea, 5000);
    if (!promptBox) {
      const shot = await browserManager.captureScreenshot(
        path.join(dirs.logs, `missing-prompt-${Date.now()}.png`)
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Không tìm thấy ô nhập Prompt trên flow.google.com. Hãy mở Cài đặt → Quét DOM Flow để cập nhật selector hoặc mở sẵn Workspace tạo ảnh trên Chrome rồi bấm Resume.',
        shot ?? undefined
      );
    }

    await fillPrompt(promptBox.locator, req.prompt);
    const prevSources = await snapshotMediaSources(page, selectors.latestResultMedia);

    const genBtn = await findFirstVisible(page, selectors.generateButton, 4000);
    if (!genBtn) {
      const shot = await browserManager.captureScreenshot(
        path.join(dirs.logs, `missing-gen-btn-${Date.now()}.png`)
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Không tìm thấy nút Tạo (Generate) trên flow.google.com. Vui lòng kiểm tra selector trong Cài đặt.',
        shot ?? undefined
      );
    }

    await genBtn.locator.click();
    req.onLog('info', '[Flow Web] Đã gửi lệnh tạo ảnh, đang chờ Flow render...');

    await this.waitForGeneration(
      page,
      req.projectId,
      prevSources,
      req.timeoutMs,
      'image',
      req.onLog
    );

    const saved = await captureMediaFromPage(
      page,
      selectors.latestResultMedia,
      selectors.downloadButton,
      prevSources,
      req.outputPath,
      'image'
    );

    if (!saved) {
      const shot = await browserManager.captureScreenshot(
        path.join(dirs.logs, `image-download-fail-${Date.now()}.png`)
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Flow đã tạo xong nhưng tool không tải được file ảnh. Hãy kiểm tra selector downloadButton trong Cài đặt.',
        shot ?? undefined
      );
    }

    return { filePath: req.outputPath };
  }

  async generateVideo(req: VideoGenRequest): Promise<{ filePath: string }> {
    const selectors = loadSelectors();
    const dirs = getProjectDirs(req.projectId);
    const page = await browserManager.ensureFlowPage();
    await browserManager.checkAuthOrChallenge(page, dirs.logs);

    req.onLog('info', `[Flow Web] Đang chuẩn bị chế độ video (${req.mode})...`);

    const videoTab = await findFirstVisible(page, selectors.videoModeTab, 2500);
    if (videoTab) {
      await videoTab.locator.click().catch(() => {});
      await page.waitForTimeout(500);
    }

    if (
      req.mode === 'image_to_video' ||
      req.mode === 'chain_last_frame' ||
      req.mode === 'first_last_frame'
    ) {
      const framesTab = await findFirstVisible(page, selectors.framesToVideoTab, 2000);
      if (framesTab) {
        await framesTab.locator.click().catch(() => {});
        await page.waitForTimeout(500);
      }
    }

    const filesToUpload: string[] = [];
    if (req.startFramePath && fs.existsSync(req.startFramePath)) {
      filesToUpload.push(req.startFramePath);
    }
    if (
      req.mode === 'first_last_frame' &&
      req.endFramePath &&
      fs.existsSync(req.endFramePath)
    ) {
      filesToUpload.push(req.endFramePath);
    }

    if (filesToUpload.length > 0) {
      const uploadInput = await findFirstAttached(page, selectors.fileUploadInput);
      if (uploadInput) {
        await uploadInput.setInputFiles(filesToUpload).catch(() => {});
        await page.waitForTimeout(1000);
      } else {
        req.onLog(
          'warn',
          '[Flow Web] Không tìm thấy input upload ảnh frame, tiếp tục với prompt.'
        );
      }
    }

    const promptBox = await findFirstVisible(page, selectors.promptTextarea, 5000);
    if (!promptBox) {
      const shot = await browserManager.captureScreenshot(
        path.join(dirs.logs, `missing-video-prompt-${Date.now()}.png`)
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Không tìm thấy ô nhập Prompt video trên flow.google.com. Hãy Quét DOM Flow để cập nhật selector rồi bấm Resume.',
        shot ?? undefined
      );
    }

    await fillPrompt(promptBox.locator, req.prompt);
    const prevSources = await snapshotMediaSources(page, selectors.latestResultMedia);

    const genBtn = await findFirstVisible(page, selectors.generateButton, 4000);
    if (!genBtn) {
      const shot = await browserManager.captureScreenshot(
        path.join(dirs.logs, `missing-video-gen-${Date.now()}.png`)
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Không tìm thấy nút Tạo Video trên flow.google.com.',
        shot ?? undefined
      );
    }

    await genBtn.locator.click();
    req.onLog('info', '[Flow Web] Đã gửi lệnh tạo video, đang chờ Flow render (có thể mất 1-3 phút)...');

    await this.waitForGeneration(
      page,
      req.projectId,
      prevSources,
      req.timeoutMs,
      'video',
      req.onLog
    );

    const saved = await captureMediaFromPage(
      page,
      selectors.latestResultMedia,
      selectors.downloadButton,
      prevSources,
      req.outputPath,
      'video'
    );

    if (!saved) {
      const shot = await browserManager.captureScreenshot(
        path.join(dirs.logs, `video-download-fail-${Date.now()}.png`)
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Flow đã tạo xong video nhưng không tải được file MP4. Kiểm tra selector downloadButton trong Cài đặt.',
        shot ?? undefined
      );
    }

    await probeVideo(req.outputPath);
    return { filePath: req.outputPath };
  }
}
