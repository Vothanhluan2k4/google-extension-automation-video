import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Video as VideoIcon,
} from 'lucide-react';
import type {
  AspectRatio,
  Scene,
  SceneAdBeat,
  SceneMode,
  SceneStatus,
  SceneSubjectFocus,
  TransitionType,
} from '../../shared/types';
import { useMediaUrl } from '../useMediaUrl';

interface StoryboardTabProps {
  scenes: Scene[];
  aspectRatio: AspectRatio;
  hasProductImage?: boolean;
  activeSceneId: string | null;
  isBusy: boolean;
  onAddScene: () => Promise<void>;
  onUpdateScene: (sceneId: string, patch: Partial<Scene>) => Promise<void>;
  onDeleteScene: (sceneId: string) => Promise<void>;
  onMoveScene: (index: number, dir: -1 | 1) => Promise<void>;
  onRegenerate: (sceneId: string, target: 'image' | 'video') => Promise<void>;
  onUploadSceneImage: (sceneId: string, file: File) => Promise<void>;
  onUseOriginalProductImage?: (sceneId: string) => Promise<void>;
}

const AD_BEAT_BADGE: Record<SceneAdBeat, { label: string; cls: string }> = {
  hook: { label: 'HOOK', cls: 'bg-pink-500/15 text-pink-300 border-pink-500/40' },
  problem: { label: 'NỖI ĐAU', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  demo: { label: 'DEMO', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40' },
  benefit: { label: 'LỢI ÍCH', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' },
  cta: { label: 'CTA', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/40' },
};

const STATUS_BADGE: Record<SceneStatus, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ tạo', cls: 'bg-slate-800 text-slate-300 border-slate-700' },
  IMAGE_GENERATING: {
    label: 'Tạo ảnh...',
    cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40',
  },
  IMAGE_READY: {
    label: 'Đã có ảnh',
    cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  },
  VIDEO_GENERATING: {
    label: 'Tạo video...',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  VIDEO_READY: {
    label: 'Xong video',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  FAILED: { label: 'Lỗi', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40' },
};

function SceneCardItem({
  scene,
  aspectRatio,
  hasProductImage,
  index,
  total,
  isBusy,
  isActive,
  onUpdate,
  onDelete,
  onMove,
  onRegenerate,
  onUploadImage,
  onUseOriginalProduct,
}: {
  scene: Scene;
  aspectRatio: AspectRatio;
  hasProductImage?: boolean;
  index: number;
  total: number;
  isBusy: boolean;
  isActive: boolean;
  onUpdate: (sceneId: string, patch: Partial<Scene>) => Promise<void>;
  onDelete: (sceneId: string) => Promise<void>;
  onMove: (index: number, dir: -1 | 1) => Promise<void>;
  onRegenerate: (sceneId: string, target: 'image' | 'video') => Promise<void>;
  onUploadImage: (sceneId: string, file: File) => Promise<void>;
  onUseOriginalProduct?: (sceneId: string) => Promise<void>;
}) {
  const imageUrl = useMediaUrl(scene.imageMediaId);
  const videoUrl = useMediaUrl(scene.videoMediaId);
  const badge = STATUS_BADGE[scene.status];
  const beatBadge = scene.adBeat ? AD_BEAT_BADGE[scene.adBeat] : null;
  const isGenerating =
    scene.status === 'IMAGE_GENERATING' || scene.status === 'VIDEO_GENERATING';
  const isChainedFollowup = scene.mode === 'chain_last_frame' && index > 0;
  const isIngredientsMode = scene.mode === 'ingredients_to_video';
  const mediaBoxClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-44 mx-auto rounded-lg bg-[#0B0D12] border border-[#22283A] overflow-hidden flex items-center justify-center'
      : 'aspect-video rounded-lg bg-[#0B0D12] border border-[#22283A] overflow-hidden flex items-center justify-center';

  return (
    <div
      className={`rounded-xl border bg-[#121622] overflow-hidden ${
        isActive
          ? 'border-indigo-500 shadow-[0_0_0_1px_rgba(99,102,241,0.4)]'
          : 'border-[#22283A]'
      }`}
    >
      {/* Header */}
      <div className="px-3 py-2 bg-[#161B2A] border-b border-[#22283A] flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="px-1.5 py-0.5 rounded bg-[#0E121C] border border-[#283048] font-mono text-[10px] text-indigo-300 shrink-0">
            #{index + 1}
          </span>
          {beatBadge && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold shrink-0 ${beatBadge.cls}`}
            >
              {beatBadge.label}
            </span>
          )}
          <input
            type="text"
            defaultValue={scene.title}
            key={scene.id + scene.title}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== scene.title) void onUpdate(scene.id, { title: v });
            }}
            className="bg-transparent text-xs font-medium text-slate-100 focus:outline-none focus:bg-[#0E121C] px-1 py-0.5 rounded min-w-0 flex-1 truncate"
          />
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-medium shrink-0 ${badge.cls}`}
          >
            {isGenerating && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
            {badge.label}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => void onMove(index, -1)}
            disabled={isBusy || index === 0}
            className="p-1 rounded text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            onClick={() => void onMove(index, 1)}
            disabled={isBusy || index === total - 1}
            className="p-1 rounded text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
          <button
            onClick={() => void onDelete(scene.id)}
            disabled={isBusy}
            className="p-1 rounded text-slate-400 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-3 space-y-2.5">
        {/* Media previews */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <div className="text-[10px] text-slate-400 flex items-center gap-1">
              <ImageIcon className="w-3 h-3 text-sky-400" />
              <span className="truncate">
                {isIngredientsMode
                  ? 'Ingredients (NV + SP)'
                  : isChainedFollowup
                    ? 'Frame nối cảnh trước'
                    : 'Ảnh Keyframe'}
              </span>
            </div>
            <div className={mediaBoxClass}>
              {imageUrl ? (
                <img src={imageUrl} alt={scene.title} className="w-full h-full object-cover" />
              ) : (
                <span className="text-[10px] text-slate-600 px-1.5 text-center">
                  {isIngredientsMode
                    ? 'Gửi thẳng ảnh NV/SP tạo video'
                    : isChainedFollowup
                      ? 'Tự trích từ clip trước'
                      : 'Chưa có ảnh'}
                </span>
              )}
            </div>
            <div className="flex gap-1">
              {scene.mode !== 'text_to_video' &&
                !isChainedFollowup &&
                !isIngredientsMode && (
                  <button
                    onClick={() => void onRegenerate(scene.id, 'image')}
                    disabled={isBusy}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-[#1B2133] hover:bg-[#242C44] border border-[#2B3550] text-[10px] text-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Tạo lại</span>
                  </button>
                )}
              <label className="inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-[#1B2133] hover:bg-[#242C44] border border-[#2B3550] text-[10px] text-slate-300 cursor-pointer">
                <Upload className="w-2.5 h-2.5" />
                <span>Tải ảnh</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void onUploadImage(scene.id, f);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>
            {hasProductImage && onUseOriginalProduct && !isIngredientsMode && (
              <button
                type="button"
                onClick={() => void onUseOriginalProduct(scene.id)}
                disabled={isBusy}
                title="Dùng trực tiếp ảnh Sản phẩm gốc làm Keyframe cho cảnh này"
                className="w-full inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-pink-500/10 hover:bg-pink-500/20 border border-pink-500/30 text-[10px] text-pink-200 disabled:opacity-40 cursor-pointer"
              >
                <Package className="w-2.5 h-2.5" />
                <span>Dùng ảnh SP gốc</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-[10px] text-slate-400 flex items-center gap-1">
              <VideoIcon className="w-3 h-3 text-emerald-400" />
              <span>Clip (~{scene.durationSec}s)</span>
            </div>
            <div className={mediaBoxClass}>
              {videoUrl ? (
                <video src={videoUrl} controls className="w-full h-full object-cover" />
              ) : (
                <span className="text-[10px] text-slate-600 px-1.5 text-center">
                  Chưa có video
                </span>
              )}
            </div>
            <button
              onClick={() => void onRegenerate(scene.id, 'video')}
              disabled={isBusy}
              className="w-full inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-[#1B2133] hover:bg-[#242C44] border border-[#2B3550] text-[10px] text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>Tạo lại video</span>
            </button>
          </div>
        </div>

        {/* Mode / Transition / Duration */}
        <div className="grid grid-cols-3 gap-1.5">
          <select
            value={scene.mode}
            disabled={isBusy}
            onChange={(e) =>
              void onUpdate(scene.id, { mode: e.target.value as SceneMode })
            }
            className="bg-[#171C2A] border border-[#262E43] rounded-md px-1.5 py-1 text-[11px] text-slate-200"
          >
            <option value="image_to_video">Ảnh → Video</option>
            <option value="chain_last_frame">Nối frame cuối</option>
            <option value="ingredients_to_video">Ingredients (1 bước)</option>
            <option value="first_last_frame">Đầu + Cuối</option>
            <option value="text_to_video">Text → Video</option>
          </select>
          <select
            value={scene.transition}
            disabled={isBusy}
            onChange={(e) =>
              void onUpdate(scene.id, { transition: e.target.value as TransitionType })
            }
            className="bg-[#171C2A] border border-[#262E43] rounded-md px-1.5 py-1 text-[11px] text-slate-200"
          >
            <option value="cut">Cut</option>
            <option value="fade">Fade</option>
            <option value="dissolve">Dissolve</option>
          </select>
          <input
            type="number"
            min={3}
            max={10}
            defaultValue={scene.durationSec}
            key={scene.id + '_dur_' + scene.durationSec}
            onBlur={(e) => {
              const v = Math.max(3, Math.min(10, Number(e.target.value) || 8));
              if (v !== scene.durationSec) void onUpdate(scene.id, { durationSec: v });
            }}
            className="bg-[#171C2A] border border-[#262E43] rounded-md px-2 py-1 text-[11px] font-mono text-slate-200"
          />
        </div>

        {/* Reference subject focus per scene */}
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
          <span className="shrink-0">Ảnh tham chiếu cảnh này:</span>
          <select
            value={scene.subjectFocus}
            disabled={isBusy}
            aria-label="Đối tượng tham chiếu"
            onChange={(e) =>
              void onUpdate(scene.id, {
                subjectFocus: e.target.value as SceneSubjectFocus,
              })
            }
            className="flex-1 bg-[#171C2A] border border-[#262E43] rounded-md px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="both">Nhân vật + Sản phẩm</option>
            <option value="product">Chỉ Sản phẩm (B-roll cận cảnh)</option>
            <option value="character">Chỉ Nhân vật</option>
          </select>
        </div>

        <textarea
          rows={2}
          defaultValue={scene.imagePrompt}
          key={scene.id + '_imgp'}
          onBlur={(e) => {
            if (e.target.value !== scene.imagePrompt) {
              void onUpdate(scene.id, { imagePrompt: e.target.value });
            }
          }}
          placeholder="Image Prompt (tạo ảnh keyframe)..."
          className="w-full bg-[#171C2A] border border-[#262E43] rounded-md px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
        />

        <textarea
          rows={2}
          defaultValue={scene.videoPrompt}
          key={scene.id + '_vidp'}
          onBlur={(e) => {
            if (e.target.value !== scene.videoPrompt) {
              void onUpdate(scene.id, { videoPrompt: e.target.value });
            }
          }}
          placeholder="Video Prompt (chuyển động, góc máy)..."
          className="w-full bg-[#171C2A] border border-[#262E43] rounded-md px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
        />

        <input
          type="text"
          defaultValue={scene.narration}
          key={scene.id + '_nar'}
          onBlur={(e) => {
            if (e.target.value !== scene.narration) {
              void onUpdate(scene.id, { narration: e.target.value });
            }
          }}
          placeholder="Lời thoại / Phụ đề..."
          className="w-full bg-[#171C2A] border border-[#262E43] rounded-md px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
        />

        {scene.errorMessage && (
          <div className="rounded bg-rose-500/10 border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300">
            {scene.errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}

export function StoryboardTab({
  scenes,
  aspectRatio,
  hasProductImage,
  activeSceneId,
  isBusy,
  onAddScene,
  onUpdateScene,
  onDeleteScene,
  onMoveScene,
  onRegenerate,
  onUploadSceneImage,
  onUseOriginalProductImage,
}: StoryboardTabProps) {
  const imageReady = scenes.filter(
    (s, idx) =>
      Boolean(s.imageMediaId) ||
      s.mode === 'text_to_video' ||
      s.mode === 'ingredients_to_video' ||
      (s.mode === 'chain_last_frame' && idx > 0)
  ).length;
  const videoReady = scenes.filter((s) => Boolean(s.videoMediaId)).length;
  const totalSec = scenes.reduce((acc, s) => acc + (s.durationSec || 8), 0);

  return (
    <div className="p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-white">
            {scenes.length} cảnh · ~{totalSec}s
          </span>
          <span className="px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 font-mono text-[10px] text-sky-300">
            Ảnh {imageReady}/{scenes.length}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 font-mono text-[10px] text-emerald-300">
            Video {videoReady}/{scenes.length}
          </span>
        </div>

        <button
          onClick={() => void onAddScene()}
          disabled={isBusy}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#192033] hover:bg-[#222B44] border border-[#2C3654] text-[11px] font-medium text-slate-100 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-indigo-400" />
          <span>Thêm Scene</span>
        </button>
      </div>

      {scenes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#273047] p-6 text-center space-y-2">
          <p className="text-xs text-slate-300 font-medium">
            Chưa có scene nào trong dự án
          </p>
          <p className="text-[11px] text-slate-500">
            Chuyển sang tab "Kịch bản" để dán kịch bản và tự động chia nhiều cảnh, hoặc bấm "Thêm Scene".
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {scenes.map((scene, idx) => (
            <SceneCardItem
              key={scene.id}
              scene={scene}
              aspectRatio={aspectRatio}
              hasProductImage={hasProductImage}
              index={idx}
              total={scenes.length}
              isBusy={isBusy}
              isActive={activeSceneId === scene.id}
              onUpdate={onUpdateScene}
              onDelete={onDeleteScene}
              onMove={onMoveScene}
              onRegenerate={onRegenerate}
              onUploadImage={onUploadSceneImage}
              onUseOriginalProduct={onUseOriginalProductImage}
            />
          ))}
        </div>
      )}
    </div>
  );
}
