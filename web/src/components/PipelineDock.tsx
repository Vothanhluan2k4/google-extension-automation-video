import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  Square,
  Terminal,
  Video,
  X,
} from 'lucide-react';
import type { LogEntry, Project, RunStatusSnapshot, Scene } from '../types';

interface PipelineDockProps {
  project: Project;
  scenes: Scene[];
  runStatus: RunStatusSnapshot;
  logs: LogEntry[];
  onRunImages: () => void;
  onRunVideos: () => void;
  onAssemble: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}

export function PipelineDock({
  project,
  scenes,
  runStatus,
  logs,
  onRunImages,
  onRunVideos,
  onAssemble,
  onPause,
  onResume,
  onCancel,
}: PipelineDockProps) {
  const [showLogs, setShowLogs] = useState(false);
  const [showFinalModal, setShowFinalModal] = useState(false);

  const isRunning =
    runStatus.phase === 'RUNNING_IMAGES' ||
    runStatus.phase === 'RUNNING_VIDEOS' ||
    runStatus.phase === 'ASSEMBLING';
  const isPaused = runStatus.phase === 'PAUSED_FOR_USER';
  const allVideosReady =
    scenes.length > 0 && scenes.every((s) => Boolean(s.videoUrl));

  return (
    <>
      <div className="border-t border-[#22283A] bg-[#10141E] shrink-0">
        {/* Pause Banner */}
        {isPaused && (
          <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-amber-200">
                  Tạm dừng chờ bạn kiểm tra trên Chrome
                </div>
                <div className="text-xs text-amber-300/80 break-words">
                  {runStatus.pauseReason}
                </div>
              </div>
              {runStatus.pauseScreenshotUrl && (
                <a
                  href={runStatus.pauseScreenshotUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 border border-amber-500/40 rounded overflow-hidden hover:opacity-85"
                >
                  <img
                    src={runStatus.pauseScreenshotUrl}
                    alt="Màn hình lúc tạm dừng"
                    className="h-12 w-20 object-cover"
                  />
                </a>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={onResume}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Tiếp tục (Resume)</span>
              </button>
              <button
                onClick={onCancel}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D2333] hover:bg-[#272F45] text-slate-300 text-xs cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Hủy</span>
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Live Log Drawer */}
        {showLogs && (
          <div className="h-44 border-b border-[#22283A] bg-[#090B10] px-4 py-2 overflow-y-auto font-mono text-[11px] space-y-1">
            {logs.length === 0 ? (
              <div className="text-slate-600">Chưa có nhật ký hoạt động...</div>
            ) : (
              logs.map((entry) => {
                const color =
                  entry.level === 'error'
                    ? 'text-rose-400'
                    : entry.level === 'warn'
                      ? 'text-amber-300'
                      : entry.level === 'success'
                        ? 'text-emerald-400'
                        : 'text-slate-300';
                return (
                  <div key={entry.id} className="flex gap-2">
                    <span className="text-slate-600 shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString('vi-VN')}
                    </span>
                    <span className={color}>{entry.message}</span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Action Bar */}
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onRunImages}
              disabled={isRunning || isPaused || scenes.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C2336] hover:bg-[#252E47] border border-[#2F3A59] disabled:opacity-40 text-slate-100 text-xs font-medium transition-colors cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
              <span>1. Tạo hàng loạt Ảnh</span>
            </button>

            <button
              onClick={onRunVideos}
              disabled={isRunning || isPaused || scenes.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" />
              <span>2. Tạo hàng loạt Video</span>
            </button>

            <button
              onClick={onAssemble}
              disabled={isRunning || isPaused || !allVideosReady}
              title={
                allVideosReady
                  ? 'Ghép toàn bộ clip thành video hoàn chỉnh'
                  : 'Cần hoàn thành video cho tất cả scene trước khi ghép'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              <span>3. Ghép Video hoàn chỉnh</span>
            </button>

            {isRunning && (
              <>
                <button
                  onClick={onPause}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-amber-600/20 border border-amber-500/40 text-amber-200 text-xs cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Tạm dừng</span>
                </button>
                <button
                  onClick={onCancel}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-200 text-xs cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Dừng</span>
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {runStatus.progress && (
              <div className="text-xs font-mono text-indigo-300 bg-indigo-500/10 border border-indigo-500/30 px-2.5 py-1 rounded-md">
                {runStatus.progress.currentLabel} ({runStatus.progress.completed}/
                {runStatus.progress.total})
              </div>
            )}

            {project.finalVideoUrl && (
              <button
                onClick={() => setShowFinalModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-medium cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Xem Video Hoàn Chỉnh</span>
              </button>
            )}

            <button
              onClick={() => setShowLogs((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#171C2A] hover:bg-[#1F2638] border border-[#272E42] text-slate-300 text-xs cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-slate-400" />
              <span>Logs ({logs.length})</span>
              {showLogs ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Final Video Player Modal */}
      {showFinalModal && project.finalVideoUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121622] border border-[#262E43] rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[#22283A] flex items-center justify-between">
              <div className="font-semibold text-sm text-white">
                Video Hoàn Chỉnh — {project.name}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={project.finalVideoUrl}
                  download={`${project.name.replace(/\s+/g, '_')}_final.mp4`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải xuống MP4</span>
                </a>
                <button
                  onClick={() => setShowFinalModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E2538] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-black flex items-center justify-center">
              <video
                src={`${project.finalVideoUrl}?t=${encodeURIComponent(project.updatedAt)}`}
                controls
                autoPlay
                className="max-h-[72vh] w-full rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
