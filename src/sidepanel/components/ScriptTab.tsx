import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Film,
  ImagePlus,
  KeyRound,
  Loader2,
  Music,
  Package,
  Paperclip,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserRound,
  Wand2,
} from 'lucide-react';
import {
  TIKTOK_AD_FORMAT_OPTIONS,
  VIETNAMESE_VOICE_OPTIONS,
  type VietnameseVoiceStyle,
} from '../../shared/gemini-planner';
import type {
  Project,
  ProjectMode,
  ProviderType,
  SceneMode,
  TestAttachmentResponse,
  TikTokAdBrief,
  TikTokAdFormat,
  TransitionType,
} from '../../shared/types';
import { useMediaUrl } from '../useMediaUrl';

interface ScriptTabProps {
  project: Project;
  isBusy: boolean;
  hasGeminiKey: boolean;
  onOpenSettings: () => void;
  onSaveQuickGeminiKey: (key: string) => Promise<void>;
  onGenerateWithGemini: (payload: {
    topic: string;
    sceneCount: number;
    defaultMode: SceneMode;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
    voiceStyle: VietnameseVoiceStyle;
  }) => Promise<void>;
  onGenerateTikTokAd: (payload: {
    adBrief: TikTokAdBrief;
    extraNotes: string;
    sceneCount: number;
    defaultMode: SceneMode;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
    voiceStyle: VietnameseVoiceStyle;
  }) => Promise<void>;
  onTestFlowAttach: () => Promise<TestAttachmentResponse>;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
  onUploadCharacters: (files: FileList) => Promise<void>;
  onRemoveCharacter: (mediaId: string) => Promise<void>;
  onUploadProducts: (files: FileList) => Promise<void>;
  onRemoveProduct: (mediaId: string) => Promise<void>;
  onUploadReferenceVideo: (file: File) => Promise<void>;
  onRemoveReferenceVideo: () => Promise<void>;
  onUploadBgm: (file: File) => Promise<void>;
  onRemoveBgm: () => Promise<void>;
  onImportScript: (payload: {
    scriptText: string;
    defaultMode: SceneMode;
    defaultDurationSec: number;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
  }) => Promise<void>;
}

const SAMPLE_SCRIPT = `Cảnh 1: Toàn cảnh thành phố tương lai lúc bình minh, ánh nắng vàng chiếu qua các tòa tháp kính. Thoại: Bình minh mở ra một ngày mới tại thành phố ánh sáng.

Cảnh 2: Máy quay tiến sát nhân vật chính đang đứng trên sân thượng nhìn xuống phố. Thoại: Giữa nhịp sống hối hả, hành trình khám phá bắt đầu.

Cảnh 3: Nhân vật bước lên tàu điện cao tốc xuyên qua làn sương sớm. Thoại: Mỗi khung hình nối tiếp đưa ta đến những chân trời mới.`;

function RefThumb({
  mediaId,
  badge,
  badgeClass,
  onRemove,
}: {
  mediaId: string;
  badge?: string;
  badgeClass?: string;
  onRemove: (id: string) => void;
}) {
  const url = useMediaUrl(mediaId);
  return (
    <div className="relative group rounded-lg overflow-hidden border border-[#262E43] aspect-square bg-[#161B28]">
      {url && <img src={url} alt={badge || 'ref'} className="w-full h-full object-cover" />}
      {badge && (
        <span
          className={`absolute bottom-1 left-1 px-1 py-0.5 rounded text-[9px] font-semibold leading-none ${
            badgeClass || 'bg-black/75 text-slate-100'
          }`}
        >
          {badge}
        </span>
      )}
      <button
        type="button"
        onClick={() => onRemove(mediaId)}
        title="Xóa ảnh tham chiếu"
        className="absolute top-1 right-1 p-1 rounded bg-black/75 text-slate-200 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
      >
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  );
}

