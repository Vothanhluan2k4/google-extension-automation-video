import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  Video as VideoIcon,
} from 'lucide-react';
import type { Scene, SceneMode, SceneStatus, TransitionType } from '../types';

interface SceneCardProps {
  scene: Scene;
  index: number;
  total: number;
  isBusy: boolean;
  isActiveScene: boolean;
  onUpdate: (sceneId: string, patch: Partial<Scene>) => Promise<void>;
  onDelete: (sceneId: string) => Promise<void>;
  onMove: (index: number, dir: -1 | 1) => Promise<void>;
  onRegenerate: (sceneId: string, target: 'image' | 'video') => Promise<void>;
  onUploadImage: (sceneId: string, file: File, slot: 'start' | 'end') => Promise<void>;
}

const STATUS_BADGE: Record<SceneStatus, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ tạo', cls: 'bg-slate-800 text-slate-300 border-slate-700' },
  IMAGE_GENERATING: { label: 'Đang tạo ảnh...', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40' },
  IMAGE_READY: { label: 'Đã có ảnh', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40' },
  VIDEO_GENERATING: { label: 'Đang tạo video...', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  VIDEO_READY: { label: 'Xong video', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' },
  FAILED: { label: 'Lỗi', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40' },
};

export function SceneCard({
  scene,
  index,
  total,
  isBusy,
  isActiveScene,
  onUpdate,
  onDelete,
  onMove,
  onRegenerate,
  onUploadImage,
}: SceneCardProps) {
  const badge = STATUS_BADGE[scene.status];
  const isGenerating =
    scene.status === 'IMAGE_GENERATING' || scene.status === 'VIDEO_GENERATING';
  const isChainedFollowup = scene.mode === 'chain_last_frame' && index > 0;

  return (
    <div
      className={`rounded-xl border bg-[#121622] transition-colors overflow-hidden ${
        isActiveScene
          ? 'border-indigo-500 shadow-[0_0_0_1px_rgba(99,102,241,0.4)]'
          : 'border-[#22283A] hover:border-[#313A54]'
      }`}
    >
      {/* Card Header */}
      <div className="px-4 py-2.5 bg-[#161B2A] border-b border-[#22283A] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="px-2 py-0.5 rounded bg-[#0E121C] border border-[#283048] font-mono text-xs text-indigo-300 shrink-0">
            #{index + 1}
          </span>
          <input
            type="text"
            defaultValue={scene.title}
            key={scene.id + scene.title}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== scene.title) onUpdate(scene.id, { title: v });
            }}
            className="bg-transparent text-sm font-medium text-slate-100 focus:outline-none focus:bg-[#0E121C] px-1.5 py-0.5 rounded min-w-[160px] flex-1"
          />
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium shrink-0 ${badge.cls}`}
          >
            {isGenerating && <Loader2 className="w-3 h-3 animate-spin" />}
            {badge.label}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => onMove(index, -1)}
            disabled={isBusy || index === 0}
            title="Di chuyển lên"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#232A3F] disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onMove(index, 1)}
            disabled={isBusy || index === total - 1}
            title="Di chuyển xuống"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#232A3F] disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onDelete(scene.id)}
            disabled={isBusy}
            title="Xóa Scene"
            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-30 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-4 grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Visual Previews */}
        <div className="xl:col-span-5 grid grid-cols-2 gap-3">
          {/* Keyframe Image Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <ImageIcon className="w-3 h-3 text-sky-400" />
                {isChainedFollowup ? 'Frame nối từ cảnh trước' : 'Ảnh Keyframe'}
              </span>
            </div>
            <div className="aspect-video rounded-lg bg-[#0B0D12] border border-[#22283A] overflow-hidden flex items-center justify-center relative">
              {scene.imageUrl ? (
                <img
                  src={`${scene.imageUrl}?t=${encodeURIComponent(scene.updatedAt)}`}
                  alt={scene.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[11px] text-slate-600 px-2 text-center">
                  {isChainedFollowup
                    ? 'Tự động trích từ clip trước khi chạy Video'
                    : scene.mode === 'text_to_video'
                      ? 'Không dùng ảnh đầu'
                      : 'Chưa có ảnh'}
                </span>
              )}
            </div>
            <div className="flex gap-1.5">
              {scene.mode !== 'text_to_video' && !isChainedFollowup && (
                <button
                  onClick={() => onRegenerate(scene.id, 'image')}
                  disabled={isBusy}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#1B2133] hover:bg-[#242C44] border border-[#2B3550] text-[11px] text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Tạo lại ảnh</span>
                </button>
              )}
              <label className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#1B2133] hover:bg-[#242C44] border border-[#2B3550] text-[11px] text-slate-300 cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>Tải ảnh</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onUploadImage(scene.id, f, 'start');
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>
          </div>

          {/* Video Clip Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <VideoIcon className="w-3 h-3 text-emerald-400" />
                Clip Video (~{scene.durationSec}s)
              </span>
            </div>
            <div className="aspect-video rounded-lg bg-[#0B0D12] border border-[#22283A] overflow-hidden flex items-center justify-center">
              {scene.videoUrl ? (
                <video
                  src={`${scene.videoUrl}?t=${encodeURIComponent(scene.updatedAt)}`}
                  controls
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[11px] text-slate-600 px-2 text-center">
                  Chưa có clip video
                </span>
              )}
            </div>
            <button
              onClick={() => onRegenerate(scene.id, 'video')}
              disabled={isBusy}
              className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#1B2133] hover:bg-[#242C44] border border-[#2B3550] text-[11px] text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Tạo lại video</span>
            </button>
          </div>
        </div>

        {/* Right: Controls & Prompts */}
        <div className="xl:col-span-7 space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Chế độ tạo
              </label>
              <select
                value={scene.mode}
                disabled={isBusy}
                onChange={(e) =>
                  onUpdate(scene.id, { mode: e.target.value as SceneMode })
                }
                className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2 py-1 text-xs text-slate-200"
              >
                <option value="image_to_video">Ảnh → Video</option>
                <option value="chain_last_frame">Nối frame cuối cảnh trước</option>
                <option value="first_last_frame">Ảnh đầu + Ảnh cuối</option>
                <option value="text_to_video">Text → Video</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Chuyển cảnh vào
              </label>
              <select
                value={scene.transition}
                disabled={isBusy}
                onChange={(e) =>
                  onUpdate(scene.id, { transition: e.target.value as TransitionType })
                }
                className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2 py-1 text-xs text-slate-200"
              >
                <option value="cut">Cắt cứng (Cut)</option>
                <option value="fade">Fade</option>
                <option value="dissolve">Dissolve</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Thời lượng (giây)
              </label>
              <input
                type="number"
                min={3}
                max={10}
                defaultValue={scene.durationSec}
                key={scene.id + '_dur_' + scene.durationSec}
                onBlur={(e) => {
                  const val = Math.max(3, Math.min(10, Number(e.target.value) || 8));
                  if (val !== scene.durationSec) onUpdate(scene.id, { durationSec: val });
                }}
                className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2 py-1 text-xs font-mono text-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Image Prompt (Tạo ảnh keyframe)
              </label>
              <textarea
                rows={2}
                defaultValue={scene.imagePrompt}
                key={scene.id + '_imgp'}
                onBlur={(e) => {
                  if (e.target.value !== scene.imagePrompt) {
                    onUpdate(scene.id, { imagePrompt: e.target.value });
                  }
                }}
                placeholder="Mô tả khung hình tĩnh..."
                className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Video Prompt (Chuyển động & góc máy)
              </label>
              <textarea
                rows={2}
                defaultValue={scene.videoPrompt}
                key={scene.id + '_vidp'}
                onBlur={(e) => {
                  if (e.target.value !== scene.videoPrompt) {
                    onUpdate(scene.id, { videoPrompt: e.target.value });
                  }
                }}
                placeholder="Mô tả chuyển động, camera pan/zoom..."
                className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {scene.mode === 'first_last_frame' && (
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                End Frame Prompt (Ảnh kết thúc cảnh)
              </label>
              <input
                type="text"
                defaultValue={scene.endImagePrompt}
                key={scene.id + '_endp'}
                onBlur={(e) => {
                  if (e.target.value !== scene.endImagePrompt) {
                    onUpdate(scene.id, { endImagePrompt: e.target.value });
                  }
                }}
                placeholder="Mô tả khung hình cuối của scene..."
                className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2.5 py-1 text-xs text-slate-200"
              />
            </div>
          )}

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
              Lời thoại / Phụ đề (.srt)
            </label>
            <input
              type="text"
              defaultValue={scene.narration}
              key={scene.id + '_nar'}
              onBlur={(e) => {
                if (e.target.value !== scene.narration) {
                  onUpdate(scene.id, { narration: e.target.value });
                }
              }}
              placeholder="Nội dung phụ đề hiện ở cảnh này..."
              className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-2.5 py-1 text-xs text-slate-200"
            />
          </div>

          {scene.errorMessage && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300">
              {scene.errorMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
