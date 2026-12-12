import { DEFAULT_SELECTORS } from '../shared/default-selectors';
import type { FlowTabInfo } from '../shared/types';

function isAuthUrl(url: string | undefined): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('accounts.google.com') ||
    lower.includes('/signin') ||
    lower.includes('/challenge') ||
    lower.includes('servicelogin')
  );
}

function isFlowUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.includes('flow.google.com') || url.includes('labs.google');
}

async function setupSidePanelBehavior(): Promise<void> {
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void setupSidePanelBehavior();
});

void setupSidePanelBehavior();

async function findFlowTab(): Promise<FlowTabInfo> {
  const flowTabs = await chrome.tabs.query({
    url: ['https://flow.google.com/*', 'https://labs.google/*'],
  });
  const activeFlow = flowTabs.find((t) => t.active) ?? flowTabs[0];
  if (activeFlow && activeFlow.id !== undefined) {
    return {
      found: true,
      tabId: activeFlow.id,
      url: activeFlow.url ?? null,
      title: activeFlow.title ?? null,
      needsLogin: isAuthUrl(activeFlow.url),
    };
  }

  const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (
    currentTab &&
    currentTab.id !== undefined &&
    (isFlowUrl(currentTab.url) || isAuthUrl(currentTab.url))
  ) {
    return {
      found: true,
      tabId: currentTab.id,
      url: currentTab.url ?? null,
      title: currentTab.title ?? null,
      needsLogin: isAuthUrl(currentTab.url),
    };
  }

  return {
    found: false,
    tabId: null,
    url: null,
    title: null,
    needsLogin: false,
  };
}

async function ensureContentScript(tabId: number): Promise<void> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, {
      type: 'PING_FLOW_CONTENT',
    })) as { ok?: boolean } | undefined;
    if (res?.ok) return;
  } catch {
    // Content script not yet injected on this tab
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
}

async function openOrFocusFlowTab(flowUrl?: string): Promise<FlowTabInfo> {
  const existing = await findFlowTab();
  if (existing.found && existing.tabId !== null) {
    const tab = await chrome.tabs.update(existing.tabId, { active: true });
    if (tab?.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    if (!existing.needsLogin) {
      await ensureContentScript(existing.tabId).catch(() => {});
    }
    return findFlowTab();
  }

  const targetUrl = flowUrl || DEFAULT_SELECTORS.flowUrl;
  const created = await chrome.tabs.create({ url: targetUrl, active: true });
  if (created.id !== undefined) {
    await new Promise<void>((resolve) => {
      const listener = (
        updatedId: number,
        info: { status?: string }
      ) => {
        if (updatedId === created.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }, 10_000);
    });
    const refreshed = await chrome.tabs.get(created.id);
    if (!isAuthUrl(refreshed.url)) {
      await ensureContentScript(created.id).catch(() => {});
    }
  }
  return findFlowTab();
}

async function dispatchTrustedClick(
  tabId: number,
  x: number,
  y: number
): Promise<{ ok: boolean; error?: string }> {
  const target = { tabId };
  const px = Math.round(x);
  const py = Math.round(y);
  try {
    await chrome.debugger.attach(target, '1.3');
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: px,
      y: py,
      button: 'none',
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
      buttons: 1,
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
      buttons: 0,
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

async function dispatchTrustedEnter(
  tabId: number,
  x?: number,
  y?: number
): Promise<{ ok: boolean; error?: string }> {
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, '1.3');
    if (typeof x === 'number' && typeof y === 'number') {
      const px = Math.round(x);
      const py = Math.round(y);
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: px,
        y: py,
        button: 'left',
        clickCount: 1,
        buttons: 1,
      });
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: px,
        y: py,
        button: 'left',
        clickCount: 1,
        buttons: 0,
      });
      await new Promise((r) => setTimeout(r, 80));
    }
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'char',
      text: '\r',
      unmodifiedText: '\r',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

