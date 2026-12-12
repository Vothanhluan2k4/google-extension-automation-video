import {
  assembleVideoBlob,
  blobToDataUrl,
  dataUrlToBlob,
  extractLastFrameBlob,
  generateMockImageBlob,
  generateMockVideoBlob,
} from '../shared/media-engine';
import {
  getMediaBlob,
  getProject,
  getScene,
  listScenes,
  loadSelectors,
  loadSettings,
  newId,
  saveMediaBlob,
  updateProject,
  updateScene,
} from '../shared/storage-db';
import type {
  FlowTabInfo,
  LogEntry,
  PortEvent,
  PortRequest,
  Project,
  ReferenceMediaPayload,
  RunStatusSnapshot,
  Scene,
  TestAttachmentResponse,
} from '../shared/types';

function inferFileExt(filename: string, mimeType: string): string {
  const m = filename.toLowerCase().match(/\.(png|jpe?g|webp|gif)$/);
  if (m) return m[1] === 'jpeg' ? 'jpg' : m[1];
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  return 'png';
}

async function resolveSceneReferenceMedia(
  project: Project,
  scene: Scene
): Promise<{
  payloads: ReferenceMediaPayload[];
  mockPreviews: Array<{ blob: Blob; label: string }>;
}> {
  const focus = scene.subjectFocus ?? 'both';
  const charIds = project.characterMediaIds ?? [];
  const prodIds = project.productMediaIds ?? [];

  type SelectedRef = { mediaId: string; role: 'character' | 'product'; idx: number };
  const selected: SelectedRef[] = [];

  if (focus === 'product') {
    prodIds.slice(0, 3).forEach((mediaId, idx) =>
      selected.push({ mediaId, role: 'product', idx: idx + 1 })
    );
  } else if (focus === 'character') {
    charIds.slice(0, 2).forEach((mediaId, idx) =>
      selected.push({ mediaId, role: 'character', idx: idx + 1 })
    );
  } else {
    // 'both': guarantee at least 1 character + 1 product before filling up to 3 total slots
    if (charIds.length > 0 && prodIds.length > 0) {
      selected.push({ mediaId: charIds[0], role: 'character', idx: 1 });
      selected.push({ mediaId: prodIds[0], role: 'product', idx: 1 });
      if (prodIds.length > 1) {
        selected.push({ mediaId: prodIds[1], role: 'product', idx: 2 });
      } else if (charIds.length > 1) {
        selected.push({ mediaId: charIds[1], role: 'character', idx: 2 });
      }
    } else if (charIds.length > 0) {
      charIds.slice(0, 2).forEach((mediaId, idx) =>
        selected.push({ mediaId, role: 'character', idx: idx + 1 })
      );
    } else if (prodIds.length > 0) {
      prodIds.slice(0, 3).forEach((mediaId, idx) =>
        selected.push({ mediaId, role: 'product', idx: idx + 1 })
      );
    }
  }

  const payloads: ReferenceMediaPayload[] = [];
  const mockPreviews: Array<{ blob: Blob; label: string }> = [];

  for (const item of selected) {
    const media = await getMediaBlob(item.mediaId);
    if (!media) continue;
    const ext = inferFileExt(media.filename, media.mimeType);
    mockPreviews.push({
      blob: media.blob,
      label: item.role === 'character' ? `NV #${item.idx}` : `SP #${item.idx}`,
    });
    if (project.provider === 'flow-tab') {
      payloads.push({
        dataUrl: await blobToDataUrl(media.blob),
        filename: `${item.role}_${item.idx}.${ext}`,
        role: item.role,
      });
    }
  }

  return { payloads, mockPreviews };
}

class PauseRequestedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PauseRequestedError';
  }
}

function combinePrompt(stylePrompt: string, scenePrompt: string): string {
  const s = stylePrompt.trim();
  const p = scenePrompt.trim();
  if (s && p) return `${s}. ${p}`;
  return p || s;
}

const EMPTY_FLOW_TAB: FlowTabInfo = {
  found: false,
  tabId: null,
  url: null,
  title: null,
  needsLogin: false,
};

export async function queryFlowTab(): Promise<FlowTabInfo> {
  if (
    typeof chrome === 'undefined' ||
    !chrome.runtime?.id ||
    !chrome.runtime?.sendMessage
  ) {
    return EMPTY_FLOW_TAB;
  }
  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'BG_GET_FLOW_TAB',
    })) as FlowTabInfo | undefined;
    return res ?? EMPTY_FLOW_TAB;
  } catch {
    return EMPTY_FLOW_TAB;
  }
}

