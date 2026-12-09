import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { v4 as uuidv4 } from 'uuid';
import { DATA_DIR, ensureBaseDirs, getProjectDirs } from './paths';
import type {
  AppSettings,
  AspectRatio,
  Project,
  ProviderType,
  Scene,
  SceneMode,
  SceneStatus,
  TransitionType,
} from './types';

ensureBaseDirs();

const DB_PATH = path.join(DATA_DIR, 'app.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    aspectRatio TEXT NOT NULL DEFAULT '16:9',
    fps INTEGER NOT NULL DEFAULT 24,
    stylePrompt TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT 'flow-web',
    bgmPath TEXT,
    bgmVolume REAL NOT NULL DEFAULT 0.22,
    burnSubtitles INTEGER NOT NULL DEFAULT 0,
    referenceImages TEXT NOT NULL DEFAULT '[]',
    finalVideoPath TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scenes (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    orderIndex INTEGER NOT NULL,
    title TEXT NOT NULL,
    durationSec REAL NOT NULL DEFAULT 8,
    mode TEXT NOT NULL DEFAULT 'image_to_video',
    transition TEXT NOT NULL DEFAULT 'cut',
    transitionDurationSec REAL NOT NULL DEFAULT 0.5,
    imagePrompt TEXT NOT NULL DEFAULT '',
    endImagePrompt TEXT NOT NULL DEFAULT '',
    videoPrompt TEXT NOT NULL DEFAULT '',
    narration TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'PENDING',
    imagePath TEXT,
    endImagePath TEXT,
    videoPath TEXT,
    errorMessage TEXT,
    retryCount INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_scenes_project_order ON scenes(projectId, orderIndex);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export const DEFAULT_SETTINGS: AppSettings = {
  chromeExecutablePath: '',
  imageTimeoutMs: 180_000,
  videoTimeoutMs: 360_000,
  maxRetries: 2,
};

function mapProjectRow(row: Record<string, unknown>): Project {
  let refs: string[] = [];
  try {
    refs = JSON.parse(String(row.referenceImages ?? '[]'));
  } catch {
    refs = [];
  }
  return {
    id: String(row.id),
    name: String(row.name),
    aspectRatio: (row.aspectRatio === '9:16' ? '9:16' : '16:9') as AspectRatio,
    fps: Number(row.fps) === 30 ? 30 : 24,
    stylePrompt: String(row.stylePrompt ?? ''),
    provider: (row.provider === 'mock-local' ? 'mock-local' : 'flow-web') as ProviderType,
    bgmPath: row.bgmPath ? String(row.bgmPath) : null,
    bgmVolume: Number(row.bgmVolume ?? 0.22),
    burnSubtitles: Boolean(row.burnSubtitles),
    referenceImages: refs,
    finalVideoPath: row.finalVideoPath ? String(row.finalVideoPath) : null,
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

function mapSceneRow(row: Record<string, unknown>): Scene {
  return {
    id: String(row.id),
    projectId: String(row.projectId),
    orderIndex: Number(row.orderIndex),
    title: String(row.title),
    durationSec: Number(row.durationSec ?? 8),
    mode: String(row.mode ?? 'image_to_video') as SceneMode,
    transition: String(row.transition ?? 'cut') as TransitionType,
    transitionDurationSec: Number(row.transitionDurationSec ?? 0.5),
    imagePrompt: String(row.imagePrompt ?? ''),
    endImagePrompt: String(row.endImagePrompt ?? ''),
    videoPrompt: String(row.videoPrompt ?? ''),
    narration: String(row.narration ?? ''),
    status: String(row.status ?? 'PENDING') as SceneStatus,
    imagePath: row.imagePath ? String(row.imagePath) : null,
    endImagePath: row.endImagePath ? String(row.endImagePath) : null,
    videoPath: row.videoPath ? String(row.videoPath) : null,
    errorMessage: row.errorMessage ? String(row.errorMessage) : null,
    retryCount: Number(row.retryCount ?? 0),
    updatedAt: String(row.updatedAt),
  };
}

export function listProjects(): Project[] {
  const rows = db.prepare('SELECT * FROM projects ORDER BY updatedAt DESC').all();
  return rows.map(mapProjectRow);
}

export function getProject(id: string): Project | null {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  return row ? mapProjectRow(row) : null;
}

export function createProject(input: Partial<Project> & { name: string }): Project {
  const now = new Date().toISOString();
  const id = input.id ?? uuidv4();
  getProjectDirs(id);

  db.prepare(`
    INSERT INTO projects (
      id, name, aspectRatio, fps, stylePrompt, provider,
      bgmPath, bgmVolume, burnSubtitles, referenceImages, finalVideoPath,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name.trim() || 'Dự án Flow mới',
    input.aspectRatio ?? '16:9',
    input.fps ?? 24,
    input.stylePrompt ?? '',
    input.provider ?? 'flow-web',
    input.bgmPath ?? null,
    input.bgmVolume ?? 0.22,
    input.burnSubtitles ? 1 : 0,
    JSON.stringify(input.referenceImages ?? []),
    input.finalVideoPath ?? null,
    now,
    now
  );

  return getProject(id)!;
}

export function updateProject(id: string, patch: Partial<Project>): Project | null {
  const current = getProject(id);
  if (!current) return null;

  const next: Project = {
    ...current,
    ...patch,
    id: current.id,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(`
    UPDATE projects SET
      name = ?, aspectRatio = ?, fps = ?, stylePrompt = ?, provider = ?,
      bgmPath = ?, bgmVolume = ?, burnSubtitles = ?, referenceImages = ?,
      finalVideoPath = ?, updatedAt = ?
    WHERE id = ?
  `).run(
    next.name,
    next.aspectRatio,
    next.fps,
    next.stylePrompt,
    next.provider,
    next.bgmPath,
    next.bgmVolume,
    next.burnSubtitles ? 1 : 0,
    JSON.stringify(next.referenceImages),
    next.finalVideoPath,
    next.updatedAt,
    id
  );

  return getProject(id);
}

export function deleteProject(id: string): boolean {
  const result = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return result.changes > 0;
}

export function listScenes(projectId: string): Scene[] {
  const rows = db
    .prepare('SELECT * FROM scenes WHERE projectId = ? ORDER BY orderIndex ASC')
    .all(projectId);
  return rows.map(mapSceneRow);
}

export function getScene(id: string): Scene | null {
  const row = db.prepare('SELECT * FROM scenes WHERE id = ?').get(id);
  return row ? mapSceneRow(row) : null;
}

export function createScene(
  projectId: string,
  input: Partial<Omit<Scene, 'id' | 'projectId' | 'orderIndex' | 'updatedAt'>>
): Scene {
  const existing = listScenes(projectId);
  const nextOrder = existing.length > 0 ? Math.max(...existing.map((s) => s.orderIndex)) + 1 : 0;
  const id = uuidv4();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO scenes (
      id, projectId, orderIndex, title, durationSec, mode, transition,
      transitionDurationSec, imagePrompt, endImagePrompt, videoPrompt, narration,
      status, imagePath, endImagePath, videoPath, errorMessage, retryCount, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    projectId,
    nextOrder,
    input.title ?? `Scene ${nextOrder + 1}`,
    input.durationSec ?? 8,
    input.mode ?? 'image_to_video',
    input.transition ?? 'cut',
    input.transitionDurationSec ?? 0.5,
    input.imagePrompt ?? '',
    input.endImagePrompt ?? '',
    input.videoPrompt ?? '',
    input.narration ?? '',
    input.status ?? 'PENDING',
    input.imagePath ?? null,
    input.endImagePath ?? null,
    input.videoPath ?? null,
    input.errorMessage ?? null,
    input.retryCount ?? 0,
    now
  );

  return getScene(id)!;
}

export function updateScene(id: string, patch: Partial<Scene>): Scene | null {
  const current = getScene(id);
  if (!current) return null;

  const next: Scene = {
    ...current,
    ...patch,
    id: current.id,
    projectId: current.projectId,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(`
    UPDATE scenes SET
      orderIndex = ?, title = ?, durationSec = ?, mode = ?, transition = ?,
      transitionDurationSec = ?, imagePrompt = ?, endImagePrompt = ?,
      videoPrompt = ?, narration = ?, status = ?, imagePath = ?,
      endImagePath = ?, videoPath = ?, errorMessage = ?, retryCount = ?, updatedAt = ?
    WHERE id = ?
  `).run(
    next.orderIndex,
    next.title,
    next.durationSec,
    next.mode,
    next.transition,
    next.transitionDurationSec,
    next.imagePrompt,
    next.endImagePrompt,
    next.videoPrompt,
    next.narration,
    next.status,
    next.imagePath,
    next.endImagePath,
    next.videoPath,
    next.errorMessage,
    next.retryCount,
    next.updatedAt,
    id
  );

  return getScene(id);
}

export function deleteScene(id: string): boolean {
  const scene = getScene(id);
  if (!scene) return false;
  const result = db.prepare('DELETE FROM scenes WHERE id = ?').run(id);
  if (result.changes > 0) {
    const remaining = listScenes(scene.projectId);
    remaining.forEach((s, idx) => {
      if (s.orderIndex !== idx) {
        db.prepare('UPDATE scenes SET orderIndex = ? WHERE id = ?').run(idx, s.id);
      }
    });
    return true;
  }
  return false;
}

export function reorderScenes(projectId: string, sceneIds: string[]): Scene[] {
  const stmt = db.prepare(
    'UPDATE scenes SET orderIndex = ?, updatedAt = ? WHERE id = ? AND projectId = ?'
  );
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    sceneIds.forEach((sceneId, index) => {
      stmt.run(index, now, sceneId, projectId);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return listScenes(projectId);
}

export function getAppSettings(): AppSettings {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get('app_settings');
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(String(row.value)) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveAppSettings(patch: Partial<AppSettings>): AppSettings {
  const merged = { ...getAppSettings(), ...patch };
  db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run('app_settings', JSON.stringify(merged));
  return merged;
}

export function resetGeneratingStatusesOnBoot(): void {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE scenes
    SET status = CASE
      WHEN status = 'IMAGE_GENERATING' THEN 'PENDING'
      WHEN status = 'VIDEO_GENERATING' AND imagePath IS NOT NULL THEN 'IMAGE_READY'
      WHEN status = 'VIDEO_GENERATING' THEN 'PENDING'
      ELSE status
    END,
    updatedAt = ?
    WHERE status IN ('IMAGE_GENERATING', 'VIDEO_GENERATING')
  `).run(now);
}