async function armFileInputHook(
  tabId: number,
  files: Array<{ dataUrl: string; filename: string }>
): Promise<{ ok: boolean; error?: string }> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [files],
      func: (filesPayload: Array<{ dataUrl: string; filename: string }>) => {
        const w = window as unknown as {
          __FLOW_ORIG_INPUT_CLICK__?: typeof HTMLInputElement.prototype.click;
          __FLOW_ORIG_INPUT_PICKER__?: (() => void) | undefined;
          __FLOW_HOOK_TIMER__?: number;
          __FLOW_HOOK_DISARM__?: () => void;
          __FLOW_HOOK_INJECTED_COUNT__?: number;
        };

        if (typeof w.__FLOW_HOOK_DISARM__ === 'function') {
          w.__FLOW_HOOK_DISARM__();
        }

        const origClick =
          w.__FLOW_ORIG_INPUT_CLICK__ ?? HTMLInputElement.prototype.click;
        const origPicker =
          w.__FLOW_ORIG_INPUT_PICKER__ ??
          (HTMLInputElement.prototype as unknown as { showPicker?: () => void })
            .showPicker;
        w.__FLOW_ORIG_INPUT_CLICK__ = origClick;
        w.__FLOW_ORIG_INPUT_PICKER__ = origPicker;
        w.__FLOW_HOOK_INJECTED_COUNT__ = 0;

        const remaining = [...filesPayload];

        const disarm = () => {
          if (w.__FLOW_HOOK_TIMER__) {
            clearTimeout(w.__FLOW_HOOK_TIMER__);
            w.__FLOW_HOOK_TIMER__ = undefined;
          }
          if (w.__FLOW_ORIG_INPUT_CLICK__) {
            HTMLInputElement.prototype.click = w.__FLOW_ORIG_INPUT_CLICK__;
          }
          if (w.__FLOW_ORIG_INPUT_PICKER__) {
            (
              HTMLInputElement.prototype as unknown as { showPicker?: () => void }
            ).showPicker = w.__FLOW_ORIG_INPUT_PICKER__;
          }
          w.__FLOW_HOOK_DISARM__ = undefined;
        };
        w.__FLOW_HOOK_DISARM__ = disarm;

        const dataUrlToFile = (dataUrl: string, filename: string): File => {
          const comma = dataUrl.indexOf(',');
          const meta = comma >= 0 ? dataUrl.slice(0, comma) : '';
          const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
          const mimeMatch = meta.match(/data:([^;]+)/i);
          const mime = mimeMatch ? mimeMatch[1] : 'image/png';
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new File([bytes], filename, { type: mime });
        };

        const injectIntoInput = (input: HTMLInputElement) => {
          const toInject = input.multiple
            ? remaining.splice(0)
            : remaining.splice(0, 1);
          if (toInject.length === 0) return;

          const dt = new DataTransfer();
          for (const item of toInject) {
            dt.items.add(dataUrlToFile(item.dataUrl, item.filename));
          }
          const filesSetter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            'files'
          )?.set;
          if (filesSetter) {
            filesSetter.call(input, dt.files);
          } else {
            input.files = dt.files;
          }
          const tracker = (
            input as unknown as {
              _valueTracker?: { setValue?: (v: string) => void };
            }
          )._valueTracker;
          if (tracker && typeof tracker.setValue === 'function') {
            tracker.setValue('');
          }
          input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          w.__FLOW_HOOK_INJECTED_COUNT__ =
            (w.__FLOW_HOOK_INJECTED_COUNT__ ?? 0) + toInject.length;

          if (remaining.length === 0) {
            disarm();
          }
        };

        HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
          if (this && this.type === 'file' && remaining.length > 0) {
            injectIntoInput(this);
            return;
          }
          return origClick.apply(this);
        };

        if (origPicker) {
          (
            HTMLInputElement.prototype as unknown as { showPicker?: () => void }
          ).showPicker = function (this: HTMLInputElement) {
            if (this && this.type === 'file' && remaining.length > 0) {
              injectIntoInput(this);
              return;
            }
            return origPicker.apply(this);
          };
        }

        w.__FLOW_HOOK_TIMER__ = window.setTimeout(disarm, 10000);
      },
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function disarmFileInputHook(
  tabId: number
): Promise<{ ok: boolean; injectedCount: number }> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        const w = window as unknown as {
          __FLOW_HOOK_DISARM__?: () => void;
          __FLOW_HOOK_INJECTED_COUNT__?: number;
        };
        const count = w.__FLOW_HOOK_INJECTED_COUNT__ ?? 0;
        if (typeof w.__FLOW_HOOK_DISARM__ === 'function') {
          w.__FLOW_HOOK_DISARM__();
        }
        return count;
      },
    });
    const injectedCount = Number(results?.[0]?.result ?? 0);
    return { ok: true, injectedCount };
  } catch {
    return { ok: false, injectedCount: 0 };
  }
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function fetchMediaUrlInBackground(
  url: string
): Promise<{ ok: boolean; dataUrl?: string; mimeType?: string; error?: string }> {
  try {
    let res = await fetch(url, { credentials: 'include' }).catch(() => null);
    if (!res || !res.ok) {
      res = await fetch(url, { credentials: 'omit' });
    }
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const mimeType = res.headers.get('content-type') || 'application/octet-stream';
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) {
      return { ok: false, error: 'Empty response (0 bytes)' };
    }
    const base64 = arrayBufferToBase64(buf);
    return {
      ok: true,
      dataUrl: `data:${mimeType};base64,${base64}`,
      mimeType,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'BG_GET_FLOW_TAB') {
    void findFlowTab()
      .then(sendResponse)
      .catch(() =>
        sendResponse({
          found: false,
          tabId: null,
          url: null,
          title: null,
          needsLogin: false,
        })
      );
    return true;
  }

  if (msg.type === 'BG_OPEN_OR_FOCUS_FLOW') {
    void openOrFocusFlowTab(msg.flowUrl)
      .then(sendResponse)
      .catch(() =>
        sendResponse({
          found: false,
          tabId: null,
          url: null,
          title: null,
          needsLogin: false,
        })
      );
    return true;
  }

  if (msg.type === 'BG_ENSURE_CONTENT_SCRIPT' && typeof msg.tabId === 'number') {
    void ensureContentScript(msg.tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    return true;
  }

  if (msg.type === 'BG_TRUSTED_CLICK') {
    const tabId = sender.tab?.id ?? msg.tabId;
    if (
      typeof tabId !== 'number' ||
      typeof msg.x !== 'number' ||
      typeof msg.y !== 'number'
    ) {
      sendResponse({ ok: false, error: 'Missing tabId or coordinates' });
      return false;
    }
    void dispatchTrustedClick(tabId, msg.x, msg.y).then(sendResponse);
    return true;
  }

  if (msg.type === 'BG_TRUSTED_ENTER') {
    const tabId = sender.tab?.id ?? msg.tabId;
    if (typeof tabId !== 'number') {
      sendResponse({ ok: false, error: 'Missing tabId' });
      return false;
    }
    void dispatchTrustedEnter(tabId, msg.x, msg.y).then(sendResponse);
    return true;
  }

  if (msg.type === 'BG_FETCH_MEDIA_URL' && typeof msg.url === 'string') {
    void fetchMediaUrlInBackground(msg.url).then(sendResponse);
    return true;
  }

  if (msg.type === 'BG_ARM_FILE_INPUT_HOOK' && Array.isArray(msg.files)) {
    const tabId = sender.tab?.id ?? msg.tabId;
    if (typeof tabId !== 'number') {
      sendResponse({ ok: false, error: 'Missing tabId' });
      return false;
    }
    void armFileInputHook(
      tabId,
      msg.files as Array<{ dataUrl: string; filename: string }>
    ).then(sendResponse);
    return true;
  }

  if (msg.type === 'BG_DISARM_FILE_INPUT_HOOK') {
    const tabId = sender.tab?.id ?? msg.tabId;
    if (typeof tabId !== 'number') {
      sendResponse({ ok: false, injectedCount: 0 });
      return false;
    }
    void disarmFileInputHook(tabId).then(sendResponse);
    return true;
  }

  return false;
});