export async function openOrFocusFlowTab(flowUrl?: string): Promise<FlowTabInfo> {
  if (
    typeof chrome === 'undefined' ||
    !chrome.runtime?.id ||
    !chrome.runtime?.sendMessage
  ) {
    return EMPTY_FLOW_TAB;
  }
  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'BG_OPEN_OR_FOCUS_FLOW',
      flowUrl,
    })) as FlowTabInfo | undefined;
    return res ?? EMPTY_FLOW_TAB;
  } catch {
    return EMPTY_FLOW_TAB;
  }
}

export async function testFlowImageAttachment(
  projectId?: string
): Promise<TestAttachmentResponse> {
  if (
    typeof chrome === 'undefined' ||
    !chrome.runtime?.id ||
    !chrome.runtime?.sendMessage
  ) {
    return {
      ok: false,
      beforeCount: 0,
      afterCount: 0,
      addedCount: 0,
      expectedCount: 0,
      message: 'Môi trường hiện tại không hỗ trợ Chrome Extension messaging.',
      logs: [],
    };
  }

  const selectors = await loadSelectors();
  let tab = await queryFlowTab();
  if (!tab.found || tab.tabId === null) {
    tab = await openOrFocusFlowTab(selectors.flowUrl);
  }
  if (!tab.found || tab.tabId === null) {
    return {
      ok: false,
      beforeCount: 0,
      afterCount: 0,
      addedCount: 0,
      expectedCount: 0,
      message: 'Không tìm thấy hoặc không mở được tab flow.google.com.',
      logs: [],
    };
  }
  if (tab.needsLogin) {
    return {
      ok: false,
      beforeCount: 0,
      afterCount: 0,
      addedCount: 0,
      expectedCount: 0,
      message: 'Tab Google Flow đang yêu cầu đăng nhập tài khoản Google.',
      logs: [],
    };
  }

  const ensureRes = (await chrome.runtime.sendMessage({
    type: 'BG_ENSURE_CONTENT_SCRIPT',
    tabId: tab.tabId,
  })) as { ok: boolean; error?: string } | undefined;
  if (!ensureRes?.ok) {
    return {
      ok: false,
      beforeCount: 0,
      afterCount: 0,
      addedCount: 0,
      expectedCount: 0,
      message: `Chưa kết nối được content script (${ensureRes?.error || 'unknown'}). Hãy F5 tab Flow.`,
      logs: [],
    };
  }

  const files: Array<{ dataUrl: string; filename: string }> = [];
  if (projectId) {
    const project = await getProject(projectId);
    if (project) {
      if (project.characterMediaIds[0]) {
        const m = await getMediaBlob(project.characterMediaIds[0]);
        if (m) {
          files.push({
            dataUrl: await blobToDataUrl(m.blob),
            filename: `character_1.${inferFileExt(m.filename, m.mimeType)}`,
          });
        }
      }
      if (project.productMediaIds[0]) {
        const m = await getMediaBlob(project.productMediaIds[0]);
        if (m) {
          files.push({
            dataUrl: await blobToDataUrl(m.blob),
            filename: `product_1.${inferFileExt(m.filename, m.mimeType)}`,
          });
        }
      }
    }
  }

  if (files.length === 0) {
    // Generate a tiny visible PNG sample if project has no uploaded photos yet
    const sampleBlob = await generateMockImageBlob(
      'FlowStudio Attachment Test',
      'test-attach',
      '9:16'
    );
    files.push({
      dataUrl: await blobToDataUrl(sampleBlob),
      filename: 'flowstudio_test.png',
    });
  }

  try {
    const res = (await chrome.tabs.sendMessage(tab.tabId, {
      type: 'TEST_ATTACH_FILES',
      files,
      selectors,
    })) as TestAttachmentResponse | undefined;
    if (!res) {
      return {
        ok: false,
        beforeCount: 0,
        afterCount: 0,
        addedCount: 0,
        expectedCount: files.length,
        message: 'Không nhận được phản hồi từ tab Flow.',
        logs: [],
      };
    }
    return res;
  } catch (err) {
    return {
      ok: false,
      beforeCount: 0,
      afterCount: 0,
      addedCount: 0,
      expectedCount: files.length,
      message: `Lỗi thử gắn ảnh: ${err instanceof Error ? err.message : String(err)}`,
      logs: [],
    };
  }
}

