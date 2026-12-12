import { DEFAULT_SELECTORS } from './default-selectors';
import type {
  AppSettings,
  Project,
  Scene,
  SelectorConfig,
  StoredMedia,
  TikTokAdBrief,
} from './types';

export const DEFAULT_AD_BRIEF: TikTokAdBrief = {
  productName: '',
  productHighlights: '',
  ctaText: 'Bấm ngay giỏ hàng góc trái đang có ưu đãi!',
  adFormat: 'ugc-review',
  useOriginalProductForBroll: true,
};

const DB_NAME = 'flowstudio-ext-db';
const DB_VERSION = 1;

export const DEFAULT_SETTINGS: AppSettings = {
  imageTimeoutMs: 180_000,
  videoTimeoutMs: 360_000,
  maxRetries: 2,
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
};

const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
]);

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('scenes')) {
        const sceneStore = db.createObjectStore('scenes', { keyPath: 'id' });
        sceneStore.createIndex('by_project', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('media')) {
        db.createObjectStore('media', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export function newId(): string {
  return crypto.randomUUID();
}

function normalizeProject(raw: Partial<Project> & { id: string }): Project {
  const legacyRefs = Array.isArray(raw.referenceMediaIds) ? raw.referenceMediaIds : [];
  const characterMediaIds = Array.isArray(raw.characterMediaIds)
    ? raw.characterMediaIds
    : legacyRefs;
  const productMediaIds = Array.isArray(raw.productMediaIds) ? raw.productMediaIds : [];
  const mergedLegacyRefs = Array.from(new Set([...characterMediaIds, ...productMediaIds]));

  return {
    id: raw.id,
    name: raw.name?.trim() || 'Dự án Flow mới',
    aspectRatio: raw.aspectRatio === '9:16' ? '9:16' : '16:9',
    fps: raw.fps === 30 ? 30 : 24,
    stylePrompt: raw.stylePrompt ?? '',
    provider: raw.provider === 'mock-local' ? 'mock-local' : 'flow-tab',
    projectMode: raw.projectMode === 'tiktok-ad' ? 'tiktok-ad' : 'general',
    bgmMediaId: raw.bgmMediaId ?? null,
    bgmVolume: typeof raw.bgmVolume === 'number' ? raw.bgmVolume : 0.22,
    burnSubtitles: Boolean(raw.burnSubtitles),
    referenceMediaIds: mergedLegacyRefs,
    characterMediaIds,
    productMediaIds,
    referenceVideoMediaId: raw.referenceVideoMediaId ?? null,
    adBrief: {
      ...DEFAULT_AD_BRIEF,
      ...(raw.adBrief ?? {}),
    },
    finalVideoMediaId: raw.finalVideoMediaId ?? null,
    finalVideoExt: raw.finalVideoExt ?? null,
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  };
}

function normalizeScene(raw: Scene): Scene {
  return {
    ...raw,
    subjectFocus:
      raw.subjectFocus === 'character' || raw.subjectFocus === 'product'
        ? raw.subjectFocus
        : 'both',
    adBeat: raw.adBeat ?? null,
  };
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDb();
  const tx = db.transaction('projects', 'readonly');
  const all = (await idbReq(tx.objectStore('projects').getAll())) as Project[];
  return all
    .map((p) => normalizeProject(p))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(id: string): Promise<Project | null> {
  const db = await openDb();
  const tx = db.transaction('projects', 'readonly');
  const item = (await idbReq(tx.objectStore('projects').get(id))) as Project | undefined;
  return item ? normalizeProject(item) : null;
}

export async function createProject(
  input: Partial<Project> & { name: string }
): Promise<Project> {
  const now = new Date().toISOString();
  const project = normalizeProject({
    ...input,
    id: input.id ?? newId(),
    createdAt: now,
    updatedAt: now,
  });
  const db = await openDb();
  const tx = db.transaction('projects', 'readwrite');
  await idbReq(tx.objectStore('projects').put(project));
  return project;
}

export async function updateProject(
  id: string,
  patch: Partial<Project>
): Promise<Project | null> {
  const current = await getProject(id);
  if (!current) return null;
  const mergedChar =
    patch.characterMediaIds !== undefined
      ? patch.characterMediaIds
      : patch.referenceMediaIds !== undefined && patch.productMediaIds === undefined
        ? patch.referenceMediaIds
        : current.characterMediaIds;
  const mergedProd =
    patch.productMediaIds !== undefined ? patch.productMediaIds : current.productMediaIds;

  const next = normalizeProject({
    ...current,
    ...patch,
    characterMediaIds: mergedChar,
    productMediaIds: mergedProd,
    referenceMediaIds: Array.from(new Set([...mergedChar, ...mergedProd])),
    adBrief: patch.adBrief
      ? { ...current.adBrief, ...patch.adBrief }
      : current.adBrief,
    id: current.id,
    updatedAt: new Date().toISOString(),
  });
  const db = await openDb();
  const tx = db.transaction('projects', 'readwrite');
  await idbReq(tx.objectStore('projects').put(next));
  return next;
}

export async function deleteProject(id: string): Promise<void> {
  const project = await getProject(id);
  const scenes = await listScenes(id);
  const mediaToDelete = new Set<string>();
  if (project?.bgmMediaId) mediaToDelete.add(project.bgmMediaId);
  if (project?.finalVideoMediaId) mediaToDelete.add(project.finalVideoMediaId);
  if (project?.referenceVideoMediaId) mediaToDelete.add(project.referenceVideoMediaId);
  for (const r of project?.referenceMediaIds ?? []) mediaToDelete.add(r);
  for (const r of project?.characterMediaIds ?? []) mediaToDelete.add(r);
  for (const r of project?.productMediaIds ?? []) mediaToDelete.add(r);
  for (const s of scenes) {
    if (s.imageMediaId) mediaToDelete.add(s.imageMediaId);
    if (s.endImageMediaId) mediaToDelete.add(s.endImageMediaId);
    if (s.videoMediaId) mediaToDelete.add(s.videoMediaId);
  }

  const db = await openDb();
  const tx = db.transaction(['projects', 'scenes', 'media'], 'readwrite');
  tx.objectStore('projects').delete(id);
  for (const s of scenes) tx.objectStore('scenes').delete(s.id);
  for (const mId of mediaToDelete) tx.objectStore('media').delete(mId);

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Delete project failed'));
  });
}

export async function listScenes(projectId: string): Promise<Scene[]> {
  const db = await openDb();
  const tx = db.transaction('scenes', 'readonly');
  const idx = tx.objectStore('scenes').index('by_project');
  const rows = (await idbReq(idx.getAll(projectId))) as Scene[];
  return rows.map(normalizeScene).sort((a, b) => a.orderIndex - b.orderIndex);
}

export async function getScene(sceneId: string): Promise<Scene | null> {
  const db = await openDb();
  const tx = db.transaction('scenes', 'readonly');
  const item = (await idbReq(tx.objectStore('scenes').get(sceneId))) as Scene | undefined;
  return item ? normalizeScene(item) : null;
}

export async function createScene(
  projectId: string,
  input: Partial<Omit<Scene, 'id' | 'projectId' | 'orderIndex' | 'updatedAt'>>
): Promise<Scene> {
  const existing = await listScenes(projectId);
  const nextOrder =
    existing.length > 0 ? Math.max(...existing.map((s) => s.orderIndex)) + 1 : 0;
  const scene: Scene = normalizeScene({
    id: newId(),
    projectId,
    orderIndex: nextOrder,
    title: input.title ?? `Scene ${nextOrder + 1}`,
    durationSec: input.durationSec ?? 8,
    mode: input.mode ?? 'image_to_video',
    transition: input.transition ?? 'cut',
    transitionDurationSec: input.transitionDurationSec ?? 0.5,
    subjectFocus: input.subjectFocus ?? 'both',
    adBeat: input.adBeat ?? null,
    imagePrompt: input.imagePrompt ?? '',
    endImagePrompt: input.endImagePrompt ?? '',
    videoPrompt: input.videoPrompt ?? '',
    narration: input.narration ?? '',
    status: input.status ?? 'PENDING',
    imageMediaId: input.imageMediaId ?? null,
    endImageMediaId: input.endImageMediaId ?? null,
    videoMediaId: input.videoMediaId ?? null,
    errorMessage: input.errorMessage ?? null,
    retryCount: input.retryCount ?? 0,
    updatedAt: new Date().toISOString(),
  });

  const db = await openDb();
  const tx = db.transaction('scenes', 'readwrite');
  await idbReq(tx.objectStore('scenes').put(scene));
  return scene;
}

export async function updateScene(
  sceneId: string,
  patch: Partial<Scene>
): Promise<Scene | null> {
  const current = await getScene(sceneId);
  if (!current) return null;
  const next: Scene = {
    ...current,
    ...patch,
    id: current.id,
    projectId: current.projectId,
    updatedAt: new Date().toISOString(),
  };
  const db = await openDb();
  const tx = db.transaction('scenes', 'readwrite');
  await idbReq(tx.objectStore('scenes').put(next));
  return next;
}

export async function deleteScene(sceneId: string): Promise<void> {
  const target = await getScene(sceneId);
  if (!target) return;
  const db = await openDb();
  const tx = db.transaction(['scenes', 'media'], 'readwrite');
  tx.objectStore('scenes').delete(sceneId);
  if (target.imageMediaId) tx.objectStore('media').delete(target.imageMediaId);
  if (target.endImageMediaId) tx.objectStore('media').delete(target.endImageMediaId);
  if (target.videoMediaId) tx.objectStore('media').delete(target.videoMediaId);

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Delete scene failed'));
  });

  const remaining = await listScenes(target.projectId);
  await reorderScenes(
    target.projectId,
    remaining.map((s) => s.id)
  );
}

