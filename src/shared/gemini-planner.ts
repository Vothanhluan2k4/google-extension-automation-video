import type { AspectRatio, SceneMode, TransitionType } from './types';

export interface GeminiModelOption {
  id: string;
  label: string;
}

export type VietnameseVoiceStyle =
  | 'vn-female-warm'
  | 'vn-male-story'
  | 'vn-cheerful'
  | 'vn-character-dialogue'
  | 'none';

export const VIETNAMESE_VOICE_OPTIONS: Array<{
  id: VietnameseVoiceStyle;
  label: string;
  promptDesc: string;
}> = [
  {
    id: 'vn-female-warm',
    label: 'Nữ Việt Nam (ấm áp, tự nhiên)',
    promptDesc: 'warm, clear, expressive Vietnamese female narrator voice (Southern/Northern natural Vietnamese accent)',
  },
  {
    id: 'vn-male-story',
    label: 'Nam Việt Nam (trầm ấm, kể chuyện)',
    promptDesc: 'deep, warm, calm Vietnamese male storytelling narrator voice',
  },
  {
    id: 'vn-cheerful',
    label: 'Hoạt hình Việt Nam (vui tươi, năng động)',
    promptDesc: 'cheerful, energetic, playful Vietnamese voiceover',
  },
  {
    id: 'vn-character-dialogue',
    label: 'Nhân vật tự thoại Tiếng Việt (lip-sync)',
    promptDesc: 'expressive natural Vietnamese character voice with matching lip-sync',
  },
  {
    id: 'none',
    label: 'Không chèn giọng đọc (chỉ âm thanh gốc)',
    promptDesc: '',
  },
];

export const GEMINI_MODELS: GeminiModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Khuyên dùng)' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
  { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' },
];

export interface GeminiStoryboardScene {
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

export interface GeminiStoryboardResult {
  projectTitle: string;
  stylePrompt: string;
  scenes: GeminiStoryboardScene[];
  usedModel?: string;
}

interface RawGeminiScene {
  title?: unknown;
  imagePrompt?: unknown;
  videoPrompt?: unknown;
  narration?: unknown;
  transition?: unknown;
}

interface RawGeminiPayload {
  projectTitle?: unknown;
  stylePrompt?: unknown;
  scenes?: unknown;
}

function mapGeminiHttpError(status: number, bodyText: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    if (parsed?.error?.message) detail = parsed.error.message;
  } catch {
    detail = bodyText.slice(0, 180);
  }

  if (status === 400 || status === 401 || status === 403) {
    return `Gemini API Key không hợp lệ hoặc bị từ chối (${status})${detail ? `: ${detail}` : '.'}`;
  }
  if (status === 404) {
    return `Không tìm thấy model Gemini đã chọn (404)${detail ? `: ${detail}` : '.'}`;
  }
  if (status === 429) {
    return `Đã vượt giới hạn quota / rate limit của Gemini API (429)${detail ? `: ${detail}` : '.'}`;
  }
  if (status === 503 || status === 500 || status === 502 || status === 504) {
    return `Máy chủ model Gemini đang quá tải tạm thời (${status}). Hệ thống đã tự thử lại và chuyển model dự phòng nhưng vẫn bận — vui lòng đợi vài giây rồi thử lại hoặc đổi model trong Cài đặt.`;
  }
  return `Lỗi Gemini API (${status})${detail ? `: ${detail}` : '.'}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function normalizeTransition(val: unknown, fallback: TransitionType): TransitionType {
  if (val === 'cut' || val === 'fade' || val === 'dissolve') return val;
  return fallback;
}

function modelSortScore(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-3.5-flash-lite') return 1000;
  let score = 0;
  const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    score += Number(verMatch[1]) * 100 + Number(verMatch[2] || 0) * 10;
  }
  if (lower.includes('flash-lite')) score += 40;
  else if (lower.includes('flash')) score += 30;
  else if (lower.includes('pro')) score += 20;
  if (lower.includes('latest')) score -= 5;
  return score;
}

/**
 * Fetches text/multimodal Gemini models supporting generateContent for this API key.
 */
export async function fetchAvailableGeminiModels(
  apiKey: string
): Promise<GeminiModelOption[]> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('Vui lòng nhập Gemini API Key trước.');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
    key
  )}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    throw new Error(
      `Không thể kết nối tới Gemini API: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const rawBody = await res.text();
  if (!res.ok) {
    throw new Error(mapGeminiHttpError(res.status, rawBody));
  }

