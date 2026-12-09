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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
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

  return false;
});