export async function reorderScenes(
  projectId: string,
  orderedIds: string[]
): Promise<Scene[]> {
  const scenes = await listScenes(projectId);
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const db = await openDb();
  const tx = db.transaction('scenes', 'readwrite');
  const store = tx.objectStore('scenes');
  const now = new Date().toISOString();

  orderedIds.forEach((id, idx) => {
    const s = byId.get(id);
    if (s) {
      store.put({ ...s, orderIndex: idx, updatedAt: now });
    }
  });

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Reorder scenes failed'));
  });

  return listScenes(projectId);
}

export async function saveMediaBlob(
  blob: Blob,
  filename: string,
  id?: string
): Promise<StoredMedia> {
  const media: StoredMedia = {
    id: id ?? newId(),
    blob,
    mimeType: blob.type || 'application/octet-stream',
    filename,
    createdAt: new Date().toISOString(),
  };
  const db = await openDb();
  const tx = db.transaction('media', 'readwrite');
  await idbReq(tx.objectStore('media').put(media));
  return media;
}

export async function getMediaBlob(id: string | null): Promise<StoredMedia | null> {
  if (!id) return null;
  const db = await openDb();
  const tx = db.transaction('media', 'readonly');
  const item = (await idbReq(tx.objectStore('media').get(id))) as
    | StoredMedia
    | undefined;
  return item ?? null;
}