  const parsed = JSON.parse(rawBody) as {
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };

  const excluded = /embedding|aqa|imagen|veo|tts|robotics|computer-use|audio|live/i;
  const models: GeminiModelOption[] = [];

  for (const m of parsed.models ?? []) {
    const rawName = m.name || '';
    if (!rawName.startsWith('models/gemini-')) continue;
    if (!m.supportedGenerationMethods?.includes('generateContent')) continue;
    const id = rawName.replace(/^models\//, '');
    if (excluded.test(id)) continue;
    models.push({
      id,
      label: m.displayName ? `${m.displayName} (${id})` : id,
    });
  }

  models.sort((a, b) => modelSortScore(b.id) - modelSortScore(a.id));
  if (models.length === 0) {
    throw new Error('API Key này không có model Gemini nào hỗ trợ generateContent.');
  }
  return models;
}

async function listFallbackCandidates(
  apiKey: string,
  failedModel: string
): Promise<string[]> {
  const candidates: string[] = [];
  try {
    const available = await fetchAvailableGeminiModels(apiKey);
    for (const m of available) {
      if (m.id !== failedModel && !candidates.includes(m.id)) {
        candidates.push(m.id);
      }
    }
  } catch {
    // Fall back to built-in model list
  }
  for (const m of GEMINI_MODELS) {
    if (m.id !== failedModel && !candidates.includes(m.id)) {
      candidates.push(m.id);
    }
  }
  return candidates.slice(0, 3);
}

const TRANSIENT_STATUSES = new Set([500, 502, 503, 504]);

async function callGenerateContentResilient(
  apiKey: string,
  initialModel: string,
  body: Record<string, unknown>,
  options?: { retryDelayMs?: number }
): Promise<{ ok: boolean; status: number; rawBody: string; usedModel: string }> {
  const retryDelayMs = options?.retryDelayMs ?? 1200;
  let last = await postGenerateContent(apiKey, initialModel, body);
  if (last.ok) {
    return { ...last, usedModel: initialModel };
  }

  if (TRANSIENT_STATUSES.has(last.status)) {
    await sleep(retryDelayMs);
    last = await postGenerateContent(apiKey, initialModel, body);
    if (last.ok) {
      return { ...last, usedModel: initialModel };
    }
  }

  if (last.status === 404 || TRANSIENT_STATUSES.has(last.status)) {
    const fallbacks = await listFallbackCandidates(apiKey, initialModel);
    for (const candidate of fallbacks) {
      const attempt = await postGenerateContent(apiKey, candidate, body);
      if (attempt.ok) {
        return { ...attempt, usedModel: candidate };
      }
      last = attempt;
      if (attempt.status === 401 || attempt.status === 403) {
        return { ...attempt, usedModel: candidate };
      }
    }
  }

  return { ...last, usedModel: initialModel };
}

async function postGenerateContent(
  apiKey: string,
  model: string,
  body: Record<string, unknown>
): Promise<{ ok: boolean; status: number; rawBody: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(
      `Không thể kết nối tới Gemini API: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const rawBody = await res.text();
  return { ok: res.ok, status: res.status, rawBody };
}

/**
 * Generates a cohesive multi-scene storyboard (Style Bible + image/video prompts + narration)
 * using the user's Gemini API key via the REST generateContent endpoint.
 */
export async function generateStoryboardWithGemini(params: {
  apiKey: string;
  model: string;
  topic: string;
  sceneCount: number;
  aspectRatio: AspectRatio;
  defaultMode: SceneMode;
  defaultTransition: TransitionType;
  voiceStyle?: VietnameseVoiceStyle;
}): Promise<GeminiStoryboardResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Vui lòng nhập Gemini API Key trong Cài đặt trước.');
  }
  const topic = params.topic.trim();
  if (!topic) {
    throw new Error('Vui lòng nhập chủ đề / ý tưởng video.');
  }

  const sceneCount = Math.max(2, Math.min(12, Math.round(params.sceneCount || 4)));
  let activeModel = (params.model || 'gemini-3.5-flash-lite').trim();
  const voiceStyle: VietnameseVoiceStyle = params.voiceStyle ?? 'vn-female-warm';
  const voiceOpt =
    VIETNAMESE_VOICE_OPTIONS.find((v) => v.id === voiceStyle) ??
    VIETNAMESE_VOICE_OPTIONS[0];
  const includeVoice = voiceStyle !== 'none';

  const voiceRules = includeVoice
    ? [
        `- IMPORTANT AUDIO / VIETNAMESE VOICEOVER REQUIREMENT: Every scene MUST include spoken Vietnamese audio inside "videoPrompt" using ${voiceOpt.promptDesc}.`,
        '- Keep each scene\'s "narration" concise (8-16 Vietnamese words) so it can be spoken naturally inside an 8-second video clip.',
        voiceStyle === 'vn-character-dialogue'
          ? '- In every scene\'s "videoPrompt", end with an explicit Audio directive in this format: Audio: The character speaks clearly in natural Vietnamese (' +
            voiceOpt.promptDesc +
            ') with matching lip movement: "<exact Vietnamese narration text>". Subtle matching ambient sound effects, no English speech.'
          : '- In every scene\'s "videoPrompt", end with an explicit Audio directive in this format: Audio: Clear natural Vietnamese voiceover (' +
            voiceOpt.promptDesc +
            ') speaking in Vietnamese: "<exact Vietnamese narration text>". Subtle matching ambient sound effects, no English speech.',
      ]
    : [
        '- Keep each scene\'s "narration" concise (8-18 Vietnamese words) for optional subtitles.',
        '- Focus "videoPrompt" on smooth cinematic visuals and natural ambient sound effects without spoken narration.',
      ];

  const prompt = [
    'You are an expert cinematic storyboard director & AI video prompt engineer for Google Flow (Imagen + Veo/Omni 8-second clips with native audio).',
    `Create a cohesive ${sceneCount}-scene storyboard in ${params.aspectRatio} framing for this user topic/idea:`,
    `"""${topic}"""`,
    '',
    'Return ONLY valid JSON matching this exact schema:',
    '{',
    '  "projectTitle": "string (concise Vietnamese title for the video)",',
    '  "stylePrompt": "string (consistent English visual Style Bible: art style, lighting, color palette, lens, and main character/subject appearance kept identical across all scenes)",',
    '  "scenes": [',
    '    {',
    '      "title": "string (concise Vietnamese title, e.g. Cảnh 1: ...)",',
    '      "imagePrompt": "string (detailed English still-frame prompt optimized for Google Flow Imagen: subject, pose, composition, lighting, background; NO camera movement words)",',
    '      "videoPrompt": "string (detailed English 8-second motion/camera prompt optimized for Google Flow Veo/Omni: smooth camera motion, subject action, atmosphere movement, plus the Audio directive if required)",',
    '      "narration": "string (natural Vietnamese voiceover/subtitle sentence, 8-16 words)",',
    '      "transition": "cut" | "fade" | "dissolve"',
    '    }',
    '  ]',
    '}',
    '',
    'Rules:',
    `- Output exactly ${sceneCount} scenes forming a clear narrative arc (intro -> development -> climax -> ending).`,
    '- Maintain visual & character consistency across all scenes.',
    `- Each scene will be generated as an ~8s clip in ${params.aspectRatio} framing.`,
    ...voiceRules,
  ].join('\n');

  const requestBody = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
      responseMimeType: 'application/json',
    },
  };

  const result = await callGenerateContentResilient(
    apiKey,
    activeModel,
    requestBody
  );
  activeModel = result.usedModel;

  if (!result.ok) {
    throw new Error(mapGeminiHttpError(result.status, result.rawBody));
  }

  let data: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  try {
    data = JSON.parse(result.rawBody);
  } catch {
    throw new Error('Phản hồi từ Gemini API không đúng định dạng JSON.');
  }

  const rawText = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();

  if (!rawText) {
    throw new Error('Gemini API không trả về nội dung kịch bản.');
  }

  let parsed: RawGeminiPayload;
  try {
    parsed = JSON.parse(stripMarkdownFences(rawText)) as RawGeminiPayload;
  } catch {
    throw new Error('Không phân tích được JSON storyboard do Gemini trả về.');
  }

  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('Gemini không trả về danh sách cảnh (scenes) hợp lệ.');
  }

  const scenes: GeminiStoryboardScene[] = parsed.scenes.map((item, idx) => {
    const raw = (item ?? {}) as RawGeminiScene;
    const title =
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : `Cảnh ${idx + 1}`;
    const imagePrompt =
      typeof raw.imagePrompt === 'string' && raw.imagePrompt.trim()
        ? raw.imagePrompt.trim()
        : topic;
    let videoPrompt =
      typeof raw.videoPrompt === 'string' && raw.videoPrompt.trim()
        ? raw.videoPrompt.trim()
        : imagePrompt;
    const narration = typeof raw.narration === 'string' ? raw.narration.trim() : '';

    if (includeVoice && narration) {
      const hasNarrationQuoted = videoPrompt.includes(narration);
      const hasVietnameseCue = /vietnamese|tiếng việt/i.test(videoPrompt);
      if (!hasNarrationQuoted || !hasVietnameseCue) {
        const cleanBase = videoPrompt.replace(/\.+$/, '');
        const audioDirective =
          voiceStyle === 'vn-character-dialogue'
            ? `Audio: The character speaks clearly in natural Vietnamese (${voiceOpt.promptDesc}) with matching lip movement: "${narration}". Subtle ambient sound effects, no English speech.`
            : `Audio: Clear natural Vietnamese voiceover (${voiceOpt.promptDesc}) speaking in Vietnamese: "${narration}". Subtle ambient sound effects, no English speech.`;
        videoPrompt = `${cleanBase}. ${audioDirective}`;
      }
    }
    const mode: SceneMode =
      params.defaultMode === 'chain_last_frame'
        ? idx === 0
          ? 'image_to_video'
          : 'chain_last_frame'
        : params.defaultMode;

    return {
      title,
      durationSec: 8,
      mode,
      transition: normalizeTransition(raw.transition, params.defaultTransition),
      transitionDurationSec: 0.5,
      imagePrompt,
      endImagePrompt: '',
      videoPrompt,
      narration,
    };
  });

  return {
    projectTitle:
      typeof parsed.projectTitle === 'string' && parsed.projectTitle.trim()
        ? parsed.projectTitle.trim()
        : topic.slice(0, 60),
    stylePrompt:
      typeof parsed.stylePrompt === 'string' ? parsed.stylePrompt.trim() : '',
    scenes,
    usedModel: activeModel,
  };
}

/**
 * Verifies a Gemini API key and model with a minimal generateContent request,
 * automatically falling back to an available model on 404.
 */
export async function testGeminiApiKey(
  apiKey: string,
  model: string
): Promise<{ ok: boolean; message: string; resolvedModel?: string }> {
  const key = apiKey.trim();
  if (!key) {
    return { ok: false, message: 'Vui lòng nhập Gemini API Key trước.' };
  }
  let targetModel = (model || 'gemini-3.5-flash-lite').trim();
  const body = {
    contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }],
    generationConfig: { maxOutputTokens: 8 },
  };

  try {
    const result = await callGenerateContentResilient(key, targetModel, body);
    targetModel = result.usedModel;

    if (!result.ok) {
      return { ok: false, message: mapGeminiHttpError(result.status, result.rawBody) };
    }
    return {
      ok: true,
      message: `Kết nối Gemini API thành công! (Model: ${targetModel})`,
      resolvedModel: targetModel,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Lỗi mạng khi kiểm tra Gemini API: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}
