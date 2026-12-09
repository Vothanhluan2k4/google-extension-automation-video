import { useState } from 'react';
import {
  FileText,
  ImagePlus,
  Music,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Project, SceneMode, TransitionType } from '../types';

interface ProjectSidebarProps {
  project: Project;
  isBusy: boolean;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
  onUploadReferences: (files: FileList) => Promise<void>;
  onRemoveReference: (path: string) => Promise<void>;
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

export function ProjectSidebar({
  project,
  isBusy,
  onUpdateProject,
  onUploadReferences,
  onRemoveReference,
  onUploadBgm,
  onRemoveBgm,
  onImportScript,
}: ProjectSidebarProps) {
  const [scriptText, setScriptText] = useState(SAMPLE_SCRIPT);
  const [defaultMode, setDefaultMode] = useState<SceneMode>('chain_last_frame');
  const [defaultTransition, setDefaultTransition] = useState<TransitionType>('fade');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [importing, setImporting] = useState(false);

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
    <aside className="w-full lg:w-[330px] xl:w-[360px] border-b lg:border-b-0 lg:border-r border-[#22283A] bg-[#0F131C] overflow-y-auto shrink-0 p-4 space-y-5">
      {/* Project settings */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Cấu hình Project
          </h2>
          <span className="text-[11px] font-mono text-slate-500">
            {project.aspectRatio} · {project.fps}fps
          </span>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Tên dự án</label>
          <input
            type="text"
            defaultValue={project.name}
            key={project.id + project.name}
            onBlur={(e) => {
              const val = e.target.value.trim();
              if (val && val !== project.name) onUpdateProject({ name: val });
            }}
            className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tỉ lệ khung hình</label>
            <select
              value={project.aspectRatio}
              disabled={isBusy}
              onChange={(e) =>
                onUpdateProject({ aspectRatio: e.target.value as '16:9' | '9:16' })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              <option value="16:9">16:9 Ngang (YouTube)</option>
              <option value="9:16">9:16 Dọc (Shorts/TikTok)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">FPS xuất video</label>
            <select
              value={project.fps}
              disabled={isBusy}
              onChange={(e) =>
                onUpdateProject({ fps: Number(e.target.value) === 30 ? 30 : 24 })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              <option value={24}>24 fps (Điện ảnh)</option>
              <option value={30}>30 fps (Mượt)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Style Bible (nối tự động vào mọi cảnh)
          </label>
          <textarea
            rows={2}
            defaultValue={project.stylePrompt}
            key={project.id + '_style'}
            placeholder="VD: Cinematic 35mm film, warm golden hour lighting, ultra detailed, consistent character..."
            onBlur={(e) => {
              if (e.target.value !== project.stylePrompt) {
                onUpdateProject({ stylePrompt: e.target.value });
              }
            }}
            className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 resize-y"
          />
        </div>
      </section>

      <div className="h-px bg-[#1E2436]" />

      {/* Reference Images */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Ảnh tham chiếu (Nhân vật/Style)
          </h2>
          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1A2032] hover:bg-[#232B42] border border-[#2C354D] text-[11px] text-slate-200 cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5 text-indigo-400" />
            <span>Thêm ảnh</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadReferences(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </label>
        </div>

        {project.referenceImageUrls.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Chưa có ảnh tham chiếu. Upload 1–3 ảnh nhân vật để Flow giữ mặt đồng bộ giữa các cảnh.
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {project.referenceImageUrls.map((ref) => (
              <div
                key={ref.path}
                className="relative group rounded-lg overflow-hidden border border-[#262E43] aspect-square bg-[#161B28]"
              >
                <img src={ref.url} alt="ref" className="w-full h-full object-cover" />
                <button
                  onClick={() => onRemoveReference(ref.path)}
                  title="Xóa ảnh tham chiếu"
                  className="absolute top-1 right-1 p-1 rounded bg-black/70 text-slate-200 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="h-px bg-[#1E2436]" />

      {/* Audio & Subtitles */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Nhạc nền & Phụ đề
        </h2>
        <div className="flex items-center gap-2">
          <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161B28] hover:bg-[#1E2538] border border-[#262E43] text-xs text-slate-200 cursor-pointer truncate">
            <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">
              {project.bgmPath ? 'Đổi nhạc nền (.mp3/.wav)' : 'Upload nhạc nền BGM'}
            </span>
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onUploadBgm(file);
                  e.target.value = '';
                }
              }}
            />
          </label>
          {project.bgmPath && (
            <button
              onClick={onRemoveBgm}
              title="Gỡ nhạc nền"
              className="p-1.5 rounded-lg border border-[#262E43] text-slate-400 hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {project.bgmPath && (
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Âm lượng nhạc nền</span>
              <span className="font-mono">{Math.round(project.bgmVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.8}
              step={0.05}
              value={project.bgmVolume}
              onChange={(e) => onUpdateProject({ bgmVolume: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={project.burnSubtitles}
            onChange={(e) => onUpdateProject({ burnSubtitles: e.target.checked })}
            className="rounded border-[#262E43] bg-[#161B28] accent-indigo-500"
          />
          <span>Ghép phụ đề từ "Lời thoại" lên video (.srt)</span>
        </label>
      </section>

      <div className="h-px bg-[#1E2436]" />

      {/* Bulk Script Splitter */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-indigo-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Nhập kịch bản chia nhiều Scene
          </h2>
        </div>

        <textarea
          rows={6}
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          placeholder="Dán kịch bản (tách theo dòng trống, Cảnh 1:, JSON hoặc CSV)..."
          className="w-full bg-[#161B28] border border-[#262E43] rounded-lg p-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 resize-y"
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Chế độ mặc định</label>
            <select
              value={defaultMode}
              onChange={(e) => setDefaultMode(e.target.value as SceneMode)}
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="chain_last_frame">Nối frame cuối (liền mạch)</option>
              <option value="image_to_video">Ảnh riêng → Video (Cắt cảnh)</option>
              <option value="first_last_frame">Ảnh đầu + Ảnh cuối</option>
              <option value="text_to_video">Text → Video trực tiếp</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Chuyển cảnh</label>
            <select
              value={defaultTransition}
              onChange={(e) => setDefaultTransition(e.target.value as TransitionType)}
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="cut">Cắt cứng (Cut)</option>
              <option value="fade">Mờ dần (Fade)</option>
              <option value="dissolve">Hòa tan (Dissolve)</option>
            </select>
          </div>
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
          onClick={handleImport}
          disabled={isBusy || importing || !scriptText.trim()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{importing ? 'Đang tách kịch bản...' : 'Chia thành các Scene'}</span>
        </button>

        <div className="text-[10px] text-slate-500 flex items-center gap-1">
          <Upload className="w-3 h-3" />
          <span>Mỗi scene mặc định 8–10s, sau đó nối lại thành video dài.</span>
        </div>
      </section>
    </aside>
  );
}
