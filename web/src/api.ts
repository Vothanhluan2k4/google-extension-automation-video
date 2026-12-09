import type {
  AppSettings,
  BrowserStatus,
  InspectResult,
  LogEntry,
  Project,
  RunStatusSnapshot,
  Scene,
  SceneMode,
  SelectorConfig,
  TransitionType,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  listProjects: () => request<Project[]>('/api/projects'),
  createProject: (body: Partial<Project>) =>
    request<Project>('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getProject: (id: string) => request<Project>(`/api/projects/${id}`),
  updateProject: (id: string, patch: Partial<Project>) =>
    request<Project>(`/api/projects/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  uploadReferences: async (projectId: string, files: FileList) => {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append('files', f);
    return request<Project>(`/api/projects/${projectId}/references`, {
      method: 'POST',
      body: fd,
    });
  },
  removeReference: (projectId: string, filePath: string) =>
    request<Project>(`/api/projects/${projectId}/references`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath }),
    }),

  uploadBgm: async (projectId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<Project>(`/api/projects/${projectId}/bgm`, {
      method: 'POST',
      body: fd,
    });
  },
  removeBgm: (projectId: string) =>
    request<Project>(`/api/projects/${projectId}/bgm`, { method: 'DELETE' }),

  addScene: (projectId: string, body?: Partial<Scene>) =>
    request<Scene>(`/api/projects/${projectId}/scenes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  importScenes: (
    projectId: string,
    payload: {
      scriptText: string;
      defaultMode: SceneMode;
      defaultDurationSec: number;
      defaultTransition: TransitionType;
      replaceExisting: boolean;
    }
  ) =>
    request<{ importedCount: number; scenes: Scene[] }>(
      `/api/projects/${projectId}/scenes/import`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  updateScene: (sceneId: string, patch: Partial<Scene>) =>
    request<Scene>(`/api/scenes/${sceneId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteScene: (sceneId: string) =>
    request<{ ok: boolean }>(`/api/scenes/${sceneId}`, { method: 'DELETE' }),
  reorderScenes: (projectId: string, sceneIds: string[]) =>
    request<Scene[]>(`/api/projects/${projectId}/scenes/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sceneIds }),
    }),
  uploadSceneImage: async (sceneId: string, file: File, slot: 'start' | 'end' = 'start') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('slot', slot);
    return request<Scene>(`/api/scenes/${sceneId}/image`, {
      method: 'POST',
      body: fd,
    });
  },

  runImages: (projectId: string, sceneIds?: string[]) =>
    request<RunStatusSnapshot>(`/api/projects/${projectId}/run/images`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sceneIds ? { sceneIds } : {}),
    }),
  runVideos: (projectId: string, sceneIds?: string[]) =>
    request<RunStatusSnapshot>(`/api/projects/${projectId}/run/videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sceneIds ? { sceneIds } : {}),
    }),
  assembleVideo: (projectId: string) =>
    request<Project>(`/api/projects/${projectId}/run/assemble`, {
      method: 'POST',
    }),
  regenerateScene: (sceneId: string, target: 'image' | 'video') =>
    request<Scene>(`/api/scenes/${sceneId}/regenerate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    }),
  pauseRun: () =>
    request<RunStatusSnapshot>('/api/run/pause', { method: 'POST' }),
  resumeRun: () =>
    request<RunStatusSnapshot>('/api/run/resume', { method: 'POST' }),
  cancelRun: () =>
    request<RunStatusSnapshot>('/api/run/cancel', { method: 'POST' }),

  getBrowserStatus: () => request<BrowserStatus>('/api/browser/status'),
  openBrowser: () => request<BrowserStatus>('/api/browser/open', { method: 'POST' }),
  closeBrowser: () => request<BrowserStatus>('/api/browser/close', { method: 'POST' }),
  inspectBrowser: () => request<InspectResult>('/api/browser/inspect', { method: 'POST' }),

  getSettings: () => request<AppSettings>('/api/settings'),
  saveSettings: (s: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(s),
    }),
  getSelectors: () => request<SelectorConfig>('/api/selectors'),
  saveSelectors: (cfg: SelectorConfig) =>
    request<SelectorConfig>('/api/selectors', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  resetSelectors: () =>
    request<SelectorConfig>('/api/selectors/reset', { method: 'POST' }),
};

export function subscribeEvents(handlers: {
  onInit: (payload: {
    runStatus: RunStatusSnapshot;
    browserStatus: BrowserStatus;
    logs: LogEntry[];
  }) => void;
  onLog: (entry: LogEntry) => void;
  onSceneUpdated: (scene: Scene) => void;
  onProjectUpdated: (project: Project) => void;
  onRunStatus: (status: RunStatusSnapshot) => void;
  onBrowserStatus: (status: BrowserStatus) => void;
}): () => void {
  const es = new EventSource('/api/events');

  es.addEventListener('init', (e) => {
    handlers.onInit(JSON.parse((e as MessageEvent).data));
  });
  es.addEventListener('log', (e) => {
    handlers.onLog(JSON.parse((e as MessageEvent).data));
  });
  es.addEventListener('scene_updated', (e) => {
    handlers.onSceneUpdated(JSON.parse((e as MessageEvent).data));
  });
  es.addEventListener('project_updated', (e) => {
    handlers.onProjectUpdated(JSON.parse((e as MessageEvent).data));
  });
  es.addEventListener('run_status', (e) => {
    handlers.onRunStatus(JSON.parse((e as MessageEvent).data));
  });
  es.addEventListener('browser_status', (e) => {
    handlers.onBrowserStatus(JSON.parse((e as MessageEvent).data));
  });

  return () => es.close();
}