export async function deleteMediaBlob(id: string | null): Promise<void> {
  if (!id) return;
  const db = await openDb();
  const tx = db.transaction('media', 'readwrite');
  await idbReq(tx.objectStore('media').delete(id));
}

export async function resetStuckStatuses(projectId: string): Promise<void> {
  const scenes = await listScenes(projectId);
  for (const s of scenes) {
    if (s.status === 'IMAGE_GENERATING') {
      await updateScene(s.id, { status: 'PENDING' });
    } else if (s.status === 'VIDEO_GENERATING') {
      await updateScene(s.id, {
        status: s.imageMediaId ? 'IMAGE_READY' : 'PENDING',
      });
    }
  }
}

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function loadSettings(): Promise<AppSettings> {
  let merged: AppSettings;
  if (hasChromeStorage()) {
    const data = await chrome.storage.local.get('appSettings');
    merged = { ...DEFAULT_SETTINGS, ...(data.appSettings as Partial<AppSettings>) };
  } else {
    const raw = localStorage.getItem('flowstudio_settings');
    merged = raw
      ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
      : { ...DEFAULT_SETTINGS };
  }
  if (!merged.geminiModel || DEPRECATED_GEMINI_MODELS.has(merged.geminiModel)) {
    merged = { ...merged, geminiModel: DEFAULT_SETTINGS.geminiModel };
  }
  return merged;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await loadSettings()), ...patch };
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ appSettings: next });
  } else {
    localStorage.setItem('flowstudio_settings', JSON.stringify(next));
  }
  return next;
}

