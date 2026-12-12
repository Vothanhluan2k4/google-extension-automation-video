import {
  blobToRawBase64,
  extractReferenceVideoFrames,
  resizeImageBlobForGemini,
} from './media-engine';
import type {
  AspectRatio,
  SceneAdBeat,
  SceneMode,
  SceneSubjectFocus,
  TikTokAdBrief,
  TikTokAdFormat,
  TransitionType,
} from './types';

export interface GeminiModelOption {
  id: string;
  label: string;
}

export type VietnameseVoiceStyle =
  | 'vn-female-warm'
  | 'vn-male-story'
  | 'vn-cheerful'
  | 'vn-tiktok-energetic'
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
    id: 'vn-tiktok-energetic',
    label: 'TikTok Review (nhanh, năng động, bắt tai)',
    promptDesc: 'fast-paced, energetic, authentic young Vietnamese product reviewer voice with natural excitement and persuasive rhythm',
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

export const TIKTOK_AD_FORMAT_OPTIONS: Array<{
  id: TikTokAdFormat;
  label: string;
  arcGuide: string;
}> = [
  {
    id: 'ugc-review',
    label: 'UGC Review / Trải nghiệm thật',
    arcGuide:
      'Hook catching attention in first 3 seconds -> Character naturally unboxing/holding and demonstrating the product in real life -> Close-up B-roll highlighting key benefits/texture -> Authentic reaction & strong TikTok Shop CTA.',
  },
  {
    id: 'problem-solution',
    label: 'Nỗi đau → Giải pháp (PAS)',
    arcGuide:
      'Relatable everyday pain-point hook -> Dramatic product reveal solving the problem -> Hands-on product demonstration & close-up proof -> Satisfied character holding product clearly to camera with CTA.',
  },
  {
    id: 'unboxing-demo',
    label: 'Đập hộp & Demo cận cảnh',
    arcGuide:
      'Exciting unboxing/first-impression hook -> Macro product B-roll showing packaging, texture, and build details -> Character actively using/testing the product -> Final verdict holding product with CTA.',
  },
  {
    id: 'before-after',
    label: 'So sánh Trước / Sau (Before - After)',
    arcGuide:
      'Striking "Before" situation hook -> Introducing and applying/using the product -> Clear close-up demonstration of transformation -> Glowing "After" result with character presenting product and CTA.',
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
  subjectFocus: SceneSubjectFocus;
  adBeat: SceneAdBeat | null;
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
  videoAnalysisMode?: 'inline-video' | 'keyframes' | 'none';
}

interface RawGeminiScene {
  title?: unknown;
  imagePrompt?: unknown;
  videoPrompt?: unknown;
  narration?: unknown;
  transition?: unknown;
  subjectFocus?: unknown;
  adBeat?: unknown;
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

function normalizeSubjectFocus(
  val: unknown,
  fallback: SceneSubjectFocus = 'both'
): SceneSubjectFocus {
  if (val === 'both' || val === 'character' || val === 'product') return val;
  return fallback;
}

function normalizeAdBeat(val: unknown): SceneAdBeat | null {
  if (
    val === 'hook' ||
    val === 'problem' ||
    val === 'demo' ||
    val === 'benefit' ||
    val === 'cta'
  ) {
    return val;
  }
  return null;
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
    '- NEVER include platform names ("TikTok", "Douyin", "Reels"), watermarks, logos, @usernames, or UI overlays in "stylePrompt", "imagePrompt", or "videoPrompt". Keep every frame 100% clean raw footage.',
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
      subjectFocus: normalizeSubjectFocus(raw.subjectFocus, 'both'),
      adBeat: normalizeAdBeat(raw.adBeat),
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

function cleanVisualPromptOfWatermarks(text: string): string {
  return text
    .replace(/\b(?:tiktok|tik\s*tok|douyin)\s*(?:shop|creator|style|ugc|ad|video|vibe|aesthetic|handheld|voiceover|koc|reviewer|framing|viewing)?\b/gi, (m) => {
      const lower = m.toLowerCase();
      if (lower.includes('creator') || lower.includes('koc') || lower.includes('reviewer')) {
        return 'lifestyle product reviewer';
      }
      if (lower.includes('voiceover')) return 'voiceover';
      if (lower.includes('handheld')) return 'handheld';
      if (lower.includes('shop')) return 'online store';
      return 'vertical short-form';
    })
    .replace(/(^|\s)@[a-zA-Z0-9_.-]{2,}/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const NO_WATERMARK_DIRECTIVE =
  'Clean raw camera footage with strictly no watermarks, no platform logos, no social media IDs or @usernames, and no on-screen text or UI overlays.';

const MAX_INLINE_VIDEO_BYTES = 8 * 1024 * 1024;
const INLINE_VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);

type GeminiContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

/**
 * Generates a TikTok Product Ad storyboard using Gemini Vision (multimodal):
 * - Visually inspects uploaded Character image(s) and Product/Object image(s)
 * - Optionally analyzes a Reference TikTok Video (inline <= 8MB or extracted timestamped keyframes)
 *   to replicate its hook, cut rhythm, camera angles, and storytelling energy with the user's Character + Product.
 */
export async function generateTikTokAdStoryboardWithGemini(params: {
  apiKey: string;
  model: string;
  adBrief: TikTokAdBrief;
  extraNotes?: string;
  sceneCount: number;
  aspectRatio: AspectRatio;
  defaultMode: SceneMode;
  defaultTransition: TransitionType;
  voiceStyle?: VietnameseVoiceStyle;
  characterBlobs: Blob[];
  productBlobs: Blob[];
  referenceVideoBlob?: Blob | null;
}): Promise<GeminiStoryboardResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Vui lòng nhập Gemini API Key trong Cài đặt trước.');
  }

  const hasImages = params.characterBlobs.length > 0 || params.productBlobs.length > 0;
  const hasBriefText = Boolean(
    params.adBrief.productName.trim() ||
      params.adBrief.productHighlights.trim() ||
      params.extraNotes?.trim()
  );
  if (!hasImages && !hasBriefText) {
    throw new Error(
      'Vui lòng tải lên ít nhất 1 ảnh Nhân vật / Sản phẩm hoặc nhập thông tin sản phẩm.'
    );
  }

  const sceneCount = Math.max(3, Math.min(10, Math.round(params.sceneCount || 4)));
  let activeModel = (params.model || 'gemini-3.5-flash-lite').trim();
  const voiceStyle: VietnameseVoiceStyle = params.voiceStyle ?? 'vn-tiktok-energetic';
  const voiceOpt =
    VIETNAMESE_VOICE_OPTIONS.find((v) => v.id === voiceStyle) ??
    VIETNAMESE_VOICE_OPTIONS[0];
  const includeVoice = voiceStyle !== 'none';
  const formatOpt =
    TIKTOK_AD_FORMAT_OPTIONS.find((f) => f.id === params.adBrief.adFormat) ??
    TIKTOK_AD_FORMAT_OPTIONS[0];

  const visualParts: GeminiContentPart[] = [];

  for (let i = 0; i < Math.min(2, params.characterBlobs.length); i++) {
    const resized = await resizeImageBlobForGemini(params.characterBlobs[i], 1024, 0.84);
    visualParts.push({
      text: `[CHARACTER / MODEL REFERENCE IMAGE #${i + 1}] — Inspect exact face, age, hair, outfit, and vibe of this presenter.`,
    });
    visualParts.push({
      inlineData: { mimeType: resized.mimeType, data: resized.base64 },
    });
  }

  for (let i = 0; i < Math.min(3, params.productBlobs.length); i++) {
    const resized = await resizeImageBlobForGemini(params.productBlobs[i], 1024, 0.86);
    visualParts.push({
      text: `[PRODUCT / OBJECT REFERENCE IMAGE #${i + 1}] — Inspect exact shape, colors, logo/label details, material, and realistic hand-held scale of this product.`,
    });
    visualParts.push({
      inlineData: { mimeType: resized.mimeType, data: resized.base64 },
    });
  }

  const buildPromptText = (hasReferenceVideo: boolean, refVideoNote: string): string => {
    const voiceRules = includeVoice
      ? [
          `- IMPORTANT VIETNAMESE AUDIO: Every scene MUST include spoken Vietnamese audio inside "videoPrompt" using ${voiceOpt.promptDesc}.`,
          '- Keep each scene\'s "narration" punchy & conversational (10-18 Vietnamese words) matching brisk short-form pacing within an 8-second clip.',
          voiceStyle === 'vn-character-dialogue'
            ? `- In every scene's "videoPrompt", end with: Audio: The character speaks directly to camera in natural energetic Vietnamese (${voiceOpt.promptDesc}) with accurate lip-sync: "<exact Vietnamese narration text>". Subtle crisp product foley / room ambience, no English speech.`
            : `- In every scene's "videoPrompt", end with: Audio: Energetic natural Vietnamese voiceover (${voiceOpt.promptDesc}) speaking in Vietnamese: "<exact Vietnamese narration text>". Subtle crisp product foley / ambient sound, no English speech.`,
        ]
      : [
          '- Keep each scene\'s "narration" punchy (8-16 Vietnamese words) for optional subtitles.',
          '- Focus "videoPrompt" on crisp ASMR/product foley sounds and natural visuals without spoken speech.',
        ];

    const refVideoSection = hasReferenceVideo
      ? [
          '',
          'REFERENCE TIKTOK VIDEO CLONING RULES (CRITICAL):',
          `- ${refVideoNote}`,
          '- Study the reference video\'s exact hook energy, shot framing, camera angles, cut cadence, lighting vibe, and storytelling rhythm.',
          '- NEVER copy the old actor/model or old product from the reference video.',
          '- COMPLETELY IGNORE AND NEVER COPY any platform watermarks, TikTok/Douyin logos, @usernames, creator IDs, burned-in captions, stickers, or app UI overlays visible in the reference video.',
          '- Recreate only the clean camera work, pacing, and commercial structure while 100% replacing the actor with OUR CHARACTER reference image(s) and replacing the advertised item with OUR PRODUCT reference image(s).',
        ]
      : [];

    const subjectAvailabilityNote =
      params.characterBlobs.length > 0 && params.productBlobs.length > 0
        ? 'Both CHARACTER and PRODUCT reference images are provided. Use "both" for scenes where the character holds/uses/presents the product (at least half the scenes including Demo and CTA), "product" for macro B-roll product detail shots, and "character" only if a hook/problem shot shows the character before revealing the product.'
        : params.productBlobs.length > 0
          ? 'Only PRODUCT reference images are provided (no character reference photo). Design a consistent young Vietnamese lifestyle reviewer in "stylePrompt", and use subjectFocus "product" on product-centric B-roll shots and "both" on reviewer-holding-product shots.'
          : params.characterBlobs.length > 0
            ? 'Only CHARACTER reference images are provided (no product photo). Describe the product consistently in "stylePrompt" from the brief, and use subjectFocus "both" or "character".'
            : 'No reference images uploaded; define both a consistent Vietnamese lifestyle reviewer and the exact product visuals in "stylePrompt".';

    return [
      'You are a top Vietnamese short-form commercial director & Google Flow (Imagen + Veo) AI prompt engineer.',
      `Create a high-converting ${sceneCount}-scene TikTok Product Ad storyboard in ${params.aspectRatio} framing.`,
      '',
      'PRODUCT & CAMPAIGN BRIEF:',
      `- Product Name: ${params.adBrief.productName.trim() || '(Identify accurately from the product reference image)'}`,
      `- Key Highlights / USP: ${params.adBrief.productHighlights.trim() || '(Infer strongest visible selling points from the product image)'}`,
      `- Commercial Format: ${formatOpt.label} — ${formatOpt.arcGuide}`,
      `- Desired CTA: ${params.adBrief.ctaText.trim() || 'Bấm ngay giỏ hàng góc trái để săn ưu đãi!'}`,
      ...(params.extraNotes?.trim()
        ? [`- Extra Creator Notes: ${params.extraNotes.trim()}`]
        : []),
      ...refVideoSection,
      '',
      'CRITICAL CLEAN-FOOTAGE & ZERO-WATERMARK RULES (MANDATORY):',
      '- NEVER write the words "TikTok", "Douyin", "Reels", "Shorts", "social media UI", "watermark", or any "@username" / handle inside "stylePrompt", "imagePrompt", or "videoPrompt" — doing so causes AI image/video models to draw fake TikTok logos and @ID watermarks onto the footage!',
      '- Always describe a 100% clean, unedited raw camera feed (photorealistic smartphone / commercial studio camera) with strictly ZERO watermarks, ZERO platform logos, ZERO account IDs/@handles, ZERO floating icons, and ZERO burned-in subtitles or UI overlays.',
      '',
      'VISUAL CONSISTENCY & SUBJECT RULES:',
      `- ${subjectAvailabilityNote}`,
      '- STRICT PHOTO REALISM & FIDELITY: Google Flow will receive the uploaded reference photos directly attached to the composer. Keep "stylePrompt" photorealistic authentic handheld smartphone / studio commercial photography (NEVER use 3D animation, Pixar, or cartoon styles unless explicitly requested by the user). Do NOT invent contradictory hair colors, outfits, facial changes, or altered brand names/logos that clash with the uploaded photos.',
      '- In "stylePrompt", write an ultra-clear English Style Bible locking: (1) faithful appearance of the CHARACTER matching the uploaded character photo (face, hairstyle, age, natural skin tone, outfit), (2) faithful appearance of the PRODUCT matching the uploaded product photo (exact shape, colors, logo/label text, material, realistic hand-held size), and (3) clean vertical 9:16 raw camera photography aesthetic with crisp natural lighting and NO watermarks/logos/usernames.',
      '- In every scene\'s "imagePrompt": write detailed English still-frame instructions for Google Flow Imagen. Explicitly describe how the character from the character photo holds/interacts with the exact product from the product photo (label facing camera, natural finger grip, realistic scale, zero distortion) when subjectFocus is "both", or sharp commercial macro composition when subjectFocus is "product". NO camera motion verbs and NO platform names/watermarks/text overlays in imagePrompt.',
      '- In every scene\'s "videoPrompt": write detailed English 8-second motion/camera instructions for Google Flow Veo/Omni (natural handheld commercial camera energy, smooth gesture presenting product to lens, realistic product physics, clean raw video with zero watermarks or @usernames) + Vietnamese Audio directive.',
      '',
      'Return ONLY valid JSON matching this exact schema:',
      '{',
      '  "projectTitle": "string (catchy concise Vietnamese campaign title)",',
      '  "stylePrompt": "string (English Visual Style Bible locking exact Character + exact Product + clean raw 9:16 camera style, ZERO mention of TikTok or watermarks)",',
      '  "scenes": [',
      '    {',
      '      "title": "string (concise Vietnamese scene title, e.g. Cảnh 1: Hook gây tò mò)",',
      '      "adBeat": "hook" | "problem" | "demo" | "benefit" | "cta",',
      '      "subjectFocus": "both" | "character" | "product",',
      '      "imagePrompt": "string (detailed English still-frame prompt for Flow Imagen, clean raw photo, ZERO platform logos/IDs)",',
      '      "videoPrompt": "string (detailed English 8-second motion prompt + Audio directive for Flow Veo, clean raw video, ZERO platform logos/IDs)",',
      '      "narration": "string (punchy natural Vietnamese spoken script/subtitle, 10-18 words)",',
      '      "transition": "cut" | "fade" | "dissolve"',
      '    }',
      '  ]',
      '}',
      '',
      'Rules:',
      `- Output exactly ${sceneCount} scenes starting with a scroll-stopping "hook" and ending with a clear "cta" featuring the product prominently.`,
      `- Frame all compositions cleanly for ${params.aspectRatio} vertical full-frame viewing (keep face and product centered in upper/middle 65% of the frame, clean borderless raw camera video with no overlays).`,
      ...voiceRules,
    ].join('\n');
  };

  let videoAnalysisMode: 'inline-video' | 'keyframes' | 'none' = 'none';
  let videoPartsInline: GeminiContentPart[] | null = null;
  let videoPartsKeyframes: GeminiContentPart[] | null = null;
  let refVideoMetaNote = '';

  const buildKeyframeParts = async (blob: Blob): Promise<GeminiContentPart[]> => {
    const extracted = await extractReferenceVideoFrames(blob, 8, 512);
    refVideoMetaNote = `Reference video analyzed via ${extracted.frames.length} chronological keyframes (total duration ~${extracted.durationSec}s, ${extracted.width}x${extracted.height}).`;
    const parts: GeminiContentPart[] = [
      {
        text: `[REFERENCE TIKTOK VIDEO KEYFRAMES — ${extracted.durationSec}s, ${extracted.width}x${extracted.height}] Study shot pacing, framing, hook, and transitions across these timestamps:`,
      },
    ];
    for (const f of extracted.frames) {
      parts.push({ text: `Reference video frame at t=${f.timeSec}s:` });
      parts.push({ inlineData: { mimeType: f.mimeType, data: f.base64 } });
    }
    return parts;
  };

  if (params.referenceVideoBlob) {
    const canSendInline =
      params.referenceVideoBlob.size <= MAX_INLINE_VIDEO_BYTES &&
      INLINE_VIDEO_MIMES.has(params.referenceVideoBlob.type.toLowerCase());

    if (canSendInline) {
      const rawVid = await blobToRawBase64(params.referenceVideoBlob);
      refVideoMetaNote =
        'Full reference TikTok video clip is attached inline (including visual pacing and audio rhythm).';
      videoPartsInline = [
        {
          text: '[REFERENCE TIKTOK VIDEO CLIP] Watch and listen to this reference video to clone its hook energy, cut timing, camera framing, and persuasive rhythm for our Character + Product:',
        },
        { inlineData: { mimeType: rawVid.mimeType, data: rawVid.base64 } },
      ];
      videoAnalysisMode = 'inline-video';
    } else {
      videoPartsKeyframes = await buildKeyframeParts(params.referenceVideoBlob);
      videoAnalysisMode = 'keyframes';
    }
  }

  const makeRequestBody = (
    extraVideoParts: GeminiContentPart[] | null,
    hasRefVideo: boolean
  ) => ({
    contents: [
      {
        role: 'user',
        parts: [
          ...visualParts,
          ...(extraVideoParts ?? []),
          { text: buildPromptText(hasRefVideo, refVideoMetaNote) },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.72,
      responseMimeType: 'application/json',
    },
  });

  let result = await callGenerateContentResilient(
    apiKey,
    activeModel,
    makeRequestBody(
      videoPartsInline ?? videoPartsKeyframes,
      Boolean(params.referenceVideoBlob)
    )
  );
  activeModel = result.usedModel;

  // Automatic fallback: if inline video was rejected with 400 (e.g. unsupported codec), extract JPEG keyframes and retry
  if (!result.ok && result.status === 400 && videoPartsInline && params.referenceVideoBlob) {
    videoPartsKeyframes = await buildKeyframeParts(params.referenceVideoBlob);
    videoAnalysisMode = 'keyframes';
    result = await callGenerateContentResilient(
      apiKey,
      activeModel,
      makeRequestBody(videoPartsKeyframes, true)
    );
    activeModel = result.usedModel;
  }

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
    throw new Error('Gemini API không trả về nội dung kịch bản TikTok.');
  }

  let parsed: RawGeminiPayload;
  try {
    parsed = JSON.parse(stripMarkdownFences(rawText)) as RawGeminiPayload;
  } catch {
    throw new Error('Không phân tích được JSON storyboard TikTok do Gemini trả về.');
  }

  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('Gemini không trả về danh sách cảnh (scenes) hợp lệ.');
  }

  const defaultBeatOrder: SceneAdBeat[] = ['hook', 'problem', 'demo', 'benefit', 'cta'];

  const scenes: GeminiStoryboardScene[] = parsed.scenes.map((item, idx, arr) => {
    const raw = (item ?? {}) as RawGeminiScene;
    const fallbackBeat: SceneAdBeat =
      idx === 0
        ? 'hook'
        : idx === arr.length - 1
          ? 'cta'
          : defaultBeatOrder[Math.min(idx, defaultBeatOrder.length - 2)];
    const adBeat = normalizeAdBeat(raw.adBeat) ?? fallbackBeat;
    const defaultFocus: SceneSubjectFocus =
      params.characterBlobs.length === 0 && params.productBlobs.length > 0
        ? 'product'
        : params.productBlobs.length === 0 && params.characterBlobs.length > 0
          ? 'character'
          : 'both';
    const subjectFocus = normalizeSubjectFocus(raw.subjectFocus, defaultFocus);

    const title =
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : `Cảnh ${idx + 1}`;
    const fallbackTopic = params.adBrief.productName.trim() || 'vertical commercial product showcase';
    const imagePrompt = cleanVisualPromptOfWatermarks(
      typeof raw.imagePrompt === 'string' && raw.imagePrompt.trim()
        ? raw.imagePrompt.trim()
        : fallbackTopic
    );
    let videoPrompt = cleanVisualPromptOfWatermarks(
      typeof raw.videoPrompt === 'string' && raw.videoPrompt.trim()
        ? raw.videoPrompt.trim()
        : imagePrompt
    );
    const narration = typeof raw.narration === 'string' ? raw.narration.trim() : '';

    if (includeVoice && narration) {
      const hasNarrationQuoted = videoPrompt.includes(narration);
      const hasVietnameseCue = /vietnamese|tiếng việt/i.test(videoPrompt);
      if (!hasNarrationQuoted || !hasVietnameseCue) {
        const cleanBase = videoPrompt.replace(/\.+$/, '');
        const audioDirective =
          voiceStyle === 'vn-character-dialogue'
            ? `Audio: The character speaks clearly in natural Vietnamese (${voiceOpt.promptDesc}) with matching lip movement: "${narration}". Subtle ambient sound effects, no English speech.`
            : `Audio: Energetic natural Vietnamese voiceover (${voiceOpt.promptDesc}) speaking in Vietnamese: "${narration}". Subtle ambient sound effects, no English speech.`;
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
      subjectFocus,
      adBeat,
      imagePrompt,
      endImagePrompt: '',
      videoPrompt,
      narration,
    };
  });

  const cleanedStyleBase = cleanVisualPromptOfWatermarks(
    typeof parsed.stylePrompt === 'string' ? parsed.stylePrompt.trim() : ''
  );
  const stylePrompt = cleanedStyleBase
    ? /no watermarks|zero watermarks/i.test(cleanedStyleBase)
      ? cleanedStyleBase
      : `${cleanedStyleBase.replace(/\.+$/, '')}. ${NO_WATERMARK_DIRECTIVE}`
    : NO_WATERMARK_DIRECTIVE;

  return {
    projectTitle:
      typeof parsed.projectTitle === 'string' && parsed.projectTitle.trim()
        ? parsed.projectTitle.trim()
        : params.adBrief.productName.trim()
          ? `Quảng cáo — ${params.adBrief.productName.trim()}`
          : 'Video Quảng Cáo Sản Phẩm',
    stylePrompt,
    scenes,
    usedModel: activeModel,
    videoAnalysisMode,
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
