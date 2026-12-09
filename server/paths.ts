import fs from 'node:fs';
import path from 'node:path';

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const CHROME_PROFILE_DIR = path.join(DATA_DIR, 'chrome-profile');
export const SELECTORS_CONFIG_PATH = path.join(DATA_DIR, 'selectors.config.json');
export const GLOBAL_LOGS_DIR = path.join(DATA_DIR, 'logs');
export const WEB_DIST_DIR = path.join(ROOT_DIR, 'web', 'dist');

export function ensureBaseDirs(): void {
  for (const dir of [DATA_DIR, PROJECTS_DIR, CHROME_PROFILE_DIR, GLOBAL_LOGS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function getProjectDirs(projectId: string) {
  const base = path.join(PROJECTS_DIR, projectId);
  const dirs = {
    base,
    refs: path.join(base, 'assets', 'refs'),
    images: path.join(base, 'assets', 'images'),
    clips: path.join(base, 'assets', 'clips'),
    audio: path.join(base, 'assets', 'audio'),
    work: path.join(base, 'work'),
    logs: path.join(base, 'logs'),
    output: path.join(base, 'output'),
  };
  for (const d of Object.values(dirs)) {
    fs.mkdirSync(d, { recursive: true });
  }
  return dirs;
}

/**
 * Converts an absolute path inside data/projects/<projectId>/... into a URL path /media/<projectId>/...
 */
export function toMediaUrl(absPath: string | null): string | null {
  if (!absPath) return null;
  const rel = path.relative(PROJECTS_DIR, absPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return '/media/' + rel.split(path.sep).join('/');
}

/**
 * Converts an absolute path inside data/logs/... into a URL path /logs/...
 */
export function toLogUrl(absPath: string | null): string | null {
  if (!absPath) return null;
  const relGlobal = path.relative(GLOBAL_LOGS_DIR, absPath);
  if (!relGlobal.startsWith('..') && !path.isAbsolute(relGlobal)) {
    return '/logs/' + relGlobal.split(path.sep).join('/');
  }
  return toMediaUrl(absPath);
}
