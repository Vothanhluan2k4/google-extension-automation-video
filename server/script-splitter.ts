import type { SceneMode, TransitionType } from './types';

export interface ImportedSceneDraft {
  title: string;
  durationSec: number;
  mode: SceneMode;
  transition: TransitionType;
  transitionDurationSec: number;
  imagePrompt: string;
  endImagePrompt: string;
  videoPrompt: string;
  narration: string;
}

const VALID_MODES = new Set<SceneMode>([
  'image_to_video',
  'chain_last_frame',
  'first_last_frame',
  'text_to_video',
]);

const VALID_TRANSITIONS = new Set<TransitionType>(['cut', 'fade', 'dissolve']);

function sanitizeMode(raw: unknown, fallback: SceneMode): SceneMode {
  if (typeof raw === 'string' && VALID_MODES.has(raw as SceneMode)) {
    return raw as SceneMode;
  }
  return fallback;
}

function sanitizeTransition(raw: unknown, fallback: TransitionType): TransitionType {
  if (typeof raw === 'string' && VALID_TRANSITIONS.has(raw as TransitionType)) {
    return raw as TransitionType;
  }
  return fallback;
}

function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function splitScriptToScenes(
  rawInput: string,
  options?: {
    defaultMode?: SceneMode;
    defaultDurationSec?: number;
    defaultTransition?: TransitionType;
  }
): ImportedSceneDraft[] {
  const defaultMode = options?.defaultMode ?? 'image_to_video';
  const defaultDuration = options?.defaultDurationSec ?? 8;
  const defaultTransition = options?.defaultTransition ?? 'cut';
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  // 1. Try JSON array
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as Array<Record<string, unknown>>;
      if (Array.isArray(parsed)) {
        return parsed.map((item, idx) => ({
          title: String(item.title || `Scene ${idx + 1}`),
          durationSec: Number(item.durationSec || defaultDuration),
          mode: sanitizeMode(item.mode, idx === 0 && defaultMode === 'chain_last_frame' ? 'image_to_video' : defaultMode),
          transition: sanitizeTransition(item.transition, defaultTransition),
          transitionDurationSec: Number(item.transitionDurationSec ?? 0.5),
          imagePrompt: String(item.imagePrompt ?? item.prompt ?? ''),
          endImagePrompt: String(item.endImagePrompt ?? ''),
          videoPrompt: String(item.videoPrompt ?? item.imagePrompt ?? item.prompt ?? ''),
          narration: String(item.narration ?? ''),
        }));
      }
    } catch {
      // Fall through to CSV / text parser
    }
  }

  // 2. Try CSV (header contains imagePrompt or videoPrompt)
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (
    lines.length >= 2 &&
    lines[0].includes(',') &&
    (lines[0].toLowerCase().includes('imageprompt') ||
      lines[0].toLowerCase().includes('videoprompt') ||
      lines[0].toLowerCase().includes('title'))
  ) {
    const headers = parseCsvRow(lines[0]).map((h) => h.toLowerCase());
    const idxOf = (name: string) => headers.indexOf(name.toLowerCase());
    const results: ImportedSceneDraft[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvRow(lines[i]);
      const get = (name: string) => {
        const idx = idxOf(name);
        return idx >= 0 ? (cols[idx] ?? '') : '';
      };
      const imgP = get('imagePrompt');
      const vidP = get('videoPrompt') || imgP;
      results.push({
        title: get('title') || `Scene ${i}`,
        durationSec: Number(get('durationSec')) || defaultDuration,
        mode: sanitizeMode(
          get('mode'),
          i === 1 && defaultMode === 'chain_last_frame' ? 'image_to_video' : defaultMode
        ),
        transition: sanitizeTransition(get('transition'), defaultTransition),
        transitionDurationSec: Number(get('transitionDurationSec')) || 0.5,
        imagePrompt: imgP,
        endImagePrompt: get('endImagePrompt'),
        videoPrompt: vidP,
        narration: get('narration'),
      });
    }
    return results;
  }

  // 3. Plain script text: split by "Scene N:" / "Cảnh N:" headers or blank lines
  const hasExplicitHeaders = /^(?:scene|cảnh)\s*\d+\s*[:.-]?/im.test(trimmed);
  let chunks: string[];
  if (hasExplicitHeaders) {
    chunks = trimmed
      .split(/(?=^(?:scene|cảnh)\s*\d+\s*[:.-]?)/im)
      .map((c) => c.trim())
      .filter(Boolean);
  } else {
    chunks = trimmed
      .split(/\n\s*\n+/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (chunks.length === 1 && lines.length > 1) {
      chunks = lines;
    }
  }

  return chunks.map((chunk, idx) => {
    const headerMatch = chunk.match(/^(?:scene|cảnh)\s*\d+\s*[:.-]\s*(.+)$/im);
    let title = `Scene ${idx + 1}`;
    let body = chunk;

    if (headerMatch) {
      const firstLine = chunk.split(/\r?\n/)[0].trim();
      title = firstLine.replace(/^(?:scene|cảnh)\s*\d+\s*[:.-]\s*/i, '').trim() || title;
      body = chunk.split(/\r?\n/).slice(1).join(' ').trim() || title;
    } else if (body.length > 48) {
      title = `Scene ${idx + 1}: ${body.slice(0, 32).trim()}...`;
    } else {
      title = `Scene ${idx + 1}: ${body}`;
    }

    // Optional inline "Thoại:" or "Narration:" line extraction
    let narration = '';
    const narrationMatch = body.match(/(?:thoại|lời thoại|narration|voiceover)\s*[:：]\s*(.+)$/im);
    if (narrationMatch) {
      narration = narrationMatch[1].trim();
      body = body.replace(narrationMatch[0], '').trim();
    }

    const mode: SceneMode =
      idx === 0 && defaultMode === 'chain_last_frame' ? 'image_to_video' : defaultMode;

    return {
      title,
      durationSec: defaultDuration,
      mode,
      transition: defaultTransition,
      transitionDurationSec: 0.5,
      imagePrompt: body,
      endImagePrompt: '',
      videoPrompt: `${body}, smooth cinematic camera motion`,
      narration: narration || body.slice(0, 120),
    };
  });
}
