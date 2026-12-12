import { detectAuthOrChallenge } from '../shared/challenge-detector';
import type {
  DomElementSnapshot,
  InspectDomResponse,
  PortEvent,
  PortImageRequest,
  PortRequest,
  PortVideoRequest,
  ReferenceMediaPayload,
  SelectorConfig,
  TestAttachmentResponse,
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

  function queryAllDeep(
    root: Document | ShadowRoot | Element,
    selector: string
  ): Element[] {
    const out: Element[] = [];
    const seen = new Set<Element>();

    const walk = (node: Document | ShadowRoot | Element) => {
      try {
        for (const el of Array.from(node.querySelectorAll(selector))) {
          if (!seen.has(el)) {
            seen.add(el);
            out.push(el);
          }
        }
      } catch {
        // Ignore invalid selector on this root
      }

      const descendants = node.querySelectorAll('*');
      for (const el of Array.from(descendants)) {
        if (el.shadowRoot) {
          walk(el.shadowRoot);
        }
      }
    };

    walk(root);
    return out;
  }

  function querySelectorWithHasText(selector: string): Element[] {
    const hasTextMatch = selector.match(/^(.*):has-text\((["'])(.*?)\2\)(.*)$/i);
    if (!hasTextMatch) {
      return queryAllDeep(document, selector);
    }

    const prefix = hasTextMatch[1].trim() || '*';
    const needle = hasTextMatch[3].toLowerCase();
    const suffix = hasTextMatch[4].trim();
    const base = `${prefix}${suffix}` || '*';

    const candidates = queryAllDeep(document, base);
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
    return detectAuthOrChallenge(document, window);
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
      let inserted = false;
      try {
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        inserted = document.execCommand('insertText', false, text);
      } catch {
        inserted = false;
      }
      if (!inserted) {
        el.textContent = text;
        el.dispatchEvent(
          new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' })
        );
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function dataUrlToFile(dataUrl: string, filename: string): File {
    const commaIdx = dataUrl.indexOf(',');
    const meta = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : '';
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const mimeMatch = meta.match(/data:([^;]+)/i);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mimeType });
  }

  function buildDataTransfer(
    filesData: Array<{ dataUrl: string; filename: string }>
  ): DataTransfer {
    const dt = new DataTransfer();
    for (const item of filesData) {
      dt.items.add(dataUrlToFile(item.dataUrl, item.filename));
    }
    return dt;
  }

  async function uploadDataUrlsToInput(
    inputEl: HTMLInputElement,
    filesData: Array<{ dataUrl: string; filename: string }>
  ): Promise<void> {
    const dt = buildDataTransfer(filesData);
    const filesSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'files'
    )?.set;
    if (filesSetter) {
      filesSetter.call(inputEl, dt.files);
    } else {
      inputEl.files = dt.files;
    }
    const tracker = (
      inputEl as unknown as {
        _valueTracker?: { setValue?: (v: string) => void };
      }
    )._valueTracker;
    if (tracker && typeof tracker.setValue === 'function') {
      tracker.setValue('');
    }
    inputEl.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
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
        if (src && src !== 'about:blank') out.add(src);
      }
    }
    for (const el of queryAllDeep(document, 'video, video source')) {
      const src = getMediaElementSrc(el);
      if (src && src !== 'about:blank') out.add(src);
    }
    return out;
  }

  function findNewMediaSrc(
    selectors: string[],
    prevUrls: Set<string>,
    kind: 'image' | 'video'
  ): string | null {
    const found: string[] = [];
    const seen = new Set<string>();

    const checkEl = (el: Element) => {
      const tag = el.tagName.toLowerCase();
      if (kind === 'video') {
        if (tag !== 'video' && tag !== 'source') return;
      } else {
        if (tag !== 'img') return;
        const img = el as HTMLImageElement;
        const srcCheck = img.currentSrc || img.getAttribute('src') || '';
        if (srcCheck.startsWith('data:image/svg')) return;
        if (!img.complete || img.naturalWidth < 200 || img.naturalHeight < 200) {
          return;
        }
      }
      const src = getMediaElementSrc(el);
      if (src && src !== 'about:blank' && !prevUrls.has(src) && !seen.has(src)) {
        seen.add(src);
        found.push(src);
      }
    };

    for (const sel of selectors) {
      for (const el of querySelectorWithHasText(sel)) {
        checkEl(el);
      }
    }
    if (kind === 'video') {
      for (const el of queryAllDeep(document, 'video, video source')) {
        checkEl(el);
      }
    }
    return found.length > 0 ? found[found.length - 1] : null;
  }

  async function fetchSrcAsDataUrl(src: string): Promise<{ dataUrl: string; mimeType: string }> {
    const res = await fetch(src);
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

  function getPromptValue(el: HTMLElement): string {
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'input') {
      return (el as HTMLTextAreaElement | HTMLInputElement).value || '';
    }
    return el.innerText || el.textContent || '';
  }

  function isNonSubmitComposerButton(btn: Element): boolean {
    const text = ((btn as HTMLElement).innerText || btn.textContent || '').trim();
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    if (
      text === '+' ||
      text === '×' ||
      text === '✕' ||
      text === 'x' ||
      text === 'X' ||
      text === 'close' ||
      text === 'add'
    ) {
      return true;
    }
    return /attach|upload|add|thêm|đính kèm|tải lên|clear|close|xóa|đóng|cancel|hủy|remove|dismiss/i.test(
      label
    );
  }

  function isElementDisabled(el: Element): boolean {
    if (el.hasAttribute('disabled')) return true;
    if ((el as HTMLButtonElement).disabled === true) return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    return false;
  }

  function getParentOrShadowHost(el: Element): HTMLElement | null {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    if (root instanceof ShadowRoot && root.host instanceof HTMLElement) {
      return root.host;
    }
    return null;
  }

  function findComposerContainer(promptBox: HTMLElement): HTMLElement {
    let curr: HTMLElement | null = promptBox;
    let firstWithOneBtn: HTMLElement | null = null;
    for (let depth = 0; depth < 12; depth++) {
      curr = getParentOrShadowHost(curr);
      if (!curr || curr === document.body || curr === document.documentElement) break;
      const rect = curr.getBoundingClientRect();
      if (rect.height <= 0 || rect.width > 1000) {
        continue;
      }
      const visibleBtns = queryAllDeep(curr, 'button, [role="button"]').filter((btn) =>
        isElementVisible(btn)
      );
      if (visibleBtns.length >= 2) {
        return curr;
      }
      if (visibleBtns.length >= 1 && !firstWithOneBtn) {
        firstWithOneBtn = curr;
      }
    }
    return firstWithOneBtn || promptBox.parentElement || document.body;
  }

  function findSubmitButtonByGeometry(promptBox: HTMLElement): HTMLElement | null {
    try {
      promptBox.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch {
      // Ignore
    }
    const promptRect = promptBox.getBoundingClientRect();
    const candidates = queryAllDeep(document, 'button, [role="button"]').filter((el) => {
      if (el === promptBox || el.contains(promptBox)) return false;
      if (!isElementVisible(el) || isElementDisabled(el) || isNonSubmitComposerButton(el)) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 20 || rect.width > 140 || rect.height < 20 || rect.height > 80) {
        return false;
      }
      const inHorizontalColumn =
        rect.left >= promptRect.left - 80 && rect.right <= promptRect.right + 180;
      const inFooterBand =
        rect.top >= promptRect.bottom - 80 && rect.top <= promptRect.bottom + 240;
      return inHorizontalColumn && inFooterBand;
    });

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const rowDiff = Math.round(rb.bottom / 24) - Math.round(ra.bottom / 24);
      if (rowDiff !== 0) return rowDiff;
      return rb.right - ra.right;
    });
    return candidates[0] as HTMLElement;
  }

  async function findSubmitButton(
    promptBox: HTMLElement,
    selectors: string[]
  ): Promise<HTMLElement | null> {
    // Priority 1: Geometric search directly below/at bottom-right of promptBox (across Shadow DOM & role="button")
    const deadline = Date.now() + 1200;
    while (Date.now() < deadline) {
      const geoMatch = findSubmitButtonByGeometry(promptBox);
      if (geoMatch) return geoMatch;
      await sleep(150);
    }

    // Priority 2: Container-scoped selector or action button search
    const container = findComposerContainer(promptBox);
    const promptRect = promptBox.getBoundingClientRect();

    for (const sel of selectors) {
      const matches = querySelectorWithHasText(sel).filter(
        (el) =>
          container.contains(el) &&
          isElementVisible(el) &&
          !isNonSubmitComposerButton(el)
      );
      if (matches.length > 0) {
        return matches[matches.length - 1] as HTMLElement;
      }
    }

    const composerButtons = queryAllDeep(container, 'button, [role="button"]').filter(
      (btn) =>
        btn !== promptBox &&
        !btn.contains(promptBox) &&
        isElementVisible(btn) &&
        !isNonSubmitComposerButton(btn)
    );
    if (composerButtons.length > 0) {
      const bottomRowButtons = composerButtons.filter(
        (btn) => btn.getBoundingClientRect().top >= promptRect.bottom - 56
      );
      const pool = bottomRowButtons.length > 0 ? bottomRowButtons : composerButtons;
      pool.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const rowDiff = Math.round(rb.bottom / 24) - Math.round(ra.bottom / 24);
        if (rowDiff !== 0) return rowDiff;
        return rb.right - ra.right;
      });
      return pool[0] as HTMLElement;
    }

    // Priority 3: Global selector search rejecting non-submit buttons and long suggestion cards
    const matched = await findFirstVisible(selectors, 600);
    if (matched && !isNonSubmitComposerButton(matched)) {
      const textLen = (matched.innerText || matched.textContent || '').trim().length;
      if (textLen <= 20) return matched;
    }
    return null;
  }

  function findAttachButton(
    promptBox: HTMLElement | null,
    selectors: SelectorConfig
  ): HTMLElement | null {
    if (promptBox) {
      const scope = getComposerAttachmentScope(promptBox);
      const buttons = queryAllDeep(scope, 'button, [role="button"]').filter(
        (btn) =>
          btn !== promptBox &&
          !btn.contains(promptBox) &&
          isElementVisible(btn) &&
          !isElementDisabled(btn)
      );

      const explicitMatch = buttons.find((btn) => {
        const text = ((btn as HTMLElement).innerText || btn.textContent || '')
          .trim()
          .toLowerCase();
        const label = (btn.getAttribute('aria-label') || '').toLowerCase();
        const title = (btn.getAttribute('title') || '').toLowerCase();
        const combined = `${label} ${title}`;
        if (
          text === '×' ||
          text === '✕' ||
          text === 'x' ||
          text === '→' ||
          /clear|close|remove|delete|send|submit|gửi|xóa|đóng|gỡ/i.test(combined)
        ) {
          return false;
        }
        return (
          text === '+' ||
          text === 'add' ||
          text === 'add_photo_alternate' ||
          text === 'attach_file' ||
          text === 'upload' ||
          text === 'photo_library' ||
          /attach|upload|add|image|photo|media|ingredient|frame|thêm|đính kèm|tải lên|ảnh/i.test(
            combined
          )
        );
      });
      if (explicitMatch) return explicitMatch as HTMLElement;

      // Fallback: bottom-left button in composer footer (opposite of bottom-right send button)
      const promptRect = promptBox.getBoundingClientRect();
      const footerBtns = buttons.filter((btn) => {
        const text = ((btn as HTMLElement).innerText || btn.textContent || '').trim();
        const label = (btn.getAttribute('aria-label') || '').toLowerCase();
        if (
          text === '×' ||
          text === '✕' ||
          text === '→' ||
          /clear|close|remove|delete|send|submit|gửi|xóa|đóng/i.test(label)
        ) {
          return false;
        }
        const r = btn.getBoundingClientRect();
        return (
          r.top >= promptRect.bottom - 72 &&
          r.top <= promptRect.bottom + 180 &&
          r.width >= 20 &&
          r.width <= 160 &&
          r.height >= 20 &&
          r.height <= 80
        );
      });
      if (footerBtns.length >= 2) {
        footerBtns.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const rowDiff = Math.round(rb.bottom / 24) - Math.round(ra.bottom / 24);
          if (rowDiff !== 0) return rowDiff;
          return ra.left - rb.left;
        });
        return footerBtns[0] as HTMLElement;
      }
    }

    if (selectors.attachButton?.length) {
      for (const sel of selectors.attachButton) {
        const match = querySelectorWithHasText(sel).find(
          (el) => isElementVisible(el) && !isElementDisabled(el)
        );
        if (match) return match as HTMLElement;
      }
    }
    return null;
  }

  function findUploadMenuOption(prevVisibleEls: WeakSet<Element>): HTMLElement | null {
    const candidates = queryAllDeep(
      document,
      '[role="menuitem"], [role="option"], [role="menu"] button, [role="dialog"] button, [role="listbox"] [role="button"], button, [role="button"]'
    );
    const newlyOpened: HTMLElement[] = [];
    const anyVisible: HTMLElement[] = [];

    for (const el of candidates) {
      if (!isElementVisible(el) || isElementDisabled(el)) continue;
      const text = ((el as HTMLElement).innerText || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      const label = (el.getAttribute('aria-label') || '').trim();
      const combined = `${text} ${label}`.toLowerCase();
      if (!combined || combined.length > 80) continue;
      if (/cancel|hủy|close|đóng|delete|xóa|remove|gỡ/i.test(combined)) continue;

      if (
        /upload|from device|from computer|from local|add media|add image|add photo|tải lên|tải ảnh|từ thiết bị|từ máy|chọn tệp|thêm ảnh|thêm tệp/i.test(
          combined
        )
      ) {
        if (!prevVisibleEls.has(el)) {
          newlyOpened.push(el as HTMLElement);
        } else {
          anyVisible.push(el as HTMLElement);
        }
      }
    }

    if (newlyOpened.length > 0) return newlyOpened[0];
    if (anyVisible.length > 0) return anyVisible[0];
    return null;
  }

  function findFileInputsPrioritized(
    promptBox: HTMLElement | null,
    selectors: SelectorConfig
  ): HTMLInputElement[] {
    const seen = new Set<HTMLInputElement>();
    const out: HTMLInputElement[] = [];

    const addIfValid = (el: Element | null) => {
      if (!el || el.tagName.toLowerCase() !== 'input') return;
      const inp = el as HTMLInputElement;
      if (inp.type !== 'file' || inp.disabled || seen.has(inp)) return;
      seen.add(inp);
      out.push(inp);
    };

    if (promptBox) {
      const scope = getComposerAttachmentScope(promptBox);
      for (const el of queryAllDeep(scope, 'input[type="file"]')) {
        addIfValid(el);
      }
    }
    for (const sel of selectors.fileUploadInput) {
      for (const el of querySelectorWithHasText(sel)) {
        addIfValid(el);
      }
    }
    for (const el of queryAllDeep(document, 'input[type="file"]')) {
      addIfValid(el);
    }

    // Prefer inputs accepting image/*
    out.sort((a, b) => {
      const aImg = /image/i.test(a.accept || '') ? 1 : 0;
      const bImg = /image/i.test(b.accept || '') ? 1 : 0;
      return bImg - aImg;
    });
    return out;
  }

  function getComposerAttachmentScope(promptBox: HTMLElement): HTMLElement {
    const base = findComposerContainer(promptBox);
    let scope = base;
    let curr: HTMLElement | null = base;
    for (let depth = 0; depth < 2; depth++) {
      const parent = getParentOrShadowHost(curr);
      if (!parent || parent === document.body || parent === document.documentElement) break;
      const tag = parent.tagName.toLowerCase();
      if (tag === 'main') break;
      if (parent.querySelector('main')) break;
      const rect = parent.getBoundingClientRect();
      if (rect.width > 0 && rect.width <= 1150 && rect.height > 0 && rect.height <= 680) {
        scope = parent;
        curr = parent;
      } else {
        break;
      }
    }
    return scope;
  }

  function listComposerAttachmentNodes(promptBox: HTMLElement): Element[] {
    const scope = getComposerAttachmentScope(promptBox);
    const out: Element[] = [];
    const seen = new Set<Element>();

    const imgs = queryAllDeep(scope, 'img');
    for (const img of imgs) {
      if (promptBox.contains(img) || !isElementVisible(img)) continue;
      const src = (img as HTMLImageElement).currentSrc || img.getAttribute('src') || '';
      if (src.startsWith('data:image/svg')) continue;
      const r = img.getBoundingClientRect();
      if (r.width >= 16 && r.width <= 220 && r.height >= 16 && r.height <= 220) {
        seen.add(img);
        out.push(img);
      }
    }

    const canvases = queryAllDeep(scope, 'canvas');
    for (const cv of canvases) {
      if (promptBox.contains(cv) || !isElementVisible(cv)) continue;
      const r = cv.getBoundingClientRect();
      if (r.width >= 20 && r.width <= 220 && r.height >= 20 && r.height <= 220) {
        seen.add(cv);
        out.push(cv);
      }
    }

    const chips = queryAllDeep(
      scope,
      '[data-testid*="attachment" i], [data-testid*="ingredient" i], [data-testid*="frame-preview" i], [data-testid*="media-chip" i]'
    );
    for (const chip of chips) {
      if (promptBox.contains(chip) || !isElementVisible(chip) || seen.has(chip)) continue;
      const alreadyCountedChild = out.some((n) => chip.contains(n));
      if (!alreadyCountedChild) {
        seen.add(chip);
        out.push(chip);
      }
    }

    return out;
  }

  function countComposerAttachmentThumbs(promptBox: HTMLElement): number {
    return listComposerAttachmentNodes(promptBox).length;
  }

  function isComposerUploading(promptBox: HTMLElement): boolean {
    const scope = getComposerAttachmentScope(promptBox);
    const busyNodes = queryAllDeep(
      scope,
      '[role="progressbar"], [aria-busy="true"], [data-testid*="uploading" i]'
    );
    return busyNodes.some((el) => isElementVisible(el));
  }

  async function waitForAttachmentUploadIdle(
    promptBox: HTMLElement,
    timeoutMs = 12000
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    await sleep(300);
    while (Date.now() < deadline) {
      if (!isComposerUploading(promptBox)) {
        return;
      }
      await sleep(350);
    }
  }

  async function waitForAttachmentCount(
    promptBox: HTMLElement,
    minExpectedCount: number,
    timeoutMs = 2600
  ): Promise<number> {
    const deadline = Date.now() + timeoutMs;
    let latest = countComposerAttachmentThumbs(promptBox);
    while (Date.now() < deadline) {
      latest = countComposerAttachmentThumbs(promptBox);
      if (latest >= minExpectedCount) {
        await waitForAttachmentUploadIdle(promptBox, 12000);
        return countComposerAttachmentThumbs(promptBox);
      }
      await sleep(200);
    }
    return countComposerAttachmentThumbs(promptBox);
  }

  function dismissPreviewModalIfNeeded(promptBox: HTMLElement | null): void {
    try {
      const target = (document.activeElement as HTMLElement) || document.body;
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
          composed: true,
        })
      );
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
          composed: true,
        })
      );
    } catch {
      // Ignore
    }

    if (promptBox && isElementVisible(promptBox)) return;

    const dialogs = queryAllDeep(document, '[role="dialog"], [aria-modal="true"]').filter((d) =>
      isElementVisible(d)
    );
    for (const dlg of dialogs) {
      const closeBtn = queryAllDeep(dlg, 'button, [role="button"]').find((btn) => {
        if (!isElementVisible(btn) || isElementDisabled(btn)) return false;
        const label = (btn.getAttribute('aria-label') || '').toLowerCase();
        const text = ((btn as HTMLElement).innerText || btn.textContent || '')
          .trim()
          .toLowerCase();
        return (
          text === '×' ||
          text === '✕' ||
          text === 'close' ||
          /đóng|close|dismiss/i.test(label)
        );
      }) as HTMLElement | undefined;
      if (closeBtn) {
        closeBtn.click();
        break;
      }
    }
  }

  async function ensurePromptBox(
    selectors: SelectorConfig,
    postEvent: (ev: PortEvent) => void
  ): Promise<HTMLElement | null> {
    let promptBox = await findFirstVisible(selectors.promptTextarea, 2500);
    if (promptBox) return promptBox;

    dismissPreviewModalIfNeeded(null);
    await sleep(400);
    promptBox = await findFirstVisible(selectors.promptTextarea, 1500);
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

  function clickButtonFully(btn: HTMLElement): void {
    try {
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch {
      // Ignore
    }
    const rect = btn.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    try {
      const pointerInit: PointerEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: cx,
        clientY: cy,
        button: 0,
        buttons: 1,
        isPrimary: true,
      };
      const mouseInit: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: cx,
        clientY: cy,
        button: 0,
        buttons: 1,
      };
      btn.focus();
      btn.dispatchEvent(new PointerEvent('pointerdown', pointerInit));
      btn.dispatchEvent(new MouseEvent('mousedown', mouseInit));
      btn.dispatchEvent(new PointerEvent('pointerup', pointerInit));
      btn.dispatchEvent(new MouseEvent('mouseup', mouseInit));
    } catch {
      // Fallback to native click only
    }
    btn.click();
  }

  function dispatchEnter(el: HTMLElement, ctrlKey = false): void {
    el.focus();
    const eventInit: KeyboardEventInit = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      ctrlKey,
      bubbles: true,
      cancelable: true,
      composed: true,
    };
    el.dispatchEvent(new KeyboardEvent('keydown', eventInit));
    el.dispatchEvent(new KeyboardEvent('keypress', eventInit));
    el.dispatchEvent(new KeyboardEvent('keyup', eventInit));
  }

  function isPromptCleared(promptBox: HTMLElement): boolean {
    if (!isElementVisible(promptBox)) return true;
    return getPromptValue(promptBox).trim().length === 0;
  }

  function describeSubmitTarget(btn: HTMLElement): string {
    const tag = btn.tagName.toLowerCase();
    const role = btn.getAttribute('role') || '';
    const aria = btn.getAttribute('aria-label') || '';
    const text = (btn.innerText || btn.textContent || '').trim().slice(0, 20);
    const rect = btn.getBoundingClientRect();
    return `${tag}${role ? `[role=${role}]` : ''}${aria ? `[aria="${aria}"]` : ''}${
      text ? `("${text}")` : ''
    } @(${Math.round(rect.left)},${Math.round(rect.top)})`;
  }

  async function sendBgMessage<T>(payload: Record<string, unknown>): Promise<T | null> {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      return null;
    }
    try {
      return (await chrome.runtime.sendMessage(payload)) as T;
    } catch {
      return null;
    }
  }

  async function submitPrompt(
    promptBox: HTMLElement,
    selectors: SelectorConfig,
    postEvent: (ev: PortEvent) => void,
    kind: 'image' | 'video'
  ): Promise<void> {
    const sentSuccessMsg =
      kind === 'image'
        ? '[Flow Tab] Đã gửi lệnh tạo ảnh lên Flow...'
        : '[Flow Tab] Đã gửi lệnh tạo video, đang đợi Flow render...';

    const genBtn = await findSubmitButton(promptBox, selectors.generateButton);
    if (genBtn) {
      const waitEnableUntil = Date.now() + 1500;
      while (isElementDisabled(genBtn) && Date.now() < waitEnableUntil) {
        await sleep(150);
      }
      if (!isElementDisabled(genBtn)) {
        const desc = describeSubmitTarget(genBtn);
        postEvent({
          type: 'LOG',
          level: 'info',
          message: `[Flow Tab] Bấm nút gửi: ${desc}`,
        });
        clickButtonFully(genBtn);
        await sleep(500);
        if (isPromptCleared(promptBox)) {
          postEvent({ type: 'LOG', level: 'info', message: sentSuccessMsg });
          return;
        }

        try {
          genBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch {
          // Ignore
        }
        const rect = genBtn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;

        postEvent({
          type: 'LOG',
          level: 'info',
          message: `[Flow Tab] Nút gửi không phản hồi click DOM, đang gửi click thật (trusted) tại (${Math.round(
            cx
          )}, ${Math.round(cy)})...`,
        });
        const clickRes = await sendBgMessage<{ ok: boolean; error?: string }>({
          type: 'BG_TRUSTED_CLICK',
          x: cx,
          y: cy,
        });
        if (clickRes && !clickRes.ok && clickRes.error) {
          postEvent({
            type: 'LOG',
            level: 'warn',
            message: `[Flow Tab] Trusted click báo: ${clickRes.error}`,
          });
        }
        await sleep(600);
        if (isPromptCleared(promptBox)) {
          postEvent({ type: 'LOG', level: 'info', message: sentSuccessMsg });
          return;
        }
      }
    }

    dispatchEnter(promptBox, false);
    const form = promptBox.closest('form');
    if (form && typeof form.requestSubmit === 'function') {
      try {
        form.requestSubmit();
      } catch {
        // Ignore
      }
    }
    await sleep(450);
    if (isPromptCleared(promptBox)) {
      postEvent({
        type: 'LOG',
        level: 'info',
        message: '[Flow Tab] Đã gửi lệnh bằng phím Enter...',
      });
      return;
    }

    try {
      promptBox.scrollIntoView({ block: 'center', inline: 'nearest' });
    } catch {
      // Ignore
    }
    promptBox.focus();
    const pRect = promptBox.getBoundingClientRect();
    const px = pRect.left + Math.min(40, Math.max(8, pRect.width / 2));
    const py = pRect.top + Math.min(24, Math.max(8, pRect.height / 2));

    postEvent({
      type: 'LOG',
      level: 'info',
      message: '[Flow Tab] Đang gửi phím Enter thật (trusted) vào ô prompt...',
    });
    const enterRes = await sendBgMessage<{ ok: boolean; error?: string }>({
      type: 'BG_TRUSTED_ENTER',
      x: px,
      y: py,
    });
    if (enterRes && !enterRes.ok && enterRes.error) {
      postEvent({
        type: 'LOG',
        level: 'warn',
        message: `[Flow Tab] Trusted Enter báo: ${enterRes.error}`,
      });
    }
    await sleep(600);
    if (isPromptCleared(promptBox)) {
      postEvent({
        type: 'LOG',
        level: 'info',
        message: '[Flow Tab] Đã gửi lệnh bằng phím Enter thật!',
      });
      return;
    }

    postEvent({
      type: 'LOG',
      level: 'warn',
      message:
        '[Flow Tab] Ô prompt vẫn chưa gửi đi sau cả click thật và Enter thật.',
    });
  }

  function countClarificationSignals(): { radios: number; feedbackBtns: number } {
    const radios = Array.from(
      document.querySelectorAll('[role="radio"], input[type="radio"]')
    ).filter((el) => isElementVisible(el)).length;
    const feedbackBtns = Array.from(
      document.querySelectorAll(
        'button[aria-label*="Sao chép" i], button[aria-label*="Copy" i], button[aria-label*="Thích" i], button[aria-label*="Good" i], button[aria-label*="Tốt" i]'
      )
    ).filter((el) => isElementVisible(el)).length;
    return { radios, feedbackBtns };
  }

  function findApproveButton(
    clickedSet: WeakSet<Element>
  ): { el: HTMLElement; label: string } | null {
    const candidates = queryAllDeep(
      document,
      'button, [role="button"], [role="option"], [role="menuitem"]'
    );
    const alwaysMatches: Array<{ el: HTMLElement; label: string }> = [];
    const singleMatches: Array<{ el: HTMLElement; label: string }> = [];

    for (const el of candidates) {
      if (clickedSet.has(el) || !isElementVisible(el) || isElementDisabled(el)) {
        continue;
      }
      const raw = ((el as HTMLElement).innerText || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      const normalized = raw.replace(/^(?:check|done|✓|✔|\s)+/i, '').trim();
      if (!normalized || normalized.length > 60) continue;

      const lower = normalized.toLowerCase();
      if (/từ chối|reject|deny|cancel|hủy|decline/i.test(lower)) {
        continue;
      }

      if (/luôn phê duyệt|always approve/i.test(lower)) {
        alwaysMatches.push({ el: el as HTMLElement, label: normalized });
      } else if (
        /^(?:phê duyệt|chấp nhận|approve|confirm)$/i.test(lower) ||
        /\b(?:phê duyệt|approve)\b/i.test(lower)
      ) {
        singleMatches.push({ el: el as HTMLElement, label: normalized });
      }
    }

    if (alwaysMatches.length > 0) {
      return alwaysMatches[alwaysMatches.length - 1];
    }
    if (singleMatches.length > 0) {
      return singleMatches[singleMatches.length - 1];
    }
    return null;
  }

  async function tryAutoApprove(
    clickedSet: WeakSet<Element>,
    postEvent: (ev: PortEvent) => void,
    kind: 'image' | 'video'
  ): Promise<boolean> {
    const match = findApproveButton(clickedSet);
    if (!match) return false;

    clickedSet.add(match.el);
    postEvent({
      type: 'LOG',
      level: 'info',
      message: `[Flow Tab] Tự động bấm "${match.label}" để phê duyệt tạo ${
        kind === 'video' ? 'video' : 'ảnh'
      }...`,
    });

    clickButtonFully(match.el);
    await sleep(450);

    if (match.el.isConnected && isElementVisible(match.el) && !isElementDisabled(match.el)) {
      try {
        match.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // Ignore
      }
      const rect = match.el.getBoundingClientRect();
      await sendBgMessage({
        type: 'BG_TRUSTED_CLICK',
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      await sleep(450);
    }

    return true;
  }

  function isVideoGenerationInProgressText(): boolean {
    const text = (document.body?.innerText || '').toLowerCase();
    return /quá trình tạo video của bạn đã bắt đầu|video generation has started|started generating your video|kiểm tra tiến độ/i.test(
      text
    );
  }

  function findNewVideoThumbnailTarget(prevImgNodes: WeakSet<Element>): HTMLElement | null {
    const imgs = queryAllDeep(document, 'img');
    const playCandidates: HTMLElement[] = [];
    const fallbackCandidates: HTMLElement[] = [];

    for (const node of imgs) {
      if (prevImgNodes.has(node)) continue;
      const img = node as HTMLImageElement;
      if (!isElementVisible(img)) continue;
      if (!img.complete || img.naturalWidth < 120 || img.naturalHeight < 120) continue;
      const rect = img.getBoundingClientRect();
      if (rect.width < 60 || rect.height < 60) continue;

      let clickable: HTMLElement = img;
      let hasPlayIndicator = false;
      let curr: HTMLElement | null = img;
      for (let depth = 0; depth < 4 && curr; depth++) {
        const tag = curr.tagName.toLowerCase();
        const role = curr.getAttribute('role') || '';
        const cursor = window.getComputedStyle(curr).cursor;
        if (
          tag === 'button' ||
          tag === 'a' ||
          role === 'button' ||
          cursor === 'pointer'
        ) {
          clickable = curr;
        }
        const playEl = curr.querySelector(
          'svg, [aria-label*="play" i], [aria-label*="phát" i], [aria-label*="video" i]'
        );
        const currText = (curr.innerText || curr.textContent || '').toLowerCase();
        if (playEl || /play_arrow|play_circle/i.test(currText)) {
          hasPlayIndicator = true;
        }
        curr = curr.parentElement;
      }

      if (hasPlayIndicator) {
        playCandidates.push(clickable);
      } else {
        fallbackCandidates.push(clickable);
      }
    }

    if (playCandidates.length > 0) {
      return playCandidates[playCandidates.length - 1];
    }
    if (fallbackCandidates.length > 0) {
      return fallbackCandidates[fallbackCandidates.length - 1];
    }
    return null;
  }

  async function waitForResult(
    selectors: SelectorConfig,
    prevUrls: Set<string>,
    timeoutMs: number,
    kind: 'image' | 'video',
    postEvent: (ev: PortEvent) => void,
    requestId: string,
    promptBox: HTMLElement,
    originalPrompt: string,
    initialSignals: { radios: number; feedbackBtns: number },
    prevImgNodes?: WeakSet<Element>
  ): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    const clickedApprovals = new WeakSet<Element>();
    let prevSignals = initialSignals;
    let lastSubmitAt = Date.now();
    let lastCardClickAt = 0;
    let autoConfirmCount = 0;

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

      if (await tryAutoApprove(clickedApprovals, postEvent, kind)) {
        lastSubmitAt = Date.now();
        prevSignals = countClarificationSignals();
        await sleep(1500);
        continue;
      }

      const newSrc = findNewMediaSrc(selectors.latestResultMedia, prevUrls, kind);
      if (newSrc) {
        postEvent({
          type: 'LOG',
          level: 'info',
          message:
            kind === 'video'
              ? '[Flow Tab] Đã phát hiện video mới, đang tải về để chuyển cảnh...'
              : '[Flow Tab] Đã phát hiện ảnh mới, đang tải về...',
        });
        return newSrc;
      }

      // Google Flow renders completed videos as a clickable thumbnail card with a play icon
      // and mounts <video> only after that card is clicked.
      if (
        kind === 'video' &&
        prevImgNodes &&
        ((lastCardClickAt === 0 && Date.now() - lastSubmitAt >= 5000) ||
          (lastCardClickAt > 0 && Date.now() - lastCardClickAt >= 12000))
      ) {
        const card = findNewVideoThumbnailTarget(prevImgNodes);
        if (card) {
          lastCardClickAt = Date.now();
          postEvent({
            type: 'LOG',
            level: 'info',
            message:
              '[Flow Tab] Phát hiện thẻ video mới trong hộp thoại, đang tự động mở để lấy video...',
          });
          clickButtonFully(card);
          await sleep(1000);
          let openedSrc = findNewMediaSrc(selectors.latestResultMedia, prevUrls, 'video');
          if (openedSrc) {
            postEvent({
              type: 'LOG',
              level: 'info',
              message: '[Flow Tab] Đã mở và phát hiện video mới, đang tải về...',
            });
            return openedSrc;
          }

          try {
            card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          } catch {
            // Ignore
          }
          const cRect = card.getBoundingClientRect();
          await sendBgMessage({
            type: 'BG_TRUSTED_CLICK',
            x: cRect.left + cRect.width / 2,
            y: cRect.top + cRect.height / 2,
          });
          await sleep(1500);
          openedSrc = findNewMediaSrc(selectors.latestResultMedia, prevUrls, 'video');
          if (openedSrc) {
            postEvent({
              type: 'LOG',
              level: 'info',
              message: '[Flow Tab] Đã mở và phát hiện video mới, đang tải về...',
            });
            return openedSrc;
          }
        }
      }

      const busy = await findFirstVisible(selectors.generatingIndicator, 300);
      const videoAlreadyStarted = kind === 'video' && isVideoGenerationInProgressText();

      if (
        !busy &&
        !newSrc &&
        !videoAlreadyStarted &&
        autoConfirmCount < 2 &&
        Date.now() - lastSubmitAt >= 8000
      ) {
        const currSignals = countClarificationSignals();
        if (
          currSignals.radios > prevSignals.radios ||
          currSignals.feedbackBtns > prevSignals.feedbackBtns
        ) {
          autoConfirmCount++;
          prevSignals = currSignals;
          lastSubmitAt = Date.now();
          postEvent({
            type: 'LOG',
            level: 'info',
            message: '[Flow Tab] Flow đang hỏi thêm xác nhận, tự động yêu cầu tạo trực tiếp ngay...',
          });
          const activePromptBox = isElementVisible(promptBox)
            ? promptBox
            : await findFirstVisible(selectors.promptTextarea, 2000);
          if (activePromptBox) {
            const confirmMsg =
              kind === 'image'
                ? `Hãy tạo ngay 1 hình ảnh hoàn chỉnh theo đúng mô tả sau, không hỏi thêm hay đưa ra lựa chọn: ${originalPrompt}`
                : `Hãy tạo ngay 1 video 8 giây hoàn chỉnh theo đúng mô tả sau, không hỏi thêm hay đưa ra lựa chọn: ${originalPrompt}`;
            setPromptValue(activePromptBox, confirmMsg);
            await sleep(350);
            await submitPrompt(activePromptBox, selectors, postEvent, kind);
          }
        }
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

  let lastPausedAttachKey: string | null = null;

  interface VerifiedAttachResult {
    ok: boolean;
    strategy?: string;
    beforeCount: number;
    afterCount: number;
    addedCount: number;
    expectedCount: number;
  }

  async function clearComposerAttachments(
    promptBox: HTMLElement | null,
    postEvent: (ev: PortEvent) => void
  ): Promise<void> {
    if (!promptBox) return;
    const scope = getComposerAttachmentScope(promptBox);
    const thumbNodes = listComposerAttachmentNodes(promptBox);
    if (thumbNodes.length === 0) return;

    const clicked = new Set<Element>();
    for (const node of thumbNodes) {
      let chip: HTMLElement | null = node.parentElement;
      for (let depth = 0; depth < 3 && chip && chip !== scope; depth++) {
        if (chip.contains(promptBox)) break;
        const removeBtns = queryAllDeep(chip, 'button, [role="button"]').filter((btn) => {
          if (clicked.has(btn) || !isElementVisible(btn) || isElementDisabled(btn)) {
            return false;
          }
          const txt = ((btn as HTMLElement).innerText || btn.textContent || '')
            .trim()
            .toLowerCase();
          const label = (btn.getAttribute('aria-label') || '').toLowerCase();
          return (
            txt === '×' ||
            txt === '✕' ||
            txt === 'x' ||
            txt === 'close' ||
            /remove|delete|xóa|gỡ|close|clear|dismiss/i.test(label)
          );
        });
        if (removeBtns.length > 0) {
          const btn = removeBtns[0] as HTMLElement;
          clicked.add(btn);
          clickButtonFully(btn);
          await sleep(200);
          break;
        }
        chip = chip.parentElement;
      }
    }

    if (clicked.size > 0) {
      postEvent({
        type: 'LOG',
        level: 'info',
        message: `[Flow Tab] Đã gỡ ${clicked.size} ảnh đính kèm cũ trước khi tải ảnh cảnh mới.`,
      });
      await sleep(300);
    }
  }

  function dispatchSyntheticDrop(
    target: Element,
    filesData: Array<{ dataUrl: string; filename: string }>
  ): void {
    const dt = buildDataTransfer(filesData);
    for (const type of ['dragenter', 'dragover', 'drop'] as const) {
      const ev = new DragEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: dt,
      });
      target.dispatchEvent(ev);
    }
  }

  function dispatchSyntheticPaste(
    target: HTMLElement,
    filesData: Array<{ dataUrl: string; filename: string }>
  ): void {
    target.focus();
    const dt = buildDataTransfer(filesData);
    const ev = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: dt,
    });
    target.dispatchEvent(ev);
  }

  async function tryAttachViaDrop(
    promptBox: HTMLElement,
    filesData: Array<{ dataUrl: string; filename: string }>,
    beforeCount: number
  ): Promise<number> {
    const scope = getComposerAttachmentScope(promptBox);
    const mainEl = document.querySelector('main');
    const targets: Element[] = [promptBox];
    if (scope !== promptBox) targets.push(scope);
    if (mainEl && !targets.includes(mainEl)) targets.push(mainEl);

    for (const target of targets) {
      dispatchSyntheticDrop(target, filesData);
      const after = await waitForAttachmentCount(promptBox, beforeCount + filesData.length, 1400);
      if (after > beforeCount) {
        // If dropzone accepted 1 file at a time, drop remaining files sequentially
        let curr = after;
        for (let i = curr - beforeCount; i < filesData.length; i++) {
          dispatchSyntheticDrop(target, [filesData[i]]);
          curr = await waitForAttachmentCount(promptBox, curr + 1, 1400);
        }
        return curr;
      }
    }
    return beforeCount;
  }

  async function tryAttachViaPaste(
    promptBox: HTMLElement,
    filesData: Array<{ dataUrl: string; filename: string }>,
    beforeCount: number
  ): Promise<number> {
    dispatchSyntheticPaste(promptBox, filesData);
    const after = await waitForAttachmentCount(promptBox, beforeCount + filesData.length, 1500);
    if (after > beforeCount && after - beforeCount < filesData.length) {
      let curr = after;
      for (let i = curr - beforeCount; i < filesData.length; i++) {
        dispatchSyntheticPaste(promptBox, [filesData[i]]);
        curr = await waitForAttachmentCount(promptBox, curr + 1, 1400);
      }
      return curr;
    }
    return after;
  }

  async function tryAttachViaDomFileInput(
    promptBox: HTMLElement,
    selectors: SelectorConfig,
    filesData: Array<{ dataUrl: string; filename: string }>,
    beforeCount: number
  ): Promise<number> {
    const inputs = findFileInputsPrioritized(promptBox, selectors);
    for (const input of inputs) {
      if (filesData.length === 1 || input.multiple) {
        await uploadDataUrlsToInput(input, filesData);
        const after = await waitForAttachmentCount(
          promptBox,
          beforeCount + filesData.length,
          2200
        );
        if (after > beforeCount) return after;
      } else {
        let curr = beforeCount;
        for (const item of filesData) {
          await uploadDataUrlsToInput(input, [item]);
          curr = await waitForAttachmentCount(promptBox, curr + 1, 1800);
          if (curr === beforeCount) break;
        }
        if (curr > beforeCount) return curr;
      }
    }
    return beforeCount;
  }

  async function tryAttachViaButtonAndMainHook(
    promptBox: HTMLElement,
    selectors: SelectorConfig,
    filesData: Array<{ dataUrl: string; filename: string }>,
    beforeCount: number,
    postEvent: (ev: PortEvent) => void
  ): Promise<number> {
    const attachBtn = findAttachButton(promptBox, selectors);
    if (!attachBtn) return beforeCount;

    const prevVisible = new WeakSet<Element>(
      queryAllDeep(
        document,
        'button, [role="button"], [role="menuitem"], [role="option"]'
      ).filter((el) => isElementVisible(el))
    );

    const armRes = await sendBgMessage<{ ok: boolean; error?: string }>({
      type: 'BG_ARM_FILE_INPUT_HOOK',
      files: filesData,
    });
    if (armRes?.ok) {
      postEvent({
        type: 'LOG',
        level: 'info',
        message: '[Flow Tab] Đã bật MAIN-world File Hook, đang mở nút đính kèm (+)...',
      });
    }

    try {
      clickButtonFully(attachBtn);
      await sleep(500);

      let curr = countComposerAttachmentThumbs(promptBox);
      if (curr > beforeCount) {
        curr = await waitForAttachmentCount(promptBox, beforeCount + filesData.length, 2200);
      } else {
        let menuItem = findUploadMenuOption(prevVisible);
        if (!menuItem && findFileInputsPrioritized(promptBox, selectors).length === 0) {
          // Retry attachBtn with trusted click if DOM click was ignored
          const rect = attachBtn.getBoundingClientRect();
          await sendBgMessage({
            type: 'BG_TRUSTED_CLICK',
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          });
          await sleep(600);
          menuItem = findUploadMenuOption(prevVisible);
        }

        if (menuItem) {
          postEvent({
            type: 'LOG',
            level: 'info',
            message: `[Flow Tab] Bấm mục menu tải ảnh: "${(
              menuItem.innerText ||
              menuItem.getAttribute('aria-label') ||
              'Upload'
            ).trim()}"...`,
          });
          clickButtonFully(menuItem);
          await sleep(550);
          curr = countComposerAttachmentThumbs(promptBox);
          if (curr === beforeCount && isElementVisible(menuItem)) {
            const mRect = menuItem.getBoundingClientRect();
            await sendBgMessage({
              type: 'BG_TRUSTED_CLICK',
              x: mRect.left + mRect.width / 2,
              y: mRect.top + mRect.height / 2,
            });
            await sleep(600);
          }
          curr = await waitForAttachmentCount(promptBox, beforeCount + filesData.length, 2600);
        } else {
          // Maybe clicking '+' directly triggered a detached input via hook
          curr = await waitForAttachmentCount(promptBox, beforeCount + filesData.length, 1600);
        }

        // If clicking '+' / menu mounted a DOM <input type="file"> without calling .click(), feed it now
        if (curr === beforeCount) {
          curr = await tryAttachViaDomFileInput(promptBox, selectors, filesData, beforeCount);
        }
      }

      // If single-file hook injected only 1 of N files, repeat for remaining files
      if (curr > beforeCount && curr - beforeCount < filesData.length) {
        const remaining = filesData.slice(curr - beforeCount);
        for (const item of remaining) {
          await sendBgMessage({
            type: 'BG_ARM_FILE_INPUT_HOOK',
            files: [item],
          });
          const btn2 = findAttachButton(promptBox, selectors);
          if (!btn2) break;
          clickButtonFully(btn2);
          await sleep(450);
          const menu2 = findUploadMenuOption(prevVisible);
          if (menu2) {
            clickButtonFully(menu2);
            await sleep(450);
          }
          curr = await waitForAttachmentCount(promptBox, curr + 1, 2000);
        }
      }

      return curr;
    } finally {
      await sendBgMessage({ type: 'BG_DISARM_FILE_INPUT_HOOK' });
    }
  }

  async function uploadMediaFilesToComposerVerified(
    promptBox: HTMLElement | null,
    selectors: SelectorConfig,
    filesData: Array<{ dataUrl: string; filename: string }>,
    postEvent: (ev: PortEvent) => void,
    options?: { attachKey?: string; allowManualReuse?: boolean }
  ): Promise<VerifiedAttachResult> {
    if (!promptBox || filesData.length === 0) {
      return {
        ok: false,
        beforeCount: 0,
        afterCount: 0,
        addedCount: 0,
        expectedCount: filesData.length,
      };
    }

    // If user previously paused due to manual attachment and now already dragged images in, keep them!
    const existingCount = countComposerAttachmentThumbs(promptBox);
    if (
      options?.allowManualReuse &&
      options.attachKey &&
      lastPausedAttachKey === options.attachKey &&
      existingCount >= filesData.length
    ) {
      lastPausedAttachKey = null;
      postEvent({
        type: 'LOG',
        level: 'success',
        message: `[Flow Tab] Phát hiện đã có sẵn ${existingCount} ảnh bạn vừa gắn trên Flow, giữ nguyên để gửi lệnh!`,
      });
      await waitForAttachmentUploadIdle(promptBox, 10000);
      return {
        ok: true,
        strategy: 'manual-existing',
        beforeCount: 0,
        afterCount: existingCount,
        addedCount: existingCount,
        expectedCount: filesData.length,
      };
    }

    await clearComposerAttachments(promptBox, postEvent);
    const beforeCount = countComposerAttachmentThumbs(promptBox);

    // Tier 1: Simulated Drag & Drop
    postEvent({
      type: 'LOG',
      level: 'info',
      message: `[Flow Tab] Đang gắn ${filesData.length} ảnh (Tầng 1: Drag & Drop)...`,
    });
    let after = await tryAttachViaDrop(promptBox, filesData, beforeCount);
    if (after > beforeCount) {
      lastPausedAttachKey = null;
      return {
        ok: true,
        strategy: 'drag-and-drop',
        beforeCount,
        afterCount: after,
        addedCount: after - beforeCount,
        expectedCount: filesData.length,
      };
    }

    // Tier 2: Simulated Clipboard Paste
    postEvent({
      type: 'LOG',
      level: 'info',
      message: `[Flow Tab] Thử Tầng 2 (Clipboard Paste) cho ${filesData.length} ảnh...`,
    });
    after = await tryAttachViaPaste(promptBox, filesData, beforeCount);
    if (after > beforeCount) {
      lastPausedAttachKey = null;
      return {
        ok: true,
        strategy: 'clipboard-paste',
        beforeCount,
        afterCount: after,
        addedCount: after - beforeCount,
        expectedCount: filesData.length,
      };
    }

    // Tier 3: Existing DOM / Shadow DOM <input type="file">
    postEvent({
      type: 'LOG',
      level: 'info',
      message: '[Flow Tab] Thử Tầng 3 (DOM/Shadow input[type=file])...',
    });
    after = await tryAttachViaDomFileInput(promptBox, selectors, filesData, beforeCount);
    if (after > beforeCount) {
      lastPausedAttachKey = null;
      return {
        ok: true,
        strategy: 'dom-file-input',
        beforeCount,
        afterCount: after,
        addedCount: after - beforeCount,
        expectedCount: filesData.length,
      };
    }

    // Tier 4: Trusted Click '+' -> Upload menu + MAIN-world input.click() hook
    postEvent({
      type: 'LOG',
      level: 'info',
      message: '[Flow Tab] Thử Tầng 4 (Nút + / Menu Tải lên + MAIN-world Hook)...',
    });
    after = await tryAttachViaButtonAndMainHook(
      promptBox,
      selectors,
      filesData,
      beforeCount,
      postEvent
    );
    if (after > beforeCount) {
      lastPausedAttachKey = null;
      return {
        ok: true,
        strategy: 'attach-button-hook',
        beforeCount,
        afterCount: after,
        addedCount: after - beforeCount,
        expectedCount: filesData.length,
      };
    }

    return {
      ok: false,
      beforeCount,
      afterCount: after,
      addedCount: Math.max(0, after - beforeCount),
      expectedCount: filesData.length,
    };
  }

  function buildReferenceRoleHint(refs: ReferenceMediaPayload[]): string {
    if (refs.length === 0) return '';
    const charIndices: number[] = [];
    const prodIndices: number[] = [];
    refs.forEach((r, idx) => {
      if (r.role === 'character') charIndices.push(idx + 1);
      else if (r.role === 'product') prodIndices.push(idx + 1);
    });

    const parts: string[] = [];
    if (charIndices.length > 0) {
      const label = charIndices.map((n) => `Image ${n}`).join(' & ');
      parts.push(
        `${label} shows the EXACT human character/model — strictly preserve their identical face, facial features, hairstyle, age, and skin tone.`
      );
    }
    if (prodIndices.length > 0) {
      const label = prodIndices.map((n) => `Image ${n}`).join(' & ');
      parts.push(
        `${label} shows the EXACT product/object — strictly preserve its identical shape, colors, logo, packaging text, material, and realistic hand-held scale.`
      );
    }
    if (parts.length === 0) {
      return 'Keep the exact subject and visual details from the attached reference image(s) unchanged.';
    }
    return parts.join(' ');
  }

  async function selectAspectRatioIfVisible(
    selectors: SelectorConfig,
    aspectRatio: '16:9' | '9:16'
  ): Promise<void> {
    const ratioBtn = await findFirstVisible(selectors.aspectRatioButton, 1000);
    if (!ratioBtn) return;
    ratioBtn.click();
    await sleep(300);
    const ratioOpt = await findFirstVisible(
      aspectRatio === '9:16'
        ? selectors.aspect9x16Option
        : selectors.aspect16x9Option,
      1200
    );
    if (ratioOpt) {
      ratioOpt.click();
      await sleep(250);
    }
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

    await selectAspectRatioIfVisible(selectors, req.aspectRatio);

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

    const refsToUpload = req.referenceDataUrls.slice(0, 3);
    let uploadedRefs = false;
    if (refsToUpload.length > 0) {
      const attachKey = `img:${req.prompt.slice(0, 100)}`;
      const attachRes = await uploadMediaFilesToComposerVerified(
        promptBox,
        selectors,
        refsToUpload,
        postEvent,
        { attachKey, allowManualReuse: true }
      );
      if (!attachRes.ok) {
        lastPausedAttachKey = attachKey;
        const names = refsToUpload.map((r) => r.filename).join(', ');
        postEvent({
          type: 'PAUSE_FOR_USER',
          requestId: req.requestId,
          reason: `Chưa tự gắn được ảnh tham chiếu (${names}) vào ô nhập Google Flow sau 4 phương pháp. Đã tạm dừng để tránh đốt credit gửi prompt chữ suông — hãy kéo-thả ảnh trực tiếp vào ô Flow rồi bấm Tiếp tục (Resume), hoặc bấm "Thử gắn ảnh lên Flow" để kiểm tra.`,
        });
        return;
      }
      uploadedRefs = true;
      const names = refsToUpload.map((r) => r.filename).join(', ');
      postEvent({
        type: 'LOG',
        level: 'success',
        message: `[Flow Tab] Đã xác nhận gắn ${attachRes.addedCount}/${refsToUpload.length} ảnh (${names}) qua ${attachRes.strategy}.`,
      });
    }

    const roleHint = uploadedRefs ? buildReferenceRoleHint(refsToUpload) : '';
    const cleanReqPrompt = req.prompt
      .replace(/\b(?:tiktok|tik\s*tok|douyin)\b/gi, 'vertical short-form')
      .replace(/(^|\s)@[a-zA-Z0-9_.-]{2,}/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const noWatermarkSuffix = /no watermarks|zero watermarks/i.test(cleanReqPrompt)
      ? ''
      : ' Clean raw camera photo with strictly no watermarks, no social media logos, no @usernames, and no on-screen text overlays.';
    const promptWithHint = `${roleHint ? `${roleHint} ` : ''}${cleanReqPrompt}${noWatermarkSuffix}`;
    const finalPrompt = switchedTab
      ? promptWithHint
      : `Generate 1 single high-resolution ${req.aspectRatio} raw photograph immediately without asking follow-up questions or giving options. Use this exact scene description: ${promptWithHint}`;

    setPromptValue(promptBox, finalPrompt);
    await sleep(350);

    const prevUrls = snapshotMediaUrls(selectors.latestResultMedia);
    const initialSignals = countClarificationSignals();
    await submitPrompt(promptBox, selectors, postEvent, 'image');

    try {
      const rawSrc = await waitForResult(
        selectors,
        prevUrls,
        req.timeoutMs,
        'image',
        postEvent,
        req.requestId,
        promptBox,
        req.prompt,
        initialSignals
      );
      const newSrc = rawSrc.startsWith('/') ? new URL(rawSrc, location.href).href : rawSrc;
      if (newSrc.startsWith('http://') || newSrc.startsWith('https://')) {
        postEvent({
          type: 'DONE',
          requestId: req.requestId,
          mediaUrl: newSrc,
          mimeType: 'image/png',
        });
      } else {
        const { dataUrl, mimeType } = await fetchSrcAsDataUrl(newSrc);
        postEvent({ type: 'DONE', requestId: req.requestId, dataUrl, mimeType });
      }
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
    let ingredientsTabEl: HTMLElement | null = null;
    if (req.mode === 'ingredients_to_video') {
      ingredientsTabEl = await findFirstVisible(selectors.ingredientsTab, 1800);
      if (ingredientsTabEl) {
        ingredientsTabEl.click();
        await sleep(450);
      }
    } else if (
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

    await selectAspectRatioIfVisible(selectors, req.aspectRatio);

    const switchedTab = Boolean(videoTab || framesTab || ingredientsTabEl);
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

    let uploadedMedia = false;
    let roleHint = '';

    if (req.mode === 'ingredients_to_video') {
      const ingredients = req.referenceDataUrls.slice(0, 3);
      if (ingredients.length > 0) {
        const attachKey = `vid-ing:${req.prompt.slice(0, 100)}`;
        const attachRes = await uploadMediaFilesToComposerVerified(
          promptBox,
          selectors,
          ingredients,
          postEvent,
          { attachKey, allowManualReuse: true }
        );
        if (!attachRes.ok) {
          lastPausedAttachKey = attachKey;
          const names = ingredients.map((r) => r.filename).join(', ');
          postEvent({
            type: 'PAUSE_FOR_USER',
            requestId: req.requestId,
            reason: `Chưa tự gắn được ảnh thành phần Ingredients (${names}) vào Google Flow. Đã dừng để tránh tạo video sai nhân vật/sản phẩm — hãy kéo-thả ảnh vào ô Flow rồi bấm Tiếp tục (Resume).`,
          });
          return;
        }
        uploadedMedia = true;
        roleHint = buildReferenceRoleHint(ingredients);
        postEvent({
          type: 'LOG',
          level: 'success',
          message: `[Flow Tab] Đã xác nhận gắn ${attachRes.addedCount}/${ingredients.length} ảnh Ingredients qua ${attachRes.strategy}.`,
        });
      }
    } else {
      const framesToUpload: Array<{ dataUrl: string; filename: string }> = [];
      if (req.startFrameDataUrl) framesToUpload.push(req.startFrameDataUrl);
      if (req.mode === 'first_last_frame' && req.endFrameDataUrl) {
        framesToUpload.push(req.endFrameDataUrl);
      }

      if (framesToUpload.length > 0) {
        const attachKey = `vid-frame:${req.prompt.slice(0, 100)}`;
        const attachRes = await uploadMediaFilesToComposerVerified(
          promptBox,
          selectors,
          framesToUpload,
          postEvent,
          { attachKey, allowManualReuse: true }
        );
        if (!attachRes.ok) {
          lastPausedAttachKey = attachKey;
          const names = framesToUpload.map((r) => r.filename).join(', ');
          postEvent({
            type: 'PAUSE_FOR_USER',
            requestId: req.requestId,
            reason: `Chưa tự gắn được ảnh Keyframe (${names}) vào ô tạo Video trên Google Flow. Đã dừng để tránh Flow tạo video từ chữ bị lệch nhân vật/sản phẩm — hãy kéo-thả ảnh Keyframe vào tab Flow rồi bấm Tiếp tục (Resume).`,
          });
          return;
        }
        uploadedMedia = true;
        postEvent({
          type: 'LOG',
          level: 'success',
          message: `[Flow Tab] Đã xác nhận gắn ${attachRes.addedCount}/${framesToUpload.length} ảnh Keyframe qua ${attachRes.strategy}.`,
        });
      }
    }

    const cleanVidPrompt = req.prompt
      .replace(/\b(?:tiktok|tik\s*tok|douyin)\b/gi, 'vertical short-form')
      .replace(/(^|\s)@[a-zA-Z0-9_.-]{2,}/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const noWatermarkVidSuffix = /no watermarks|zero watermarks/i.test(cleanVidPrompt)
      ? ''
      : ' Clean raw camera footage with strictly no watermarks, no social media logos, and no @usernames.';
    const promptWithHint = `${roleHint ? `${roleHint} ` : ''}${cleanVidPrompt}${noWatermarkVidSuffix}`;
    const finalPrompt = switchedTab
      ? promptWithHint
      : uploadedMedia
        ? req.mode === 'ingredients_to_video'
          ? `Generate 1 single 8-second ${req.aspectRatio} raw video immediately using the attached character and product ingredient images without asking follow-up questions or giving options. Scene & motion: ${promptWithHint}`
          : `Generate 1 single 8-second ${req.aspectRatio} raw video immediately animating the attached frame without asking follow-up questions or giving options. Motion & action: ${promptWithHint}`
        : `Generate 1 single 8-second ${req.aspectRatio} raw video immediately without asking follow-up questions or giving options. Scene & motion: ${promptWithHint}`;

    setPromptValue(promptBox, finalPrompt);
    await sleep(350);

    const prevUrls = snapshotMediaUrls(selectors.latestResultMedia);
    const prevImgNodes = new WeakSet<Element>(queryAllDeep(document, 'img'));
    const initialSignals = countClarificationSignals();
    await submitPrompt(promptBox, selectors, postEvent, 'video');

    try {
      const rawSrc = await waitForResult(
        selectors,
        prevUrls,
        req.timeoutMs,
        'video',
        postEvent,
        req.requestId,
        promptBox,
        req.prompt,
        initialSignals,
        prevImgNodes
      );
      const newSrc = rawSrc.startsWith('/') ? new URL(rawSrc, location.href).href : rawSrc;
      if (newSrc.startsWith('http://') || newSrc.startsWith('https://')) {
        postEvent({
          type: 'DONE',
          requestId: req.requestId,
          mediaUrl: newSrc,
          mimeType: 'video/mp4',
        });
      } else {
        const { dataUrl, mimeType } = await fetchSrcAsDataUrl(newSrc);
        postEvent({ type: 'DONE', requestId: req.requestId, dataUrl, mimeType });
      }
      await sleep(200);
      dismissPreviewModalIfNeeded(promptBox);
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
    const nodes = queryAllDeep(
      document,
      'button, a, textarea, input, [role="button"], [role="tab"], [role="textbox"], [role="menuitem"], [role="option"], [contenteditable="true"]'
    );

    for (const el of nodes) {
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

  async function handleTestAttachFiles(
    filesData: Array<{ dataUrl: string; filename: string }>,
    selectors: SelectorConfig
  ): Promise<TestAttachmentResponse> {
    const logs: string[] = [];
    const postEvent = (ev: PortEvent) => {
      if (ev.type === 'LOG') logs.push(ev.message);
    };

    const promptBox = await ensurePromptBox(selectors, postEvent);
    if (!promptBox) {
      return {
        ok: false,
        beforeCount: 0,
        afterCount: 0,
        addedCount: 0,
        expectedCount: filesData.length,
        message:
          'Không tìm thấy ô nhập Prompt trên tab Flow. Hãy mở sẵn một Dự án trên flow.google.com rồi thử lại.',
        logs,
      };
    }

    const res = await uploadMediaFilesToComposerVerified(
      promptBox,
      selectors,
      filesData.slice(0, 3),
      postEvent
    );

    if (res.ok) {
      return {
        ok: true,
        strategy: res.strategy,
        beforeCount: res.beforeCount,
        afterCount: res.afterCount,
        addedCount: res.addedCount,
        expectedCount: res.expectedCount,
        message: `Thành công! Đã gắn ${res.addedCount}/${res.expectedCount} ảnh lên Google Flow qua "${res.strategy}". Bạn có thể kiểm tra ngay trên tab Flow.`,
        logs,
      };
    }

    const attachBtn = findAttachButton(promptBox, selectors);
    const fileInputsCount = findFileInputsPrioritized(promptBox, selectors).length;
    return {
      ok: false,
      beforeCount: res.beforeCount,
      afterCount: res.afterCount,
      addedCount: res.addedCount,
      expectedCount: res.expectedCount,
      message: `Chưa phát hiện thumbnail ảnh lên ô Flow sau 4 tầng thử (nút đính kèm: ${
        attachBtn ? 'có thấy' : 'chưa thấy'
      }, input[type=file]: ${fileInputsCount}). Hãy mở Cài đặt → Quét DOM để xem selector thực tế của nút đính kèm trên Flow.`,
      logs,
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
      if (msg.type === 'TEST_ATTACH_FILES' && Array.isArray(msg.files)) {
        void handleTestAttachFiles(
          msg.files as Array<{ dataUrl: string; filename: string }>,
          msg.selectors as SelectorConfig
        )
          .then(sendResponse)
          .catch((err) =>
            sendResponse({
              ok: false,
              beforeCount: 0,
              afterCount: 0,
              addedCount: 0,
              expectedCount: (msg.files as unknown[]).length,
              message: err instanceof Error ? err.message : String(err),
              logs: [],
            } satisfies TestAttachmentResponse)
          );
        return true;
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
