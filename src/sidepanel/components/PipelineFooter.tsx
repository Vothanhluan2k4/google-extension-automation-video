import {
  AlertTriangle,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  Square,
  Video,
  X,
  Zap,
} from 'lucide-react';
import type { RunStatusSnapshot, Scene } from '../../shared/types';

interface PipelineFooterProps {
  scenes: Scene[];
  runStatus: RunStatusSnapshot;
  onRunFullAuto: () => void;
  onRunImages: () => void;
  onRunVideos: () => void;
  onAssemble: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}

export function PipelineFooter({
  scenes,
  runStatus,
  onRunFullAuto,
  onRunImages,
  onRunVideos,
  onAssemble,
  onPause,
  onResume,
  onCancel,
}: PipelineFooterProps) {
  const isRunning =
    runStatus.phase === 'RUNNING_IMAGES' ||
    runStatus.phase === 'RUNNING_VIDEOS' ||
    runStatus.phase === 'ASSEMBLING';
  const isPaused = runStatus.phase === 'PAUSED_FOR_USER';
  const allVideosReady =
    scenes.length > 0 && scenes.every((s) => Boolean(s.videoMediaId));

  return (
    <section
      aria-label="Điều khiển chạy quy trình"
      className="border-t border-[#22283A] bg-[#10141E] shrink-0"
    >
      {isPaused && (
        <div className="px-3 py-2.5 bg-amber-500/10 border-b border-amber-500/30 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-[11px] text-amber-200 leading-snug">
              {runStatus.pauseReason}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onResume}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Tiếp tục (Resume)</span>
            </button>
            <button
              onClick={onCancel}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1D2333] text-slate-300 text-xs cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Hủy</span>
            </button>
          </div>
        </div>
      )}

      {runStatus.progress && (
        <div className="px-3 py-1.5 bg-indigo-500/10 border-b border-indigo-500/20 flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-indigo-300 truncate">
            {runStatus.progress.currentLabel}
          </span>
          <span className="text-[11px] font-mono text-indigo-200 shrink-0">
            {runStatus.progress.completed}/{runStatus.progress.total}
          </span>
        </div>
      )}

      <div className="p-2.5 space-y-1.5">
        <button
          onClick={onRunFullAuto}
          disabled={isRunning || isPaused || scenes.length === 0}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-indigo-600 via-violet-600 to-emerald-600 hover:from-indigo-500 hover:via-violet-500 hover:to-emerald-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer shadow-md"
        >
          <Zap className="w-3.5 h-3.5 shrink-0" />
          <span>Tự Động Chạy Trọn Bộ (Ảnh → Video → Ghép)</span>
        </button>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={onRunImages}
            disabled={isRunning || isPaused || scenes.length === 0}
            className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-[#1B2235] hover:bg-[#252E47] border border-[#2F3A59] disabled:opacity-40 text-slate-100 text-[11px] font-medium cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="truncate">1. Tạo Ảnh</span>
          </button>

          <button
            onClick={onRunVideos}
            disabled={isRunning || isPaused || scenes.length === 0}
            className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[11px] font-medium cursor-pointer"
          >
            <Video className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">2. Tạo Video</span>
          </button>

          <button
            onClick={onAssemble}
            disabled={isRunning || isPaused || !allVideosReady}
            className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-medium cursor-pointer"
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">3. Ghép Video</span>
          </button>
        </div>
      </div>

      {isRunning && (
        <div className="px-2.5 pb-2.5 flex gap-1.5">
          <button
            onClick={onPause}
            className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-amber-600/20 border border-amber-500/40 text-amber-200 text-xs cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>Tạm dừng</span>
          </button>
          <button
            onClick={onCancel}
            className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-200 text-xs cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Dừng hẳn</span>
          </button>
        </div>
      )}
    </section>
  );
}
