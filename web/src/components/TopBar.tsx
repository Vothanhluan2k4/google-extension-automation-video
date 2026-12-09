import {
  Chrome,
  Film,
  FolderPlus,
  Settings,
  Trash2,
} from 'lucide-react';
import type { BrowserStatus, Project, ProviderType } from '../types';

interface TopBarProps {
  projects: Project[];
  activeProject: Project | null;
  browserStatus: BrowserStatus;
  isBusy: boolean;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onChangeProvider: (provider: ProviderType) => void;
  onOpenBrowser: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  projects,
  activeProject,
  browserStatus,
  isBusy,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onChangeProvider,
  onOpenBrowser,
  onOpenSettings,
}: TopBarProps) {
  const browserBadge = !browserStatus.isOpen
    ? { dot: 'bg-slate-500', text: 'Chrome: Chưa mở', cls: 'border-slate-700/80 text-slate-300' }
    : browserStatus.needsLogin
      ? { dot: 'bg-amber-400 animate-pulse', text: 'Chrome: Cần đăng nhập Google', cls: 'border-amber-500/40 text-amber-300 bg-amber-500/10' }
      : { dot: 'bg-emerald-400', text: 'Chrome: Đã mở Flow', cls: 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10' };

  return (
    <header className="h-14 border-b border-[#22283A] bg-[#10131C] px-4 flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
            <Film className="w-4 h-4" />
          </div>
          <div className="leading-tight hidden sm:block">
            <div className="font-semibold text-sm tracking-tight text-white">FlowStudio</div>
            <div className="text-[10px] font-mono text-slate-400">flow.google.com</div>
          </div>
        </div>

        <div className="h-5 w-px bg-[#22283A] mx-1 hidden sm:block" />

        <div className="flex items-center gap-1.5 min-w-0">
          <select
            value={activeProject?.id ?? ''}
            onChange={(e) => onSelectProject(e.target.value)}
            disabled={isBusy}
            className="bg-[#171C2A] border border-[#272E42] rounded-lg px-2.5 py-1.5 text-sm text-slate-100 max-w-[220px] truncate focus:outline-none focus:border-indigo-500"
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
            title="Tạo dự án mới"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Tạo Project</span>
          </button>

          {activeProject && projects.length > 1 && (
            <button
              onClick={() => onDeleteProject(activeProject.id)}
              disabled={isBusy}
              title="Xóa dự án hiện tại"
              className="p-1.5 rounded-lg border border-[#272E42] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {activeProject && (
          <div className="hidden lg:flex items-center bg-[#171C2A] border border-[#272E42] rounded-lg p-0.5 text-xs">
            <button
              onClick={() => onChangeProvider('flow-web')}
              disabled={isBusy}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                activeProject.provider === 'flow-web'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Google Flow Web
            </button>
            <button
              onClick={() => onChangeProvider('mock-local')}
              disabled={isBusy}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                activeProject.provider === 'mock-local'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Mock Simulator
            </button>
          </div>
        )}

        <div
          className={`hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs ${browserBadge.cls}`}
        >
          <span className={`w-2 h-2 rounded-full ${browserBadge.dot}`} />
          <span>{browserBadge.text}</span>
        </div>

        <button
          onClick={onOpenBrowser}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A2030] hover:bg-[#232B40] border border-[#2E3750] text-slate-100 text-xs font-medium transition-colors cursor-pointer"
        >
          <Chrome className="w-3.5 h-3.5 text-sky-400" />
          <span>{browserStatus.isOpen ? 'Mở tab Flow' : 'Mở Chrome Flow'}</span>
        </button>

        <button
          onClick={onOpenSettings}
          title="Cài đặt & Quét DOM Flow"
          className="p-2 rounded-lg bg-[#1A2030] hover:bg-[#232B40] border border-[#2E3750] text-slate-300 transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