function RefVideoPreview({
  mediaId,
  onReplace,
  onRemove,
}: {
  mediaId: string;
  onReplace: (file: File) => void;
  onRemove: () => void;
}) {
  const url = useMediaUrl(mediaId);
  return (
    <div className="flex items-center gap-2.5 p-2 rounded-lg border border-pink-500/30 bg-[#0D111C]">
      <div className="w-12 h-16 rounded-md overflow-hidden bg-black border border-[#262E43] shrink-0 flex items-center justify-center">
        {url ? (
          <video src={url} muted playsInline controls className="w-full h-full object-cover" />
        ) : (
          <Film className="w-4 h-4 text-slate-500" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="text-[11px] font-medium text-pink-200 truncate">
          Đã gắn Video mẫu TikTok
        </div>
        <div className="text-[10px] text-slate-400 leading-snug">
          Gemini sẽ học nhịp cắt, góc máy &amp; hook rồi dựng lại với Nhân vật + Sản phẩm của bạn.
        </div>
        <div className="flex items-center gap-1.5 pt-0.5">
          <label className="px-2 py-0.5 rounded bg-[#1B2235] hover:bg-[#252E47] border border-[#2F3A59] text-[10px] text-slate-200 cursor-pointer">
            Đổi video
            <input
              type="file"
              accept="video/*"
              data-testid="ref-video-upload-input"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  onReplace(f);
                  e.target.value = '';
                }
              }}
            />
          </label>
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#2B344D] text-[10px] text-slate-400 hover:text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
            <span>Xóa</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function ScriptTab({
  project,
  isBusy,
  hasGeminiKey,
  onOpenSettings,
  onSaveQuickGeminiKey,
  onGenerateWithGemini,
  onGenerateTikTokAd,
  onTestFlowAttach,
  onUpdateProject,
  onUploadCharacters,
  onRemoveCharacter,
  onUploadProducts,
  onRemoveProduct,
  onUploadReferenceVideo,
  onRemoveReferenceVideo,
  onUploadBgm,
  onRemoveBgm,
  onImportScript,
}: ScriptTabProps) {
  const [topic, setTopic] = useState('');
  const [sceneCount, setSceneCount] = useState(4);
  const [aiMode, setAiMode] = useState<SceneMode>('image_to_video');
  const [aiTransition, setAiTransition] = useState<TransitionType>('fade');
  const [aiVoiceStyle, setAiVoiceStyle] = useState<VietnameseVoiceStyle>('vn-female-warm');
  const [aiReplace, setAiReplace] = useState(true);
  const [quickKey, setQuickKey] = useState('');
  const [savingQuickKey, setSavingQuickKey] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);

  // TikTok Ad brief state synced with active project
  const [productName, setProductName] = useState(project.adBrief.productName);
  const [productHighlights, setProductHighlights] = useState(
    project.adBrief.productHighlights
  );
  const [ctaText, setCtaText] = useState(project.adBrief.ctaText);
  const [adFormat, setAdFormat] = useState<TikTokAdFormat>(project.adBrief.adFormat);
  const [useOriginalProductForBroll, setUseOriginalProductForBroll] = useState<boolean>(
    project.adBrief.useOriginalProductForBroll !== false
  );
  const [extraNotes, setExtraNotes] = useState('');
  const [tiktokTransition, setTiktokTransition] = useState<TransitionType>('cut');
  const [tiktokVoiceStyle, setTiktokVoiceStyle] =
    useState<VietnameseVoiceStyle>('vn-tiktok-energetic');
  const [testingAttach, setTestingAttach] = useState(false);
  const [attachTestResult, setAttachTestResult] =
    useState<TestAttachmentResponse | null>(null);

  useEffect(() => {
    setProductName(project.adBrief.productName);
    setProductHighlights(project.adBrief.productHighlights);
    setCtaText(project.adBrief.ctaText);
    setAdFormat(project.adBrief.adFormat);
    setUseOriginalProductForBroll(
      project.adBrief.useOriginalProductForBroll !== false
    );
  }, [
    project.id,
    project.adBrief.productName,
    project.adBrief.productHighlights,
    project.adBrief.ctaText,
    project.adBrief.adFormat,
    project.adBrief.useOriginalProductForBroll,
  ]);

  const [styleDraft, setStyleDraft] = useState(project.stylePrompt);
  useEffect(() => {
    setStyleDraft(project.stylePrompt);
  }, [project.id, project.stylePrompt]);

  const [scriptText, setScriptText] = useState(SAMPLE_SCRIPT);
  const [defaultMode, setDefaultMode] = useState<SceneMode>('chain_last_frame');
  const [defaultTransition, setDefaultTransition] = useState<TransitionType>('fade');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [importing, setImporting] = useState(false);

  const isTikTokMode = project.projectMode === 'tiktok-ad';

  const handleSwitchProjectMode = async (mode: ProjectMode) => {
    if (mode === project.projectMode) return;
    if (mode === 'tiktok-ad') {
      await onUpdateProject({
        projectMode: 'tiktok-ad',
        aspectRatio: '9:16',
      });
    } else {
      await onUpdateProject({ projectMode: 'general' });
    }
  };

  const persistAdBriefPatch = (patch: Partial<TikTokAdBrief>) => {
    void onUpdateProject({
      adBrief: {
        productName,
        productHighlights,
        ctaText,
        adFormat,
        useOriginalProductForBroll,
        ...patch,
      },
    });
  };

  const handleTestAttach = async () => {
    setTestingAttach(true);
    setAttachTestResult(null);
    try {
      const res = await onTestFlowAttach();
      setAttachTestResult(res);
    } finally {
      setTestingAttach(false);
    }
  };

  const handleQuickKeySave = async () => {
    const trimmed = quickKey.trim();
    if (!trimmed) return;
    setSavingQuickKey(true);
    try {
      await onSaveQuickGeminiKey(trimmed);
      setQuickKey('');
    } finally {
      setSavingQuickKey(false);
    }
  };

  const handleGeminiGenerate = async () => {
    if (!topic.trim()) return;
    setGeneratingAi(true);
    try {
      await onGenerateWithGemini({
        topic,
        sceneCount,
        defaultMode: aiMode,
        defaultTransition: aiTransition,
        replaceExisting: aiReplace,
        voiceStyle: aiVoiceStyle,
      });
    } finally {
      setGeneratingAi(false);
    }
  };

  const canGenerateTikTok =
    project.characterMediaIds.length > 0 ||
    project.productMediaIds.length > 0 ||
    Boolean(productName.trim() || productHighlights.trim() || extraNotes.trim());

  const handleTikTokAdGenerate = async () => {
    if (!canGenerateTikTok) return;
    setGeneratingAi(true);
    try {
      const brief: TikTokAdBrief = {
        productName: productName.trim(),
        productHighlights: productHighlights.trim(),
        ctaText: ctaText.trim(),
        adFormat,
        useOriginalProductForBroll,
      };
      await onGenerateTikTokAd({
        adBrief: brief,
        extraNotes: extraNotes.trim(),
        sceneCount,
        defaultMode: aiMode,
        defaultTransition: tiktokTransition,
        replaceExisting: aiReplace,
        voiceStyle: tiktokVoiceStyle,
      });
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleImport = async () => {
    if (!scriptText.trim()) return;
    setImporting(true);
    try {
      await onImportScript({
        scriptText,
        defaultMode,
        defaultDurationSec: 8,
        defaultTransition,
        replaceExisting,
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      {/* Provider switch */}
      <section className="space-y-1.5">
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Chế độ chạy
        </label>
        <div className="grid grid-cols-2 bg-[#161B28] border border-[#262E43] rounded-lg p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onUpdateProject({ provider: 'flow-tab' as ProviderType })}
            disabled={isBusy}
            className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              project.provider === 'flow-tab'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Google Flow Tab
          </button>
          <button
            type="button"
            onClick={() => onUpdateProject({ provider: 'mock-local' as ProviderType })}
            disabled={isBusy}
            className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              project.provider === 'mock-local'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Mock Simulator
          </button>
        </div>
      </section>

      {/* Gemini AI Storyboard Generator (General + TikTok Product Ad Mode) */}
      <section
        className={`rounded-xl border p-3 space-y-2.5 ${
          isTikTokMode
            ? 'border-pink-500/40 bg-gradient-to-b from-pink-950/30 via-[#151526] to-[#121726]'
            : 'border-indigo-500/35 bg-gradient-to-b from-indigo-950/35 to-[#121726]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {isTikTokMode ? (
              <ShoppingBag className="w-3.5 h-3.5 text-pink-400" />
            ) : (
              <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
            )}
            <span
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                isTikTokMode ? 'text-pink-200' : 'text-indigo-200'
              }`}
            >
              {isTikTokMode
                ? 'Quảng cáo TikTok (Nhân vật + Sản phẩm)'
                : 'Đề xuất cảnh tự động bằng Gemini AI'}
            </span>
          </div>
          {hasGeminiKey ? (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 shrink-0">
              Đã có Key
            </span>
          ) : (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[10px] text-amber-300 hover:text-amber-200 underline cursor-pointer shrink-0"
            >
              Mở Cài đặt
            </button>
          )}
        </div>

        {/* Mode selector: General vs TikTok Product Ad */}
        <div className="grid grid-cols-2 bg-[#0B0F1A] border border-[#252D44] rounded-lg p-0.5 text-[11px]">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSwitchProjectMode('general')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              !isTikTokMode
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wand2 className="w-3 h-3" />
            <span>Kịch bản thường</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSwitchProjectMode('tiktok-ad')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              isTikTokMode
                ? 'bg-gradient-to-r from-pink-600 to-violet-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShoppingBag className="w-3 h-3" />
            <span>Quảng cáo TikTok</span>
          </button>
        </div>

        {!hasGeminiKey && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 space-y-1.5">
            <div className="flex items-center gap-1 text-[11px] text-amber-200">
              <KeyRound className="w-3 h-3 shrink-0" />
              <span>Nhập nhanh Gemini API Key để tự động lên kịch bản:</span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="password"
                value={quickKey}
                onChange={(e) => setQuickKey(e.target.value)}
                placeholder="Dán Gemini API Key (AIza...)"
                className="flex-1 bg-[#0B0E17] border border-amber-500/30 rounded px-2 py-1 text-[11px] font-mono text-slate-100 focus:outline-none focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={() => void handleQuickKeySave()}
                disabled={savingQuickKey || !quickKey.trim()}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer"
              >
                {savingQuickKey ? '...' : 'Lưu'}
              </button>
            </div>
          </div>
        )}

        {!isTikTokMode ? (
          <>
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">
                Chủ đề / Ý tưởng video
              </label>
              <textarea
                rows={2}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Nhập chủ đề... VD: Khám phá Sài Gòn về đêm phong cách cyberpunk"
                className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Số cảnh</label>
                <select
                  value={sceneCount}
                  onChange={(e) => setSceneCount(Number(e.target.value))}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  {[3, 4, 5, 6, 8, 10, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} cảnh
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Kiểu tạo</label>
                <select
                  value={aiMode}
                  onChange={(e) => setAiMode(e.target.value as SceneMode)}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  <option value="image_to_video">Ảnh → Video</option>
                  <option value="chain_last_frame">Nối frame cuối</option>
                  <option value="ingredients_to_video">Ingredients (1 bước)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Chuyển cảnh</label>
                <select
                  value={aiTransition}
                  onChange={(e) => setAiTransition(e.target.value as TransitionType)}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  <option value="fade">Fade</option>
                  <option value="dissolve">Dissolve</option>
                  <option value="cut">Cut</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                Giọng đọc Tiếng Việt (chèn tự động vào Prompt Video)
              </label>
              <select
                value={aiVoiceStyle}
                onChange={(e) => setAiVoiceStyle(e.target.value as VietnameseVoiceStyle)}
                className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2 py-1.5 text-[11px] text-slate-200"
              >
                {VIETNAMESE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={aiReplace}
                onChange={(e) => setAiReplace(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Thay thế các scene hiện có</span>
            </label>

            <button
              type="button"
              onClick={() => void handleGeminiGenerate()}
              disabled={isBusy || generatingAi || !topic.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shadow-sm"
            >
              {generatingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              <span>
                {generatingAi ? 'Gemini đang lên kịch bản...' : 'Đề xuất cảnh bằng Gemini'}
              </span>
            </button>
          </>
        ) : (
          <div className="space-y-2.5">
            {/* 2-Column Character + Product Upload */}
            <div className="grid grid-cols-2 gap-2">
              {/* Character images */}
              <div className="rounded-lg border border-sky-500/30 bg-[#0D121F] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-300">
                    <UserRound className="w-3 h-3" />
                    <span>Nhân vật ({project.characterMediaIds.length}/2)</span>
                  </span>
                  <label className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-[10px] text-sky-200 cursor-pointer">
                    + Thêm
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      data-testid="character-upload-input"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          void onUploadCharacters(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>

                {project.characterMediaIds.length === 0 ? (
                  <label className="flex flex-col items-center justify-center gap-1 h-20 rounded-md border border-dashed border-[#2A344E] hover:border-sky-500/50 text-[10px] text-slate-400 text-center px-2 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-sky-400/80" />
                    <span>Thêm ảnh mẫu / KOL</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          void onUploadCharacters(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {project.characterMediaIds.map((mId) => (
                      <RefThumb
                        key={mId}
                        mediaId={mId}
                        badge="NV"
                        badgeClass="bg-sky-600/90 text-white"
                        onRemove={(id) => void onRemoveCharacter(id)}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Product / Object images */}
              <div className="rounded-lg border border-pink-500/30 bg-[#0D121F] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-pink-300">
                    <Package className="w-3 h-3" />
                    <span>Sản phẩm ({project.productMediaIds.length}/3)</span>
                  </span>
                  <label className="px-1.5 py-0.5 rounded bg-pink-500/15 hover:bg-pink-500/25 border border-pink-500/30 text-[10px] text-pink-200 cursor-pointer">
                    + Thêm
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      data-testid="product-upload-input"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          void onUploadProducts(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>

                {project.productMediaIds.length === 0 ? (
                  <label className="flex flex-col items-center justify-center gap-1 h-20 rounded-md border border-dashed border-[#2A344E] hover:border-pink-500/50 text-[10px] text-slate-400 text-center px-2 cursor-pointer">
                    <Package className="w-4 h-4 text-pink-400/80" />
                    <span>Thêm ảnh đồ vật / SP</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          void onUploadProducts(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {project.productMediaIds.map((mId) => (
                      <RefThumb
                        key={mId}
                        mediaId={mId}
                        badge="SP"
                        badgeClass="bg-pink-600/90 text-white"
                        onRemove={(id) => void onRemoveProduct(id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Direct Test Attach to Google Flow */}
            {(project.characterMediaIds.length > 0 ||
              project.productMediaIds.length > 0) && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={isBusy || testingAttach}
                  onClick={() => void handleTestAttach()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161C2E] hover:bg-[#1E2740] border border-indigo-500/35 disabled:opacity-50 text-[11px] font-medium text-indigo-200 cursor-pointer"
                >
                  {testingAttach ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Paperclip className="w-3 h-3 text-indigo-400" />
                  )}
                  <span>
                    {testingAttach
                      ? 'Đang thử gắn ảnh lên tab Flow (4 tầng)...'
                      : 'Thử gắn ảnh NV + SP lên tab Flow (kiểm tra trước)'}
                  </span>
                </button>
                {attachTestResult && (
                  <div
                    className={`rounded-lg px-2.5 py-1.5 border text-[10px] leading-snug ${
                      attachTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                    }`}
                  >
                    <div className="flex items-start gap-1.5">
                      {attachTestResult.ok && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      )}
                      <span>{attachTestResult.message}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Reference TikTok Video (Option B) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-300">
                  <Film className="w-3 h-3 text-pink-400" />
                  <span>Video TikTok mẫu (Tùy chọn — học nhịp dựng &amp; hook)</span>
                </span>
              </div>
              {project.referenceVideoMediaId ? (
                <RefVideoPreview
                  mediaId={project.referenceVideoMediaId}
                  onReplace={(file) => void onUploadReferenceVideo(file)}
                  onRemove={() => void onRemoveReferenceVideo()}
                />
              ) : (
                <label className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-dashed border-[#2E3752] hover:border-pink-500/50 bg-[#0D111C] text-[11px] text-slate-300 cursor-pointer">
                  <Film className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <span>Tải Video mẫu TikTok (.mp4, .webm, .mov)</span>
                  <input
                    type="file"
                    accept="video/*"
                    data-testid="ref-video-upload-input"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void onUploadReferenceVideo(f);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              )}
            </div>

            {/* Product & Ad Brief */}
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">
                  Tên sản phẩm (tuỳ chọn)
                </label>
                <input
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  onBlur={() => persistAdBriefPatch({ productName })}
                  placeholder="Để trống AI tự đọc từ ảnh"
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-pink-500"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">
                  Format quảng cáo
                </label>
                <select
                  value={adFormat}
                  onChange={(e) => {
                    const nextFmt = e.target.value as TikTokAdFormat;
                    setAdFormat(nextFmt);
                    persistAdBriefPatch({ adFormat: nextFmt });
                  }}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  {TIKTOK_AD_FORMAT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                Điểm nổi bật / Ưu đãi sản phẩm (USP)
              </label>
              <textarea
                rows={2}
                value={productHighlights}
                onChange={(e) => setProductHighlights(e.target.value)}
                onBlur={() => persistAdBriefPatch({ productHighlights })}
                placeholder="VD: Giữ lạnh 12h, vỏ thép chống rỉ, hôm nay giảm 40% + freeship..."
                className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-pink-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">
                  Lời kêu gọi (CTA)
                </label>
                <input
                  type="text"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  onBlur={() => persistAdBriefPatch({ ctaText })}
                  placeholder="Bấm giỏ hàng góc trái!"
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-pink-500"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">
                  Ghi chú bối cảnh (tuỳ chọn)
                </label>
                <input
                  type="text"
                  value={extraNotes}
                  onChange={(e) => setExtraNotes(e.target.value)}
                  placeholder="VD: Góc bàn làm việc sáng sủa"
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-pink-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Số cảnh</label>
                <select
                  value={sceneCount}
                  onChange={(e) => setSceneCount(Number(e.target.value))}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  {[3, 4, 5, 6, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} cảnh (~{n * 8}s)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Kiểu chạy Flow</label>
                <select
                  value={aiMode}
                  onChange={(e) => setAiMode(e.target.value as SceneMode)}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  <option value="image_to_video">2 bước: Ảnh → Video</option>
                  <option value="chain_last_frame">Nối frame cuối</option>
                  <option value="ingredients_to_video">1 bước: Ingredients</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Chuyển cảnh</label>
                <select
                  value={tiktokTransition}
                  onChange={(e) => setTiktokTransition(e.target.value as TransitionType)}
                  className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-1.5 py-1 text-[11px] text-slate-200"
                >
                  <option value="cut">Cut nhanh (TikTok)</option>
                  <option value="fade">Fade</option>
                  <option value="dissolve">Dissolve</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                Giọng đọc Tiếng Việt TikTok
              </label>
              <select
                value={tiktokVoiceStyle}
                onChange={(e) =>
                  setTiktokVoiceStyle(e.target.value as VietnameseVoiceStyle)
                }
                className="w-full bg-[#0E1320] border border-[#283149] rounded-lg px-2 py-1.5 text-[11px] text-slate-200"
              >
                {VIETNAMESE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              {aiMode === 'chain_last_frame' && (
                <p className="text-[10px] text-amber-300/90 leading-snug">
                  Mẹo: Nên dùng &quot;2 bước: Ảnh → Video&quot; để giữ mặt nhân vật &amp; bao bì sản phẩm chuẩn nhất qua mọi cảnh.
                </p>
              )}

              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useOriginalProductForBroll}
                  onChange={(e) => {
                    setUseOriginalProductForBroll(e.target.checked);
                    persistAdBriefPatch({
                      useOriginalProductForBroll: e.target.checked,
                    });
                  }}
                  className="accent-pink-500"
                />
                <span>
                  Cảnh B-roll sản phẩm dùng thẳng ảnh SP gốc (giữ 100% tem nhãn)
                </span>
              </label>

              <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={aiReplace}
                  onChange={(e) => setAiReplace(e.target.checked)}
                  className="accent-pink-500"
                />
                <span>Thay thế các scene hiện có</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void handleTikTokAdGenerate()}
              disabled={isBusy || generatingAi || !canGenerateTikTok}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-pink-600 via-fuchsia-600 to-indigo-600 hover:from-pink-500 hover:via-fuchsia-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-md"
            >
              {generatingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {generatingAi
                  ? 'Gemini Vision đang phân tích & lên kịch bản...'
                  : 'Tạo kịch bản TikTok (Gemini Vision)'}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Project config */}
      <section className="space-y-2.5">
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Tên dự án</label>
          <input
            type="text"
            defaultValue={project.name}
            key={project.id + '_name_' + project.name}
            onBlur={(e) => {
              const val = e.target.value.trim();
              if (val && val !== project.name) void onUpdateProject({ name: val });
            }}
            className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Tỉ lệ khung hình{' '}
              {project.aspectRatio === '9:16' && (
                <span className="text-[10px] text-pink-400 font-medium">· TikTok</span>
              )}
            </label>
            <select
              value={project.aspectRatio}
              disabled={isBusy}
              onChange={(e) =>
                void onUpdateProject({ aspectRatio: e.target.value as '16:9' | '9:16' })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="16:9">16:9 Ngang</option>
              <option value="9:16">9:16 Dọc (TikTok / Reels)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">FPS xuất video</label>
            <select
              value={project.fps}
              disabled={isBusy}
              onChange={(e) =>
                void onUpdateProject({ fps: Number(e.target.value) === 30 ? 30 : 24 })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1.5 text-xs text-slate-100"
            >
              <option value={24}>24 fps</option>
              <option value={30}>30 fps</option>
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] text-slate-400">
              Style Bible (nối tự động vào mọi cảnh)
            </label>
            {styleDraft.trim().length > 0 && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setStyleDraft('');
                  void onUpdateProject({ stylePrompt: '' });
                }}
                className="text-[10px] text-slate-400 hover:text-rose-400 cursor-pointer"
              >
                Xóa nhanh
              </button>
            )}
          </div>
          <textarea
            rows={2}
            value={styleDraft}
            placeholder="VD: Cinematic 35mm film, warm lighting, consistent character..."
            onChange={(e) => setStyleDraft(e.target.value)}
            onBlur={() => {
              if (styleDraft !== project.stylePrompt) {
                void onUpdateProject({ stylePrompt: styleDraft });
              }
            }}
            className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
      </section>

      {!isTikTokMode && (
        <>
          <div className="h-px bg-[#1E2436]" />

          {/* Reference Images (Character + Product unified in General mode) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ảnh tham chiếu (Nhân vật &amp; Đồ vật)
              </span>
              <div className="flex items-center gap-1">
                <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A2032] hover:bg-[#232B42] border border-[#2C354D] text-[10px] text-sky-200 cursor-pointer">
                  <UserRound className="w-3 h-3 text-sky-400" />
                  <span>+ Nhân vật</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        void onUploadCharacters(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
                <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A2032] hover:bg-[#232B42] border border-[#2C354D] text-[10px] text-pink-200 cursor-pointer">
                  <Package className="w-3 h-3 text-pink-400" />
                  <span>+ Sản phẩm</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        void onUploadProducts(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            {project.characterMediaIds.length === 0 &&
            project.productMediaIds.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Upload 1–2 ảnh nhân vật và/hoặc 1–3 ảnh đồ vật/sản phẩm để Flow giữ đồng bộ ngoại hình giữa các cảnh.
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-1.5">
                {project.characterMediaIds.map((mId) => (
                  <RefThumb
                    key={mId}
                    mediaId={mId}
                    badge="NV"
                    badgeClass="bg-sky-600/90 text-white"
                    onRemove={(id) => void onRemoveCharacter(id)}
                  />
                ))}
                {project.productMediaIds.map((mId) => (
                  <RefThumb
                    key={mId}
                    mediaId={mId}
                    badge="SP"
                    badgeClass="bg-pink-600/90 text-white"
                    onRemove={(id) => void onRemoveProduct(id)}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <div className="h-px bg-[#1E2436]" />

      {/* BGM & Subtitles */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5">
          <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161B28] hover:bg-[#1E2538] border border-[#262E43] text-xs text-slate-200 cursor-pointer truncate">
            <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">
              {project.bgmMediaId ? 'Đổi nhạc nền BGM' : 'Upload nhạc nền BGM'}
            </span>
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void onUploadBgm(f);
                  e.target.value = '';
                }
              }}
            />
          </label>
          {project.bgmMediaId && (
            <button
              type="button"
              onClick={() => void onRemoveBgm()}
              className="p-1.5 rounded-lg border border-[#262E43] text-slate-400 hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {project.bgmMediaId && (
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
              <span>Âm lượng BGM</span>
              <span className="font-mono">{Math.round(project.bgmVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.8}
              step={0.05}
              value={project.bgmVolume}
              onChange={(e) =>
                void onUpdateProject({ bgmVolume: Number(e.target.value) })
              }
              className="w-full accent-indigo-500"
            />
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={project.burnSubtitles}
            onChange={(e) =>
              void onUpdateProject({ burnSubtitles: e.target.checked })
            }
            className="accent-indigo-500"
          />
          <span>
            Ghép phụ đề từ &quot;Lời thoại&quot; lên video
            {project.aspectRatio === '9:16' && (
              <span className="text-[10px] text-pink-300 ml-1">(TikTok Safe-Zone)</span>
            )}
          </span>
        </label>
      </section>

      <div className="h-px bg-[#1E2436]" />

      {/* Bulk Script Splitter */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Nhập kịch bản chia nhiều Scene
          </span>
        </div>

        <textarea
          rows={5}
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          placeholder="Dán kịch bản (Cảnh 1:, từng đoạn, JSON hoặc CSV)..."
          className="w-full bg-[#161B28] border border-[#262E43] rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
        />

        <div className="grid grid-cols-2 gap-2">
          <select
            value={defaultMode}
            onChange={(e) => setDefaultMode(e.target.value as SceneMode)}
            className="bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1.5 text-[11px] text-slate-200"
          >
            <option value="chain_last_frame">Nối frame cuối (liền mạch)</option>
            <option value="image_to_video">Ảnh riêng → Video</option>
            <option value="ingredients_to_video">Ingredients (1 bước)</option>
            <option value="first_last_frame">Ảnh đầu + Ảnh cuối</option>
            <option value="text_to_video">Text → Video</option>
          </select>
          <select
            value={defaultTransition}
            onChange={(e) => setDefaultTransition(e.target.value as TransitionType)}
            className="bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1.5 text-[11px] text-slate-200"
          >
            <option value="cut">Cắt cứng (Cut)</option>
            <option value="fade">Fade</option>
            <option value="dissolve">Dissolve</option>
          </select>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={replaceExisting}
            onChange={(e) => setReplaceExisting(e.target.checked)}
            className="accent-indigo-500"
          />
          <span>Thay thế toàn bộ scene hiện có</span>
        </label>

        <button
          type="button"
          onClick={() => void handleImport()}
          disabled={isBusy || importing || !scriptText.trim()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{importing ? 'Đang tách...' : 'Chia thành các Scene'}</span>
        </button>
      </section>
    </div>
  );
}
