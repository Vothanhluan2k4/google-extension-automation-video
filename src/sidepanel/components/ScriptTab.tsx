import { useState } from 'react';
import { FileText, ImagePlus, Music, Sparkles, Trash2 } from 'lucide-react';
import type { Project, ProviderType, SceneMode, TransitionType } from '../../shared/types';
import { useMediaUrl } from '../useMediaUrl';

interface ScriptTabProps {
  project: Project;
  isBusy: boolean;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
  onUploadReferences: (files: FileList) => Promise<void>;
  onRemoveReference: (mediaId: string) => Promise<void>;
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
  onRemove,
}: {
  mediaId: string;
  onRemove: (id: string) => void;
}) {
  const url = useMediaUrl(mediaId);
  return (
    <div className="relative group rounded-lg overflow-hidden border border-[#262E43] aspect-square bg-[#161B28]">
      {url && <img src={url} alt="ref" className="w-full h-full object-cover" />}
      <button
        onClick={() => onRemove(mediaId)}
        title="Xóa ảnh tham chiếu"
        className="absolute top-1 right-1 p-1 rounded bg-black/75 text-slate-200 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
      >
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  );
}

export function ScriptTab({
  project,
  isBusy,
  onUpdateProject,
  onUploadReferences,
  onRemoveReference,
  onUploadBgm,
  onRemoveBgm,
  onImportScript,
}: ScriptTabProps) {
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
    <div className="p-3.5 space-y-4">
      {/* Provider switch */}
      <section className="space-y-1.5">
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Chế độ chạy
        </label>
        <div className="grid grid-cols-2 bg-[#161B28] border border-[#262E43] rounded-lg p-0.5 text-xs">
          <button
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
            <label className="block text-[11px] text-slate-400 mb-1">Tỉ lệ khung hình</label>
            <select
              value={project.aspectRatio}
              disabled={isBusy}
              onChange={(e) =>
                void onUpdateProject({ aspectRatio: e.target.value as '16:9' | '9:16' })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="16:9">16:9 Ngang</option>
              <option value="9:16">9:16 Dọc</option>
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
          <label className="block text-[11px] text-slate-400 mb-1">
            Style Bible (nối tự động vào mọi cảnh)
          </label>
          <textarea
            rows={2}
            defaultValue={project.stylePrompt}
            key={project.id + '_style'}
            placeholder="VD: Cinematic 35mm film, warm lighting, consistent character..."
            onBlur={(e) => {
              if (e.target.value !== project.stylePrompt) {
                void onUpdateProject({ stylePrompt: e.target.value });
              }
            }}
            className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
      </section>

      <div className="h-px bg-[#1E2436]" />

      {/* Reference Images */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Ảnh tham chiếu (Nhân vật)
          </span>
          <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A2032] hover:bg-[#232B42] border border-[#2C354D] text-[11px] text-slate-200 cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5 text-indigo-400" />
            <span>Thêm ảnh</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void onUploadReferences(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </label>
        </div>

        {project.referenceMediaIds.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Upload 1–3 ảnh nhân vật để Flow giữ đồng bộ ngoại hình giữa các cảnh.
          </p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5">
            {project.referenceMediaIds.map((mId) => (
              <RefThumb
                key={mId}
                mediaId={mId}
                onRemove={(id) => void onRemoveReference(id)}
              />
            ))}
          </div>
        )}
      </section>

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
          <span>Ghép phụ đề từ "Lời thoại" lên video</span>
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
