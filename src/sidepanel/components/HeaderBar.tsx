import { ExternalLink, Film, FolderPlus, Trash2 } from 'lucide-react';
import type { FlowTabInfo, Project } from '../../shared/types';

interface HeaderBarProps {
  projects: Project[];
  activeProject: Project | null;
  flowTab: FlowTabInfo;
  isBusy: boolean;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onOpenFlow: () => void;
}

export function HeaderBar({
  projects,
  activeProject,
  flowTab,
  isBusy,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onOpenFlow,
}: HeaderBarProps) {
  const statusDot = !flowTab.found
    ? 'bg-slate-500'
    : flowTab.needsLogin
      ? 'bg-amber-400 animate-pulse'
      : 'bg-emerald-400';

  const statusText = !flowTab.found
    ? 'Chưa mở Flow'
    : flowTab.needsLogin
      ? 'Cần đăng nhập'
      : 'Đã nối Flow';

  return (
    <header className="border-b border-[#22283A] bg-[#10131C] px-3 py-2.5 space-y-2 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shrink-0">
            <Film className="w-3.5 h-3.5" />
          </div>
          <div className="leading-tight">
            <div className="text-xs font-semibold text-white">FlowStudio Ext</div>
            <div className="text-[10px] font-mono text-slate-400">flow.google.com</div>
          </div>
        </div>

        <button
          onClick={onOpenFlow}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#171C2A] hover:bg-[#1F273B] border border-[#2B344D] text-[11px] text-slate-200 cursor-pointer shrink-0"
          title="Mở hoặc chuyển sang tab Google Flow"
        >
          <span className={`w-2 h-2 rounded-full ${statusDot}`} />
          <span>{statusText}</span>
          <ExternalLink className="w-3 h-3 text-sky-400" />
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <select
          value={activeProject?.id ?? ''}
          onChange={(e) => onSelectProject(e.target.value)}
          disabled={isBusy}
          className="flex-1 min-w-0 bg-[#171C2A] border border-[#272E42] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 truncate focus:outline-none focus:border-indigo-500"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <button
          onClick={onCreateProject}
          disabled={isBusy}
          title="Tạo Project mới"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shrink-0"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Mới</span>
        </button>

        {activeProject && projects.length > 1 && (
          <button
            onClick={() => onDeleteProject(activeProject.id)}
            disabled={isBusy}
            title="Xóa Project"
            className="p-1.5 rounded-lg border border-[#272E42] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </header>
  );
}
