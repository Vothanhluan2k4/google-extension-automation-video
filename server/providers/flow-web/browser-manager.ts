import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { getAppSettings } from '../../db';
import { eventHub } from '../../events';
import {
  CHROME_PROFILE_DIR,
  GLOBAL_LOGS_DIR,
  toLogUrl,
} from '../../paths';
import type { BrowserStatus } from '../../types';
import { GenerationError } from '../provider.interface';
import { loadSelectors } from './selectors-store';

export interface DomElementSnapshot {
  tag: string;
  role: string | null;
  ariaLabel: string | null;
  text: string;
  placeholder: string | null;
  type: string | null;
  dataTestId: string | null;
  suggestedSelector: string;
}

export interface InspectResult {
  status: BrowserStatus;
  screenshotUrl: string | null;
  elements: DomElementSnapshot[];
}

function detectChromeExecutable(): string | null {
  const settings = getAppSettings();
  if (
    settings.chromeExecutablePath &&
    fs.existsSync(settings.chromeExecutablePath)
  ) {
    return settings.chromeExecutablePath;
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
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function isAuthUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('accounts.google.com') ||
    lower.includes('/signin') ||
    lower.includes('/challenge') ||
    lower.includes('servicelogin')
  );
}

class BrowserManager {
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  async getStatus(): Promise<BrowserStatus> {
    const chromePath = detectChromeExecutable();
    if (!this.context || !this.page || this.page.isClosed()) {
      return {
        isOpen: false,
        currentUrl: null,
        needsLogin: false,
        pageTitle: null,
        chromePath,
      };
    }

    try {
      const currentUrl = this.page.url();
      const pageTitle = await this.page.title().catch(() => null);
      return {
        isOpen: true,
        currentUrl,
        needsLogin: isAuthUrl(currentUrl),
        pageTitle,
        chromePath,
      };
    } catch {
      return {
        isOpen: false,
        currentUrl: null,
        needsLogin: false,
        pageTitle: null,
        chromePath,
      };
    }
  }