async function fetchMediaUrlAsBlob(
  url: string,
  fallbackMime: string,
  onLog: (level: LogEntry['level'], msg: string) => void
): Promise<Blob> {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = 'media-url';
  }

  const tryDirectFetch = async (): Promise<Blob | null> => {
    for (const creds of ['include', 'omit'] as const) {
      try {
        const res = await fetch(url, { credentials: creds });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob.size > 0) {
          return !blob.type && fallbackMime
            ? new Blob([blob], { type: fallbackMime })
            : blob;
        }
      } catch {
        // Try next credentials mode
      }
    }
    return null;
  };

  let blob = await tryDirectFetch();
  if (blob) return blob;

  // Brief retry once after 1s for transient CDN propagation
  await new Promise((r) => setTimeout(r, 1000));
  blob = await tryDirectFetch();
  if (blob) return blob;

  // Fallback to MV3 background Service Worker fetch
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    onLog('info', `Đang tải media dự phòng qua Service Worker (${host})...`);
    try {
      const bgRes = (await chrome.runtime.sendMessage({
        type: 'BG_FETCH_MEDIA_URL',
        url,
      })) as { ok: boolean; dataUrl?: string; error?: string } | undefined;
      if (bgRes?.ok && bgRes.dataUrl) {
        return await dataUrlToBlob(bgRes.dataUrl);
      }
      if (bgRes?.error) {
        throw new Error(bgRes.error);
      }
    } catch (err) {
      throw new Error(
        `Không tải được media từ ${host}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  throw new Error(`Không tải được media từ ${host} (Failed to fetch).`);
}

async function runOnFlowTab(
  request: PortRequest,
  onLog: (level: LogEntry['level'], msg: string) => void
): Promise<Blob> {
  const selectors = await loadSelectors();
  let tabInfo = await queryFlowTab();
  if (!tabInfo.found || tabInfo.tabId === null) {
    onLog('info', 'Chưa thấy tab Flow, đang tự mở https://flow.google.com/?pli=1 ...');
    tabInfo = await openOrFocusFlowTab(selectors.flowUrl);
  }
  if (!tabInfo.found || tabInfo.tabId === null) {
    throw new PauseRequestedError(
      'Không mở được tab Google Flow. Hãy bấm nút "Mở Flow" trên thanh trên cùng rồi bấm Tiếp tục.'
    );
  }
  if (tabInfo.needsLogin) {
    throw new PauseRequestedError(
      'Tab Flow đang yêu cầu đăng nhập tài khoản Google. Hãy đăng nhập xong rồi bấm Tiếp tục (Resume).'
    );
  }

  let ensureRes: { ok: boolean; error?: string } | undefined;
  try {
    ensureRes = (await chrome.runtime.sendMessage({
      type: 'BG_ENSURE_CONTENT_SCRIPT',
      tabId: tabInfo.tabId,
    })) as { ok: boolean; error?: string } | undefined;
  } catch (err) {
    throw new PauseRequestedError(
      `Không kết nối được service worker (${err instanceof Error ? err.message : String(err)}). Hãy tải lại extension rồi bấm Tiếp tục.`
    );
  }

  if (!ensureRes?.ok) {
    throw new PauseRequestedError(
      `Chưa kết nối được với tab Flow (${ensureRes?.error || 'content script'}). Hãy tải lại tab Flow rồi bấm Tiếp tục.`
    );
  }

  return new Promise<Blob>((resolve, reject) => {
    let port: chrome.runtime.Port;
    try {
      port = chrome.tabs.connect(tabInfo.tabId!, { name: 'flow-automation' });
    } catch (err) {
      reject(
        new PauseRequestedError(
          `Không thể mở kênh tới tab Flow (${err instanceof Error ? err.message : String(err)}). Hãy F5 tab Flow rồi bấm Tiếp tục.`
        )
      );
      return;
    }

    let settled = false;

    const cleanup = () => {
      try {
        port.disconnect();
      } catch {
        // Ignore
      }
    };

    port.onDisconnect.addListener(() => {
      const lastErr =
        typeof chrome !== 'undefined' ? chrome.runtime?.lastError?.message : undefined;
      if (!settled) {
        settled = true;
        if (lastErr) {
          onLog('warn', `Ngắt kết nối tab Flow: ${lastErr}`);
        }
        reject(
          new PauseRequestedError(
            'Mất kết nối với tab Google Flow (có thể tab đã tải lại hoặc đóng). Kiểm tra lại tab Flow rồi bấm Tiếp tục.'
          )
        );
      }
    });

    port.onMessage.addListener((ev: PortEvent) => {
      if (ev.type === 'LOG') {
        onLog(ev.level, ev.message);
        return;
      }
      if ('requestId' in ev && ev.requestId !== request.requestId) return;

      if (ev.type === 'DONE') {
        settled = true;
        cleanup();
        if (ev.mediaUrl) {
          void fetchMediaUrlAsBlob(ev.mediaUrl, ev.mimeType, onLog).then(
            resolve,
            reject
          );
        } else if (ev.dataUrl) {
          void dataUrlToBlob(ev.dataUrl).then(resolve, reject);
        } else {
          reject(new Error('Không nhận được dữ liệu media từ tab Flow.'));
        }
      } else if (ev.type === 'PAUSE_FOR_USER') {
        settled = true;
        cleanup();
        reject(new PauseRequestedError(ev.reason));
      } else if (ev.type === 'ERROR') {
        settled = true;
        cleanup();
        reject(new Error(ev.message));
      }
    });

    try {
      port.postMessage(request);
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(
          new PauseRequestedError(
            `Không gửi được lệnh sang tab Flow (${err instanceof Error ? err.message : String(err)}). Hãy F5 tab Flow rồi bấm Tiếp tục.`
          )
        );
      }
    }
  });
}

export interface OrchestratorCallbacks {
  onStatus: (status: RunStatusSnapshot) => void;
  onLog: (entry: LogEntry) => void;
  onSceneChanged: (scene: Scene) => void;
  onProjectChanged: (project: Project) => void;
  onAutoComplete?: (project: Project) => void;
}

export class ExtensionOrchestrator {
  private status: RunStatusSnapshot = {
    phase: 'IDLE',
    activeProjectId: null,
    activeSceneId: null,
    resumePhase: null,
    pauseReason: null,
    progress: null,
  };

  private pauseRequested = false;
  private cancelRequested = false;
  private callbacks: OrchestratorCallbacks;

  constructor(callbacks: OrchestratorCallbacks) {
    this.callbacks = callbacks;
  }

  getStatus(): RunStatusSnapshot {
    return { ...this.status };
  }

  private setStatus(patch: Partial<RunStatusSnapshot>): void {
    this.status = { ...this.status, ...patch };
    this.callbacks.onStatus({ ...this.status });
  }

  private log(level: LogEntry['level'], message: string): void {
    this.callbacks.onLog({
      id: newId(),
      timestamp: new Date().toISOString(),
      level,
      message,
    });
  }

  requestPause(): void {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS'
    ) {
      this.pauseRequested = true;
      this.log('warn', 'Sẽ tạm dừng sau khi hoàn tất cảnh hiện tại...');
    }
  }

  cancel(): void {
    if (this.status.phase === 'PAUSED_FOR_USER') {
      this.setStatus({
        phase: 'IDLE',
        activeProjectId: null,
        activeSceneId: null,
        resumePhase: null,
        pauseReason: null,
        progress: null,
      });
      this.log('info', 'Đã hủy trạng thái tạm dừng.');
      return;
    }
    if (this.status.phase !== 'IDLE') {
      this.cancelRequested = true;
      this.log('warn', 'Đang dừng tác vụ...');
    }
  }

  async resume(): Promise<void> {
    if (this.status.phase !== 'PAUSED_FOR_USER') return;
    const projectId = this.status.activeProjectId;
    const resumePhase = this.status.resumePhase;
    if (!projectId || !resumePhase) return;

    this.setStatus({ phase: 'IDLE', pauseReason: null });
    if (resumePhase === 'full-auto') {
      await this.runFullAuto(projectId);
    } else if (resumePhase === 'images') {
      await this.runImages(projectId);
    } else {
      await this.runVideos(projectId);
    }
  }

  async runFullAuto(
    projectId: string
  ): Promise<{ completed: boolean; project?: Project }> {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS' ||
      this.status.phase === 'ASSEMBLING'
    ) {
      throw new Error('Đang có tiến trình chạy, hãy đợi xong hoặc tạm dừng.');
    }

    const project = await getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');
    const initialScenes = await listScenes(projectId);
    if (initialScenes.length === 0) {
      throw new Error('Chưa có cảnh (scene) nào để chạy.');
    }

    this.log(
      'info',
      'Bắt đầu chạy tự động trọn bộ: Tạo Ảnh → Tạo Video → Ghép Video...'
    );

    const imgOutcome = await this.runImages(projectId, undefined, {
      fullAuto: true,
    });
    if (imgOutcome !== 'done') {
      return { completed: false };
    }

    const afterImages = await listScenes(projectId);
    const neededImages = afterImages.filter(
      (s, idx) =>
        s.mode !== 'text_to_video' &&
        s.mode !== 'ingredients_to_video' &&
        !(s.mode === 'chain_last_frame' && idx > 0)
    );
    const hasAnyReadyImage = neededImages.some((s) => Boolean(s.imageMediaId));
    if (neededImages.length > 0 && !hasAnyReadyImage) {
      const msg = 'Tất cả cảnh đều lỗi khi tạo ảnh, đã dừng quy trình tự động.';
      this.log('error', msg);
      throw new Error(msg);
    }

    const vidOutcome = await this.runVideos(projectId, undefined, {
      fullAuto: true,
    });
    if (vidOutcome !== 'done') {
      return { completed: false };
    }

    const afterVideos = await listScenes(projectId);
    const readyVideosCount = afterVideos.filter((s) => Boolean(s.videoMediaId)).length;
    if (readyVideosCount === 0) {
      const msg = 'Không có clip video nào được tạo thành công để ghép.';
      this.log('error', msg);
      throw new Error(msg);
    }
    if (readyVideosCount < afterVideos.length) {
      this.log(
        'warn',
        `Chỉ có ${readyVideosCount}/${afterVideos.length} cảnh có video; sẽ ghép các cảnh đã hoàn tất.`
      );
    }

    const updated = await this.runAssemble(projectId);
    this.log(
      'success',
      'Hoàn tất toàn bộ quy trình tự động! Video đã sẵn sàng tải xuống.'
    );
    this.callbacks.onAutoComplete?.(updated);
    return { completed: true, project: updated };
  }

  async runImages(
    projectId: string,
    sceneIds?: string[],
    opts?: { fullAuto?: boolean }
  ): Promise<'done' | 'paused' | 'cancelled'> {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS' ||
      this.status.phase === 'ASSEMBLING'
    ) {
      throw new Error('Đang có tiến trình chạy, hãy đợi xong hoặc tạm dừng.');
    }

    const project = await getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');

    this.pauseRequested = false;
    this.cancelRequested = false;
    const resumeTarget = opts?.fullAuto ? 'full-auto' : 'images';

    const allScenes = await listScenes(projectId);
    const targetSet = sceneIds ? new Set(sceneIds) : null;
    const queue = allScenes.filter((s, idx) => {
      if (targetSet) return targetSet.has(s.id);
      if (s.mode === 'text_to_video' || s.mode === 'ingredients_to_video') return false;
      if (s.mode === 'chain_last_frame' && idx > 0) return false;
      return !s.imageMediaId || s.status === 'PENDING' || s.status === 'FAILED';
    });

    if (queue.length === 0) {
      this.log('info', 'Tất cả ảnh keyframe cần thiết đã sẵn sàng.');
      return 'done';
    }

    this.setStatus({
      phase: 'RUNNING_IMAGES',
      activeProjectId: projectId,
      activeSceneId: null,
      resumePhase: resumeTarget,
      pauseReason: null,
      progress: { completed: 0, total: queue.length, currentLabel: 'Bắt đầu tạo ảnh' },
    });

    const settings = await loadSettings();
    const selectors = await loadSelectors();

    let completed = 0;
    for (const scene of queue) {
      if (this.cancelRequested) {
        this.log('warn', 'Đã dừng tạo ảnh.');
        this.setStatus({ phase: 'IDLE', activeProjectId: null, activeSceneId: null, resumePhase: null, progress: null });
        return 'cancelled';
      }
      if (this.pauseRequested) {
        this.setStatus({
          phase: 'PAUSED_FOR_USER',
          activeSceneId: scene.id,
          resumePhase: resumeTarget,
          pauseReason: 'Đã tạm dừng theo yêu cầu của bạn.',
        });
        return 'paused';
      }

      this.setStatus({
        activeSceneId: scene.id,
        progress: {
          completed,
          total: queue.length,
          currentLabel: `Đang tạo ảnh: ${scene.title}`,
        },
      });

      const genState = (await updateScene(scene.id, {
        status: 'IMAGE_GENERATING',
        errorMessage: null,
      }))!;
      this.callbacks.onSceneChanged(genState);

      try {
        const { payloads: refDataUrls, mockPreviews } = await resolveSceneReferenceMedia(
          project,
          scene
        );
        const prompt = combinePrompt(
          project.stylePrompt,
          scene.imagePrompt || scene.videoPrompt
        );
        const startBlob =
          project.provider === 'mock-local'
            ? await generateMockImageBlob(
                prompt,
                scene.id,
                project.aspectRatio,
                mockPreviews
              )
            : await runOnFlowTab(
                {
                  type: 'RUN_IMAGE',
                  requestId: newId(),
                  prompt,
                  aspectRatio: project.aspectRatio,
                  subjectFocus: scene.subjectFocus,
                  referenceDataUrls: refDataUrls,
                  selectors,
                  timeoutMs: settings.imageTimeoutMs,
                },
                (lvl, msg) => this.log(lvl, msg)
              );

        const startMedia = await saveMediaBlob(startBlob, `scene_${scene.id}_start.png`);

        let endMediaId = scene.endImageMediaId;
        if (scene.mode === 'first_last_frame' && scene.endImagePrompt.trim()) {
          const endPrompt = combinePrompt(project.stylePrompt, scene.endImagePrompt);
          const endBlob =
            project.provider === 'mock-local'
              ? await generateMockImageBlob(
                  endPrompt,
                  scene.id + '_end',
                  project.aspectRatio,
                  mockPreviews
                )
              : await runOnFlowTab(
                  {
                    type: 'RUN_IMAGE',
                    requestId: newId(),
                    prompt: endPrompt,
                    aspectRatio: project.aspectRatio,
                    subjectFocus: scene.subjectFocus,
                    referenceDataUrls: refDataUrls,
                    selectors,
                    timeoutMs: settings.imageTimeoutMs,
                  },
                  (lvl, msg) => this.log(lvl, msg)
                );
          const savedEnd = await saveMediaBlob(endBlob, `scene_${scene.id}_end.png`);
          endMediaId = savedEnd.id;
        }

        const ready = (await updateScene(scene.id, {
          status: 'IMAGE_READY',
          imageMediaId: startMedia.id,
          endImageMediaId: endMediaId,
          errorMessage: null,
        }))!;
        this.callbacks.onSceneChanged(ready);
        completed++;
        this.log('success', `Xong ảnh: ${scene.title}`);
      } catch (err) {
        if (err instanceof PauseRequestedError) {
          const paused = (await updateScene(scene.id, {
            status: 'PENDING',
            errorMessage: err.message,
          }))!;
          this.callbacks.onSceneChanged(paused);
          this.log('warn', err.message);
          this.setStatus({
            phase: 'PAUSED_FOR_USER',
            activeSceneId: scene.id,
            resumePhase: resumeTarget,
            pauseReason: err.message,
          });
          return 'paused';
        }
        const msg = err instanceof Error ? err.message : String(err);
        const failed = (await updateScene(scene.id, {
          status: 'FAILED',
          errorMessage: msg,
          retryCount: scene.retryCount + 1,
        }))!;
        this.callbacks.onSceneChanged(failed);
        this.log('error', `Lỗi ảnh "${scene.title}": ${msg}`);
      }
    }

    this.setStatus({
      phase: 'IDLE',
      activeProjectId: null,
      activeSceneId: null,
      resumePhase: null,
      progress: null,
    });
    this.log(
      'success',
      opts?.fullAuto
        ? `Hoàn tất tạo ảnh (${completed}/${queue.length}). Chuyển sang bước tạo video...`
        : `Hoàn tất tạo ảnh (${completed}/${queue.length}). Hãy duyệt ảnh trước khi bấm Tạo Video!`
    );
    return 'done';
  }

  async runVideos(
    projectId: string,
    sceneIds?: string[],
    opts?: { fullAuto?: boolean }
  ): Promise<'done' | 'paused' | 'cancelled'> {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS' ||
      this.status.phase === 'ASSEMBLING'
    ) {
      throw new Error('Đang có tiến trình chạy, hãy đợi xong hoặc tạm dừng.');
    }

    const project = await getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');

    this.pauseRequested = false;
    this.cancelRequested = false;
    const resumeTarget = opts?.fullAuto ? 'full-auto' : 'videos';

    const allScenes = await listScenes(projectId);
    const targetSet = sceneIds ? new Set(sceneIds) : null;
    const queue = allScenes.filter((s) => {
      if (targetSet) return targetSet.has(s.id);
      return !s.videoMediaId || s.status !== 'VIDEO_READY';
    });

    if (queue.length === 0) {
      this.log('info', 'Tất cả clip video đã sẵn sàng.');
      return 'done';
    }

    this.setStatus({
      phase: 'RUNNING_VIDEOS',
      activeProjectId: projectId,
      activeSceneId: null,
      resumePhase: resumeTarget,
      pauseReason: null,
      progress: { completed: 0, total: queue.length, currentLabel: 'Bắt đầu tạo video' },
    });

    const settings = await loadSettings();
    const selectors = await loadSelectors();

    let completed = 0;
    for (const scene of queue) {
      if (this.cancelRequested) {
        this.log('warn', 'Đã dừng tạo video.');
        this.setStatus({ phase: 'IDLE', activeProjectId: null, activeSceneId: null, resumePhase: null, progress: null });
        return 'cancelled';
      }
      if (this.pauseRequested) {
        this.setStatus({
          phase: 'PAUSED_FOR_USER',
          activeSceneId: scene.id,
          resumePhase: resumeTarget,
          pauseReason: 'Đã tạm dừng theo yêu cầu của bạn.',
        });
        return 'paused';
      }

      const latestOrdered = await listScenes(projectId);
      const currentIdx = latestOrdered.findIndex((s) => s.id === scene.id);
      let startImageMediaId = scene.imageMediaId;

      if (scene.mode === 'chain_last_frame' && currentIdx > 0) {
        const prev = latestOrdered[currentIdx - 1];
        const prevVideo = await getMediaBlob(prev.videoMediaId);
        if (!prevVideo) {
          const msg = `Chưa có video ở cảnh trước ("${prev.title}") để trích frame cuối.`;
          const failed = (await updateScene(scene.id, { status: 'FAILED', errorMessage: msg }))!;
          this.callbacks.onSceneChanged(failed);
          this.log('error', msg);
          continue;
        }

        this.log('info', `Đang trích frame cuối từ "${prev.title}" sang "${scene.title}"...`);
        const extractedPng = await extractLastFrameBlob(prevVideo.blob);
        const savedFrame = await saveMediaBlob(extractedPng, `scene_${scene.id}_chained.png`);
        startImageMediaId = savedFrame.id;
        const updatedWithFrame = (await updateScene(scene.id, {
          imageMediaId: savedFrame.id,
        }))!;
        this.callbacks.onSceneChanged(updatedWithFrame);
      }

      this.setStatus({
        activeSceneId: scene.id,
        progress: {
          completed,
          total: queue.length,
          currentLabel: `Đang tạo video: ${scene.title}`,
        },
      });

      const genState = (await updateScene(scene.id, {
        status: 'VIDEO_GENERATING',
        errorMessage: null,
      }))!;
      this.callbacks.onSceneChanged(genState);

      try {
        const { payloads: refDataUrls, mockPreviews } = await resolveSceneReferenceMedia(
          project,
          scene
        );
        const prompt = combinePrompt(
          project.stylePrompt,
          scene.videoPrompt || scene.imagePrompt
        );
        const startMedia = await getMediaBlob(startImageMediaId);
        const endMedia = await getMediaBlob(scene.endImageMediaId);

        let videoBlob: Blob;
        let ext: 'mp4' | 'webm' = 'mp4';

        if (project.provider === 'mock-local') {
          let mockFrameBlob = startMedia?.blob ?? null;
          if (!mockFrameBlob && mockPreviews.length > 0) {
            mockFrameBlob = await generateMockImageBlob(
              prompt,
              scene.id + '_ing',
              project.aspectRatio,
              mockPreviews
            );
          }
          const res = await generateMockVideoBlob({
            prompt,
            sceneId: scene.id,
            aspectRatio: project.aspectRatio,
            startFrameBlob: mockFrameBlob,
          });
          videoBlob = res.blob;
          ext = res.ext;
        } else {
          videoBlob = await runOnFlowTab(
            {
              type: 'RUN_VIDEO',
              requestId: newId(),
              mode: scene.mode,
              prompt,
              aspectRatio: project.aspectRatio,
              subjectFocus: scene.subjectFocus,
              startFrameDataUrl: startMedia
                ? {
                    dataUrl: await blobToDataUrl(startMedia.blob),
                    filename: startMedia.filename,
                  }
                : null,
              endFrameDataUrl: endMedia
                ? {
                    dataUrl: await blobToDataUrl(endMedia.blob),
                    filename: endMedia.filename,
                  }
                : null,
              referenceDataUrls: refDataUrls,
              selectors,
              timeoutMs: settings.videoTimeoutMs,
            },
            (lvl, msg) => this.log(lvl, msg)
          );
          ext = videoBlob.type.includes('webm') ? 'webm' : 'mp4';
        }

        const savedVideo = await saveMediaBlob(
          videoBlob,
          `scene_${scene.id}.${ext}`
        );
        const ready = (await updateScene(scene.id, {
          status: 'VIDEO_READY',
          videoMediaId: savedVideo.id,
          errorMessage: null,
        }))!;
        this.callbacks.onSceneChanged(ready);
        completed++;
        this.log('success', `Xong clip video: ${scene.title}`);
      } catch (err) {
        if (err instanceof PauseRequestedError) {
          const paused = (await updateScene(scene.id, {
            status: startImageMediaId ? 'IMAGE_READY' : 'PENDING',
            errorMessage: err.message,
          }))!;
          this.callbacks.onSceneChanged(paused);
          this.log('warn', err.message);
          this.setStatus({
            phase: 'PAUSED_FOR_USER',
            activeSceneId: scene.id,
            resumePhase: resumeTarget,
            pauseReason: err.message,
          });
          return 'paused';
        }
        const msg = err instanceof Error ? err.message : String(err);
        const failed = (await updateScene(scene.id, {
          status: 'FAILED',
          errorMessage: msg,
          retryCount: scene.retryCount + 1,
        }))!;
        this.callbacks.onSceneChanged(failed);
        this.log('error', `Lỗi video "${scene.title}": ${msg}`);
      }
    }

    this.setStatus({
      phase: 'IDLE',
      activeProjectId: null,
      activeSceneId: null,
      resumePhase: null,
      progress: null,
    });
    this.log(
      'success',
      opts?.fullAuto
        ? `Hoàn tất tạo video (${completed}/${queue.length}). Đang tự động ghép thành video hoàn chỉnh...`
        : `Hoàn tất tạo video (${completed}/${queue.length}). Bấm "Ghép Video" để xuất file hoàn chỉnh!`
    );
    return 'done';
  }

  async runAssemble(projectId: string): Promise<Project> {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS' ||
      this.status.phase === 'ASSEMBLING'
    ) {
      throw new Error('Đang có tiến trình chạy.');
    }

    const project = await getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');
    const scenes = await listScenes(projectId);

    this.setStatus({
      phase: 'ASSEMBLING',
      activeProjectId: projectId,
      activeSceneId: null,
      resumePhase: null,
      pauseReason: null,
      progress: {
        completed: 0,
        total: scenes.length,
        currentLabel: 'Đang ghép video hoàn chỉnh...',
      },
    });

    try {
      const result = await assembleVideoBlob(
        project,
        scenes,
        getMediaBlob,
        (lvl, msg) => this.log(lvl, msg)
      );
      const saved = await saveMediaBlob(
        result.blob,
        `${project.name.replace(/\s+/g, '_')}_final.${result.ext}`
      );
      const updated = (await updateProject(project.id, {
        finalVideoMediaId: saved.id,
        finalVideoExt: result.ext,
      }))!;
      this.callbacks.onProjectChanged(updated);
      this.setStatus({ phase: 'IDLE', activeProjectId: null, progress: null });
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log('error', `Lỗi ghép video: ${msg}`);
      this.setStatus({ phase: 'IDLE', activeProjectId: null, progress: null });
      throw err;
    }
  }
}
