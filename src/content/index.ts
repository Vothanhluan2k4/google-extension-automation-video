import type {
  DomElementSnapshot,
  InspectDomResponse,
  PortEvent,
  PortImageRequest,
  PortRequest,
  PortVideoRequest,
  SelectorConfig,
} from '../shared/types';

declare global {
  interface Window {
    __FLOW_STUDIO_CONTENT_LOADED__?: boolean;
  }
}

if (!window.__FLOW_STUDIO_CONTENT_LOADED__) {
  window.__FLOW_STUDIO_CONTENT_LOADED__ = true;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  function isElementVisible(el: Element): boolean {
    const htmlEl = el as HTMLElement;
    const style = window.getComputedStyle(htmlEl);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = htmlEl.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function querySelectorWithHasText(selector: string): Element[] {
    const hasTextMatch = selector.match(/^(.*):has-text\((["'])(.*?)\2\)(.*)$/i);
    if (!hasTextMatch) {
      try {
        return Array.from(document.querySelectorAll(selector));
      } catch {
        return [];
      }
    }

    const prefix = hasTextMatch[1].trim() || '*';
    const needle = hasTextMatch[3].toLowerCase();
    const suffix = hasTextMatch[4].trim();
    const base = `${prefix}${suffix}` || '*';

    let candidates: Element[] = [];
    try {
      candidates = Array.from(document.querySelectorAll(base));
    } catch {
      return [];
    }

    return candidates.filter((el) => {
      const text = ((el as HTMLElement).innerText || el.textContent || '').toLowerCase();
      return text.includes(needle);
    });
  }

  async function findFirstVisible(
    selectors: string[],
    timeoutMs = 3500
  ): Promise<HTMLElement | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const sel of selectors) {
        const matches = querySelectorWithHasText(sel);
        const visible = matches.find((el) => isElementVisible(el));
        if (visible) return visible as HTMLElement;
      }
      await sleep(250);
    }
    return null;
  }

  function findFirstAttached(selectors: string[]): HTMLElement | null {
    for (const sel of selectors) {
      const matches = querySelectorWithHasText(sel);
      if (matches.length > 0) return matches[0] as HTMLElement;
    }
    return null;
  }

  function checkAuthOrChallenge(): string | null {
    const url = location.href.toLowerCase();
    if (
      url.includes('accounts.google.com') ||
      url.includes('/signin') ||
      url.includes('/challenge') ||
      url.includes('servicelogin')
    ) {
      return 'Tab hiện tại đang ở trang đăng nhập Google. Hãy đăng nhập xong trên Flow rồi bấm Tiếp tục (Resume).';
    }

    const bodyText = (document.body?.innerText || '').toLowerCase();
    const phrases = [
      'verify you are human',
      'i am not a robot',
      'tôi không phải người máy',
      'xác minh bạn là con người',
      'unusual traffic',
    ];
    if (phrases.some((p) => bodyText.includes(p))) {
      return 'Trang web yêu cầu xác minh bảo mật (CAPTCHA). Vui lòng xác nhận trực tiếp trên trang rồi bấm Tiếp tục (Resume).';
    }

    const captchaFrame = document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="turnstile"], iframe[src*="hcaptcha"]'
    );
    if (captchaFrame) {
      return 'Phát hiện hộp thoại xác minh CAPTCHA trên trang. Hãy hoàn tất trên tab Flow rồi bấm Tiếp tục (Resume).';
    }

    return null;
  }

  function setPromptValue(el: HTMLElement, text: string): void {
    el.focus();
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'input') {
      const proto =
        tag === 'textarea'
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(el, text);
      } else {
        (el as HTMLTextAreaElement).value = text;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      el.textContent = text;
      el.dispatchEvent(
        new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' })
      );
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  async function uploadDataUrlsToInput(
    inputEl: HTMLInputElement,
    filesData: Array<{ dataUrl: string; filename: string }>
  ): Promise<void> {
    const dt = new DataTransfer();
    for (const item of filesData) {
      const res = await fetch(item.dataUrl);
      const blob = await res.blob();
      const file = new File([blob], item.filename, {
        type: blob.type || 'image/png',
      });
      dt.items.add(file);
    }
    inputEl.files = dt.files;
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function getMediaElementSrc(el: Element): string {
    const tag = el.tagName.toLowerCase();
    if (tag === 'source') {
      const parentVid = el.closest('video') as HTMLVideoElement | null;
      return (
        parentVid?.currentSrc ||
        el.getAttribute('src') ||
        parentVid?.getAttribute('src') ||
        ''
      );
    }
    if (tag === 'video') {
      const vid = el as HTMLVideoElement;
      return (
        vid.currentSrc ||
        vid.getAttribute('src') ||
        vid.querySelector('source')?.getAttribute('src') ||
        ''
      );
    }
    const img = el as HTMLImageElement;
    return img.currentSrc || img.getAttribute('src') || '';
  }

  function snapshotMediaUrls(selectors: string[]): Set<string> {
    const out = new Set<string>();
    for (const sel of selectors) {
      for (const el of querySelectorWithHasText(sel)) {
        const src = getMediaElementSrc(el);
        if (src) out.add(src);
      }
    }
    return out;
  }

  function findNewMediaSrc(
    selectors: string[],
    prevUrls: Set<string>,
    kind: 'image' | 'video'
  ): string | null {
    const found: string[] = [];
    for (const sel of selectors) {
      for (const el of querySelectorWithHasText(sel)) {
        const tag = el.tagName.toLowerCase();
        if (kind === 'video') {
          if (tag !== 'video' && tag !== 'source') continue;
        } else {
          if (tag !== 'img') continue;
          const img = el as HTMLImageElement;
          const srcCheck = img.currentSrc || img.getAttribute('src') || '';
          if (srcCheck.startsWith('data:image/svg')) continue;
          if (!img.complete || img.naturalWidth < 200 || img.naturalHeight < 200) {
            continue;
          }
        }
        const src = getMediaElementSrc(el);
        if (src && !prevUrls.has(src)) {
          found.push(src);
        }
      }
    }
    return found.length > 0 ? found[found.length - 1] : null;
  }

  async function fetchSrcAsDataUrl(src: string): Promise<{ dataUrl: string; mimeType: string }> {
    const res = await fetch(
      src,
      src.startsWith('http') ? { credentials: 'include' } : undefined
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải kết quả từ Flow`);
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('FileReader thất bại'));
      reader.readAsDataURL(blob);
    });
    return {
      dataUrl,
      mimeType: blob.type || 'application/octet-stream',
    };
  }

  function findComposerContainer(promptBox: HTMLElement): HTMLElement {
    let curr: HTMLElement | null = promptBox;
    let best: HTMLElement = promptBox.parentElement || document.body;
    for (let depth = 0; depth < 4 && curr?.parentElement; depth++) {
      curr = curr.parentElement;
      const rect = curr.getBoundingClientRect();
      if (rect.height > 0 && rect.height <= 320 && rect.width <= 900) {
        best = curr;
      }
    }
    return best;
  }

  async function findSubmitButton(
    promptBox: HTMLElement,
    selectors: string[]
  ): Promise<HTMLElement | null> {
    const matched = await findFirstVisible(selectors, 1200);
    if (matched) return matched;

    const container = findComposerContainer(promptBox);
    const buttons = Array.from(container.querySelectorAll('button')).filter((btn) => {
      if (!isElementVisible(btn)) return false;
      const text = (btn.innerText || btn.textContent || '').trim();
      const label = (btn.getAttribute('aria-label') || '').toLowerCase();
      if (text === '+' || /attach|upload|add|thêm|đính kèm|tải lên/i.test(label)) {
        return false;
      }
      return true;
    });
    if (buttons.length === 0) return null;
    buttons.sort(
      (a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left
    );
    return buttons[buttons.length - 1] as HTMLElement;
  }

  async function tryFindOrOpenFileInput(
    promptBox: HTMLElement | null,
    selectors: SelectorConfig
  ): Promise<HTMLInputElement | null> {
    const existing = findFirstAttached(selectors.fileUploadInput) as HTMLInputElement | null;
    if (existing) return existing;

    let attachBtn: HTMLElement | null = null;
    if (promptBox) {
      const container = findComposerContainer(promptBox);
      const buttons = Array.from(container.querySelectorAll('button')).filter((btn) =>
        isElementVisible(btn)
      );
      attachBtn =
        (buttons.find((btn) => {
          const text = (btn.innerText || btn.textContent || '').trim();
          const label = (btn.getAttribute('aria-label') || '').toLowerCase();
          return (
            text === '+' ||
            /attach|upload|add|thêm|đính kèm|tải lên/i.test(label)
          );
        }) as HTMLElement | undefined) ?? null;

      if (!attachBtn && buttons.length >= 2) {
        buttons.sort(
          (a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left
        );
        attachBtn = buttons[0] as HTMLElement;
      }
    }

    if (!attachBtn && selectors.attachButton?.length) {
      attachBtn = await findFirstVisible(selectors.attachButton, 1000);
    }

    if (attachBtn) {
      attachBtn.click();
      await sleep(600);
      return findFirstAttached(selectors.fileUploadInput) as HTMLInputElement | null;
    }

    return null;
  }

  async function ensurePromptBox(
    selectors: SelectorConfig,
    postEvent: (ev: PortEvent) => void
  ): Promise<HTMLElement | null> {
    let promptBox = await findFirstVisible(selectors.promptTextarea, 2500);
    if (promptBox) return promptBox;

    const newProjBtn = await findFirstVisible(selectors.newProjectButton, 1200);
    if (newProjBtn) {
      postEvent({
        type: 'LOG',
        level: 'info',
        message: '[Flow Tab] Đang bấm "Dự án mới" để mở workspace...',
      });
      newProjBtn.click();
      await sleep(2200);
      promptBox = await findFirstVisible(selectors.promptTextarea, 5000);
    }
    return promptBox;
  }

  async function submitPrompt(
    promptBox: HTMLElement,
    selectors: SelectorConfig,
    postEvent: (ev: PortEvent) => void,
    kind: 'image' | 'video'
  ): Promise<void> {
    const genBtn = await findSubmitButton(promptBox, selectors.generateButton);
    if (genBtn) {
      const waitEnableUntil = Date.now() + 1500;
      while (genBtn.hasAttribute('disabled') && Date.now() < waitEnableUntil) {
        await sleep(150);
      }
      if (!genBtn.hasAttribute('disabled')) {
        genBtn.click();
        postEvent({
          type: 'LOG',
          level: 'info',
          message:
            kind === 'image'
              ? '[Flow Tab] Đã gửi lệnh tạo ảnh lên Flow...'
              : '[Flow Tab] Đã gửi lệnh tạo video, đang đợi Flow render...',
        });
        return;
      }
    }

    promptBox.focus();
    promptBox.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      })
    );
    promptBox.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      })
    );
    postEvent({
      type: 'LOG',
      level: 'info',
      message: '[Flow Tab] Đã gửi lệnh bằng phím Enter...',
    });
  }

  async function waitForResult(
    selectors: SelectorConfig,
    prevUrls: Set<string>,
    timeoutMs: number,
    kind: 'image' | 'video',
    postEvent: (ev: PortEvent) => void,
    requestId: string
  ): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    await sleep(2000);

    while (Date.now() < deadline) {
      const authReason = checkAuthOrChallenge();
      if (authReason) {
        postEvent({ type: 'PAUSE_FOR_USER', requestId, reason: authReason });
        throw new Error('__PAUSED__');
      }

      const alertEl = await findFirstVisible(selectors.errorToast, 300);
      if (alertEl) {
        const txt = (alertEl.innerText || '').trim();
        if (
          txt &&
          /limit|credit|quota|error|failed|lỗi|không đủ/i.test(txt)
        ) {
          postEvent({
            type: 'PAUSE_FOR_USER',
            requestId,
            reason: `Google Flow báo: "${txt}". Kiểm tra tab Flow rồi bấm Tiếp tục.`,
          });
          throw new Error('__PAUSED__');
        }
      }

      const busy = await findFirstVisible(selectors.generatingIndicator, 300);
      const newSrc = findNewMediaSrc(selectors.latestResultMedia, prevUrls, kind);
      if (!busy && newSrc) {
        return newSrc;
      }

      await sleep(2000);
    }

    postEvent({
      type: 'PAUSE_FOR_USER',
      requestId,
      reason: `Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s) khi đợi Flow tạo ${kind === 'image' ? 'ảnh' : 'video'}.`,
    });
    throw new Error('__PAUSED__');
  }

  async function handleRunImage(
    req: PortImageRequest,
    postEvent: (ev: PortEvent) => void
  ): Promise<void> {
    const authReason = checkAuthOrChallenge();
    if (authReason) {
      postEvent({ type: 'PAUSE_FOR_USER', requestId: req.requestId, reason: authReason });
      return;
    }

    const { selectors } = req;
    postEvent({ type: 'LOG', level: 'info', message: '[Flow Tab] Chuyển sang chế độ tạo ảnh...' });

    const imgTab = await findFirstVisible(selectors.imageModeTab, 1800);
    const switchedTab = Boolean(imgTab);
    if (imgTab) {
      imgTab.click();
      await sleep(450);
    }

    const ratioBtn = await findFirstVisible(selectors.aspectRatioButton, 1000);
    if (ratioBtn) {
      ratioBtn.click();
      await sleep(300);
      const ratioOpt = await findFirstVisible(
        req.aspectRatio === '9:16'
          ? selectors.aspect9x16Option
          : selectors.aspect16x9Option,
        1200
      );
      if (ratioOpt) ratioOpt.click();
    }

    const promptBox = await ensurePromptBox(selectors, postEvent);
    if (!promptBox) {
      postEvent({
        type: 'PAUSE_FOR_USER',
        requestId: req.requestId,
        reason:
          'Không tìm thấy ô nhập Prompt trên flow.google.com. Hãy mở sẵn Workspace tạo ảnh trên tab Flow hoặc vào Cài đặt → Quét DOM Flow để chỉnh selector.',
      });
      return;
    }

    if (req.referenceDataUrls.length > 0) {
      const fileInput = await tryFindOrOpenFileInput(promptBox, selectors);
      if (fileInput) {
        await uploadDataUrlsToInput(fileInput, req.referenceDataUrls.slice(0, 3));
        await sleep(700);
      }
    }

    const finalPrompt = switchedTab
      ? req.prompt
      : `Create a high-resolution ${req.aspectRatio} cinematic image: ${req.prompt}`;

    setPromptValue(promptBox, finalPrompt);
    await sleep(350);

    const prevUrls = snapshotMediaUrls(selectors.latestResultMedia);
    await submitPrompt(promptBox, selectors, postEvent, 'image');

    try {
      const newSrc = await waitForResult(
        selectors,
        prevUrls,
        req.timeoutMs,
        'image',
        postEvent,
        req.requestId
      );
      const { dataUrl, mimeType } = await fetchSrcAsDataUrl(newSrc);
      postEvent({ type: 'DONE', requestId: req.requestId, dataUrl, mimeType });
    } catch (err) {
      if (err instanceof Error && err.message === '__PAUSED__') return;
      postEvent({
        type: 'ERROR',
        requestId: req.requestId,
        message: err instanceof Error ? err.message : String(err),
        retryable: true,
      });
    }
  }

  async function handleRunVideo(
    req: PortVideoRequest,
    postEvent: (ev: PortEvent) => void
  ): Promise<void> {
    const authReason = checkAuthOrChallenge();
    if (authReason) {
      postEvent({ type: 'PAUSE_FOR_USER', requestId: req.requestId, reason: authReason });
      return;
    }

    const { selectors } = req;
    postEvent({
      type: 'LOG',
      level: 'info',
      message: `[Flow Tab] Chuyển sang chế độ tạo video (${req.mode})...`,
    });

    const videoTab = await findFirstVisible(selectors.videoModeTab, 1800);
    if (videoTab) {
      videoTab.click();
      await sleep(450);
    }

    let framesTab: HTMLElement | null = null;
    if (
      req.mode === 'image_to_video' ||
      req.mode === 'chain_last_frame' ||
      req.mode === 'first_last_frame'
    ) {
      framesTab = await findFirstVisible(selectors.framesToVideoTab, 1500);
      if (framesTab) {
        framesTab.click();
        await sleep(450);
      }
    }

    const switchedTab = Boolean(videoTab || framesTab);
    const promptBox = await ensurePromptBox(selectors, postEvent);
    if (!promptBox) {
      postEvent({
        type: 'PAUSE_FOR_USER',
        requestId: req.requestId,
        reason:
          'Không tìm thấy ô nhập Prompt video trên flow.google.com. Hãy Quét DOM Flow trong Cài đặt để cập nhật selector.',
      });
      return;
    }

    const framesToUpload: Array<{ dataUrl: string; filename: string }> = [];
    if (req.startFrameDataUrl) framesToUpload.push(req.startFrameDataUrl);
    if (req.mode === 'first_last_frame' && req.endFrameDataUrl) {
      framesToUpload.push(req.endFrameDataUrl);
    }

    let uploadedFrames = false;
    if (framesToUpload.length > 0) {
      const fileInput = await tryFindOrOpenFileInput(promptBox, selectors);
      if (fileInput) {
        await uploadDataUrlsToInput(fileInput, framesToUpload);
        uploadedFrames = true;
        await sleep(900);
      } else {
        postEvent({
          type: 'LOG',
          level: 'warn',
          message: '[Flow Tab] Không thấy ô upload ảnh frame, tiếp tục với prompt.',
        });
      }
    }

    const finalPrompt = switchedTab
      ? req.prompt
      : uploadedFrames
      ? `Create an 8-second ${req.aspectRatio} cinematic video animating the attached frame: ${req.prompt}`
      : `Create an 8-second ${req.aspectRatio} cinematic video: ${req.prompt}`;

    setPromptValue(promptBox, finalPrompt);
    await sleep(350);

    const prevUrls = snapshotMediaUrls(selectors.latestResultMedia);
    await submitPrompt(promptBox, selectors, postEvent, 'video');

    try {
      const newSrc = await waitForResult(
        selectors,
        prevUrls,
        req.timeoutMs,
        'video',
        postEvent,
        req.requestId
      );
      const { dataUrl, mimeType } = await fetchSrcAsDataUrl(newSrc);
      postEvent({ type: 'DONE', requestId: req.requestId, dataUrl, mimeType });
    } catch (err) {
      if (err instanceof Error && err.message === '__PAUSED__') return;
      postEvent({
        type: 'ERROR',
        requestId: req.requestId,
        message: err instanceof Error ? err.message : String(err),
        retryable: true,
      });
    }
  }

  function collectDomSnapshot(): InspectDomResponse {
    const items: DomElementSnapshot[] = [];
    const nodes = document.querySelectorAll(
      'button, a, textarea, input, [role="button"], [role="tab"], [role="textbox"], [contenteditable="true"]'
    );

    for (const el of Array.from(nodes)) {
      const tag = el.tagName.toLowerCase();
      const isFile = tag === 'input' && (el as HTMLInputElement).type === 'file';
      if (!isFile && !isElementVisible(el)) continue;

      const role = el.getAttribute('role');
      const ariaLabel = el.getAttribute('aria-label');
      const placeholder = el.getAttribute('placeholder');
      const type = el.getAttribute('type');
      const dataTestId = el.getAttribute('data-testid');
      const rawText = ((el as HTMLElement).innerText || el.textContent || '')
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

    return {
      ok: true,
      url: location.href,
      title: document.title,
      needsLogin: Boolean(checkAuthOrChallenge()),
      elements: items,
    };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg.type !== 'string') return false;
      if (msg.type === 'PING_FLOW_CONTENT') {
        sendResponse({ ok: true, url: location.href });
        return false;
      }
      if (msg.type === 'INSPECT_DOM') {
        sendResponse(collectDomSnapshot());
        return false;
      }
      return false;
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onConnect) {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== 'flow-automation') return;
      port.onMessage.addListener((msg: PortRequest) => {
        const postEvent = (ev: PortEvent) => {
          try {
            port.postMessage(ev);
          } catch {
            // Port disconnected
          }
        };

        if (msg.type === 'RUN_IMAGE') {
          void handleRunImage(msg, postEvent);
        } else if (msg.type === 'RUN_VIDEO') {
          void handleRunVideo(msg, postEvent);
        }
      });
    });
  }
}