const LEGACY_BROAD_SELECTORS = new Set([
  'button:has-text("Hình ảnh")',
  'button:has-text("Tạo ảnh")',
  'button:has-text("Create Image")',
  'button:has-text("Images")',
  'button:has-text("Tạo video")',
  'button:has-text("Create Video")',
  'button:has-text("Text to Video")',
  'button:has-text("Tạo")',
  'div:has-text("Generating")',
  'div:has-text("Đang tạo")',
]);

function sanitizeSelectorsConfig(raw?: Partial<SelectorConfig>): SelectorConfig {
  const merged: SelectorConfig = {
    ...DEFAULT_SELECTORS,
    ...(raw ?? {}),
  };

  const cleanList = (list: string[] | undefined, fallback: string[]): string[] => {
    const filtered = (list ?? fallback).filter((s) => !LEGACY_BROAD_SELECTORS.has(s));
    return filtered.length > 0 ? filtered : [...fallback];
  };

  merged.imageModeTab = cleanList(merged.imageModeTab, DEFAULT_SELECTORS.imageModeTab);
  merged.videoModeTab = cleanList(merged.videoModeTab, DEFAULT_SELECTORS.videoModeTab);
  merged.generateButton = cleanList(
    merged.generateButton,
    DEFAULT_SELECTORS.generateButton
  );
  merged.generatingIndicator = cleanList(
    merged.generatingIndicator,
    DEFAULT_SELECTORS.generatingIndicator
  );

  if (!merged.latestResultMedia?.includes('video')) {
    merged.latestResultMedia = Array.from(
      new Set([...DEFAULT_SELECTORS.latestResultMedia, ...(merged.latestResultMedia ?? [])])
    );
  }

  if (!merged.promptTextarea?.includes('textarea[placeholder*="Bạn muốn tạo gì" i]')) {
    merged.promptTextarea = Array.from(
      new Set([...DEFAULT_SELECTORS.promptTextarea, ...(merged.promptTextarea ?? [])])
    );
  }
  if (!merged.attachButton || merged.attachButton.length === 0) {
    merged.attachButton = [...(DEFAULT_SELECTORS.attachButton ?? [])];
  }

  return merged;
}

export async function loadSelectors(): Promise<SelectorConfig> {
  if (hasChromeStorage()) {
    const data = await chrome.storage.local.get('selectorsConfig');
    return sanitizeSelectorsConfig(data.selectorsConfig as Partial<SelectorConfig>);
  }
  const raw = localStorage.getItem('flowstudio_selectors');
  return sanitizeSelectorsConfig(
    raw ? (JSON.parse(raw) as Partial<SelectorConfig>) : undefined
  );
}

export async function saveSelectors(cfg: SelectorConfig): Promise<SelectorConfig> {
  const merged = { ...DEFAULT_SELECTORS, ...cfg };
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ selectorsConfig: merged });
  } else {
    localStorage.setItem('flowstudio_selectors', JSON.stringify(merged));
  }
  return merged;
}

export async function resetSelectors(): Promise<SelectorConfig> {
  return saveSelectors(structuredClone(DEFAULT_SELECTORS));
}