  async openBrowser(navigateToFlow = true): Promise<BrowserStatus> {
    if (this.context && this.page && !this.page.isClosed()) {
      if (navigateToFlow) {
        const selectors = loadSelectors();
        const url = this.page.url();
        if (!url.includes('flow.google.com') && !isAuthUrl(url)) {
          await this.page.goto(selectors.flowUrl, {
            waitUntil: 'domcontentloaded',
          });
        }
      }
      await this.page.bringToFront().catch(() => {});
      const status = await this.getStatus();
      eventHub.emitBrowserStatus(status);
      return status;
    }

    const chromePath = detectChromeExecutable();
    if (!chromePath) {
      throw new Error(
        'Không tìm thấy Google Chrome trên máy. Vui lòng nhập đường dẫn chrome.exe trong phần Cài đặt.'
      );
    }

    fs.mkdirSync(CHROME_PROFILE_DIR, { recursive: true });
    const downloadsDir = path.join(CHROME_PROFILE_DIR, '_downloads');
    fs.mkdirSync(downloadsDir, { recursive: true });

    try {
      this.context = await chromium.launchPersistentContext(CHROME_PROFILE_DIR, {
        executablePath: chromePath,
        headless: false,
        viewport: { width: 1440, height: 900 },
        acceptDownloads: true,
        downloadsPath: downloadsDir,
        args: ['--disable-blink-features=AutomationControlled'],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('lock') || msg.toLowerCase().includes('in use')) {
        throw new Error(
          'Profile Chrome đang bị khóa bởi một cửa sổ khác. Hãy đóng cửa sổ Chrome đang dùng profile này rồi thử lại.'
        );
      }
      throw err;
    }

    this.context.on('close', async () => {
      this.context = null;
      this.page = null;
      const st = await this.getStatus();
      eventHub.emitBrowserStatus(st);
    });

    const pages = this.context.pages();
    this.page = pages.length > 0 ? pages[0] : await this.context.newPage();

    if (navigateToFlow) {
      const selectors = loadSelectors();
      await this.page.goto(selectors.flowUrl, {
        waitUntil: 'domcontentloaded',
      });
    }

    const status = await this.getStatus();
    eventHub.emitBrowserStatus(status);
    eventHub.emitLog('info', `Đã mở Chrome profile (${status.currentUrl ?? 'ready'})`);
    return status;
  }

  async ensureFlowPage(): Promise<Page> {
    if (!this.context || !this.page || this.page.isClosed()) {
      await this.openBrowser(true);
    }
    const page = this.page!;
    const currentUrl = page.url();
    if (!currentUrl.includes('flow.google.com') && !isAuthUrl(currentUrl)) {
      const selectors = loadSelectors();
      await page.goto(selectors.flowUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
    }
    await this.checkAuthOrChallenge(page);
    return page;
  }

  async closeBrowser(): Promise<BrowserStatus> {
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
      this.page = null;
    }
    const status = await this.getStatus();
    eventHub.emitBrowserStatus(status);
    return status;
  }

  async captureScreenshot(outPath?: string): Promise<string | null> {
    if (!this.page || this.page.isClosed()) return null;
    const target =
      outPath ?? path.join(GLOBAL_LOGS_DIR, `flow-screen-${Date.now()}.png`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await this.page.screenshot({ path: target, fullPage: false }).catch(() => {});
    return fs.existsSync(target) ? target : null;
  }

  async checkAuthOrChallenge(page: Page, logDir?: string): Promise<void> {
    const url = page.url();
    if (isAuthUrl(url)) {
      const shot = await this.captureScreenshot(
        logDir ? path.join(logDir, `auth-${Date.now()}.png`) : undefined
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Tài khoản Google chưa đăng nhập hoặc phiên đăng nhập đã hết hạn. Vui lòng đăng nhập trực tiếp trên cửa sổ Chrome đang mở rồi bấm "Tiếp tục (Resume)".',
        shot ?? undefined
      );
    }

    const hasChallenge = await page
      .evaluate(() => {
        const bodyText = (document.body?.innerText || '').toLowerCase();
        const challengePhrases = [
          'verify you are human',
          'i am not a robot',
          'tôi không phải người máy',
          'xác minh bạn là con người',
          'unusual traffic',
        ];
        if (challengePhrases.some((p) => bodyText.includes(p))) return true;
        const captchaIframe = document.querySelector(
          'iframe[src*="recaptcha"], iframe[src*="turnstile"], iframe[src*="hcaptcha"]'
        );
        return Boolean(captchaIframe);
      })
      .catch(() => false);

    if (hasChallenge) {
      const shot = await this.captureScreenshot(
        logDir ? path.join(logDir, `challenge-${Date.now()}.png`) : undefined
      );
      throw new GenerationError(
        'PAUSE_FOR_USER',
        'Trang web yêu cầu xác minh người dùng (CAPTCHA / bảo mật). Vui lòng thao tác trực tiếp trên Chrome rồi bấm "Tiếp tục (Resume)".',
        shot ?? undefined
      );
    }
  }

  async inspectDom(): Promise<InspectResult> {
    if (!this.page || this.page.isClosed()) {
      await this.openBrowser(true);
    }
    const page = this.page!;
    const shotPath = await this.captureScreenshot(
      path.join(GLOBAL_LOGS_DIR, 'inspect-latest.png')
    );

    const elements = await page.evaluate(() => {
      const items: DomElementSnapshot[] = [];
      const nodes = document.querySelectorAll(
        'button, a, textarea, input, [role="button"], [role="tab"], [role="textbox"], [contenteditable="true"]'
      );

      for (const el of Array.from(nodes)) {
        const htmlEl = el as HTMLElement;
        const rect = htmlEl.getBoundingClientRect();
        const isFile =
          el.tagName.toLowerCase() === 'input' &&
          (el as HTMLInputElement).type === 'file';
        if (!isFile && (rect.width === 0 || rect.height === 0)) continue;

        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role');
        const ariaLabel = el.getAttribute('aria-label');
        const placeholder = el.getAttribute('placeholder');
        const type = el.getAttribute('type');
        const dataTestId = el.getAttribute('data-testid');
        const rawText = (htmlEl.innerText || el.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);

        let suggestedSelector = tag;
        if (dataTestId) {
          suggestedSelector = `[data-testid="${dataTestId}"]`;
        } else if (ariaLabel) {
          suggestedSelector = `${tag}[aria-label="${ariaLabel.replace(/"/g, '\\"')}"]`;
        } else if (placeholder) {
          suggestedSelector = `${tag}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`;
        } else if (isFile) {
          suggestedSelector = 'input[type="file"]';
        } else if (rawText) {
          suggestedSelector = `${tag}:has-text("${rawText.slice(0, 32).replace(/"/g, '\\"')}")`;
        }

        items.push({
          tag,
          role,
          ariaLabel,
          text: rawText,
          placeholder,
          type,
          dataTestId,
          suggestedSelector,
        });

        if (items.length >= 80) break;
      }
      return items;
    });

    const status = await this.getStatus();
    return {
      status,
      screenshotUrl: toLogUrl(shotPath),
      elements,
    };
  }
}

export const browserManager = new BrowserManager();
