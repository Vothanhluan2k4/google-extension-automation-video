import { Download, Film, Terminal } from 'lucide-react';
import { getMediaBlob } from '../../shared/storage-db';
import type { LogEntry, Project, Scene } from '../../shared/types';
import { useMediaUrl } from '../useMediaUrl';

interface ExportTabProps {
  project: Project;
  scenes: Scene[];
  logs: LogEntry[];
}

async function triggerDownload(url: string, filename: string): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.downloads?.download) {
    try {
      await chrome.downloads.download({ url, filename, saveAs: false });
      return;
    } catch {
      // Fallback to anchor
    }
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

export function ExportTab({ project, scenes, logs }: ExportTabProps) {
  const finalVideoUrl = useMediaUrl(project.finalVideoMediaId);
  const ext = project.finalVideoExt ?? 'webm';

  const handleDownloadClip = async (scene: Scene, idx: number) => {
    const media = await getMediaBlob(scene.videoMediaId);
    if (!media) return;
    const url = URL.createObjectURL(media.blob);
    await triggerDownload(url, `scene_${idx + 1}_${media.filename}`);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <div className="p-3.5 space-y-4">
      {/* Final Video Player */}
      <section className="rounded-xl border border-[#22283A] bg-[#121622] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Film className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-semibold text-white">Video Hoàn Chỉnh</span>
          </div>
          {finalVideoUrl && (
            <button
              onClick={() =>
                void triggerDownload(
                  finalVideoUrl,
                  `${project.name.replace(/\s+/g, '_')}_final.${ext}`
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Tải về (.{ext})</span>
            </button>
          )}
        </div>

        {finalVideoUrl ? (
          <video
            key={project.finalVideoMediaId}
            src={finalVideoUrl}
            controls
            className="w-full rounded-lg bg-black max-h-64"
          />
        ) : (
          <div className="rounded-lg border border-dashed border-[#273047] p-5 text-center text-xs text-slate-500">
            Chưa xuất video hoàn chỉnh. Sau khi tất cả Scene có clip, bấm nút{' '}
            <strong className="text-slate-300">3. Ghép Video</strong> ở thanh dưới cùng.
          </div>
        )}
      </section>

      {/* Individual Clips */}
      <section className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Clip từng Scene ({scenes.filter((s) => s.videoMediaId).length}/{scenes.length})
        </div>
        <div className="space-y-1.5">
          {scenes.map((s, idx) => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#121622] border border-[#22283A] text-xs"
            >
              <span className="truncate text-slate-200">
                #{idx + 1} {s.title}
              </span>
              {s.videoMediaId ? (
                <button
                  onClick={() => void handleDownloadClip(s, idx)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1B2235] hover:bg-[#252E47] text-[11px] text-indigo-300 cursor-pointer shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>Tải</span>
                </button>
              ) : (
                <span className="text-[10px] text-slate-500 shrink-0">Chưa có</span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Logs Console */}
      <section className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Terminal className="w-3.5 h-3.5" />
          <span>Nhật ký chạy ({logs.length})</span>
        </div>
        <div className="h-44 rounded-xl border border-[#22283A] bg-[#080A0F] p-2.5 overflow-y-auto font-mono text-[10px] space-y-1">
          {logs.length === 0 ? (
            <div className="text-slate-600">Chưa có nhật ký...</div>
          ) : (
            logs.map((l) => {
              const cls =
                l.level === 'error'
                  ? 'text-rose-400'
                  : l.level === 'warn'
                    ? 'text-amber-300'
                    : l.level === 'success'
                      ? 'text-emerald-400'
                      : 'text-slate-300';
              return (
                <div key={l.id} className="flex gap-1.5">
                  <span className="text-slate-600 shrink-0">
                    {new Date(l.timestamp).toLocaleTimeString('vi-VN')}
                  </span>
                  <span className={cls}>{l.message}</span>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
