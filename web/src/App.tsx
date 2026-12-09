import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, subscribeEvents } from './api';
import { PipelineDock } from './components/PipelineDock';
import { ProjectSidebar } from './components/ProjectSidebar';
import { SceneCard } from './components/SceneCard';
import { SettingsModal } from './components/SettingsModal';
import { TopBar } from './components/TopBar';
import type {
  BrowserStatus,
  LogEntry,
  Project,
  ProviderType,
  RunStatusSnapshot,
  Scene,
  SceneMode,
  TransitionType,
} from './types';

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [browserStatus, setBrowserStatus] = useState<BrowserStatus>({
    isOpen: false,
    currentUrl: null,
    needsLogin: false,
    pageTitle: null,
    chromePath: null,
  });
  const [runStatus, setRunStatus] = useState<RunStatusSnapshot>({
    phase: 'IDLE',
    activeProjectId: null,
    activeSceneId: null,
    resumePhase: null,
    pauseReason: null,
    pauseScreenshotUrl: null,
    startedAt: null,
    progress: null,
  });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const loadProjectDetail = useCallback(async (projectId: string) => {
    const detail = await api.getProject(projectId);
    setActiveProject(detail);
    setScenes(detail.scenes ?? []);
  }, []);

  const bootstrap = useCallback(async () => {
    let list = await api.listProjects();
    if (list.length === 0) {
      const created = await api.createProject({
        name: 'Video Google Flow #1',
        aspectRatio: '16:9',
        fps: 24,
        provider: 'flow-web',
      });
      list = [created];
    }
    setProjects(list);
    await loadProjectDetail(list[0].id);
  }, [loadProjectDetail]);

  useEffect(() => {
    void bootstrap().catch((err) => {
      showToast(`Lỗi tải dữ liệu: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, [bootstrap, showToast]);

  useEffect(() => {
    const unsub = subscribeEvents({
      onInit: ({ runStatus: rs, browserStatus: bs, logs: initialLogs }) => {
        setRunStatus(rs);
        setBrowserStatus(bs);
        setLogs(initialLogs);
      },
      onLog: (entry) => {
        setLogs((prev) => [...prev.slice(-199), entry]);
      },
      onSceneUpdated: (updated) => {
        setScenes((prev) =>
          prev.some((s) => s.id === updated.id)
            ? prev.map((s) => (s.id === updated.id ? updated : s))
            : prev
        );
      },
      onProjectUpdated: (updated) => {
        setActiveProject((curr) =>
          curr && curr.id === updated.id ? { ...curr, ...updated } : curr
        );
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
        );
      },
      onRunStatus: (rs) => {
        setRunStatus(rs);
      },
      onBrowserStatus: (bs) => {
        setBrowserStatus(bs);
      },
    });
    return unsub;
  }, []);

  const isBusy =
    runStatus.phase === 'RUNNING_IMAGES' ||
    runStatus.phase === 'RUNNING_VIDEOS' ||
    runStatus.phase === 'ASSEMBLING';

  const handleCreateProject = async () => {
    const name = window.prompt('Nhập tên dự án mới:', `Dự án Flow #${projects.length + 1}`);
    if (!name) return;
    const created = await api.createProject({ name, provider: activeProject?.provider ?? 'flow-web' });
    setProjects((prev) => [created, ...prev]);
    await loadProjectDetail(created.id);
  };

  const handleDeleteProject = async (id: string) => {
    if (!window.confirm('Xóa dự án này và toàn bộ scene bên trong?')) return;
    await api.deleteProject(id);
    const list = await api.listProjects();
    setProjects(list);
    if (list.length > 0) {
      await loadProjectDetail(list[0].id);
    }
  };

  const handleUpdateProject = async (patch: Partial<Project>) => {
    if (!activeProject) return;
    const updated = await api.updateProject(activeProject.id, patch);
    setActiveProject((curr) => (curr ? { ...curr, ...updated } : updated));
    setProjects((prev) =>
      prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
    );
  };

  const handleChangeProvider = async (provider: ProviderType) => {
    await handleUpdateProject({ provider });
    showToast(
      provider === 'mock-local'
        ? 'Đã chuyển sang Mock Simulator (chạy offline với FFmpeg).'
        : 'Đã chuyển sang Google Flow Web (Chrome automation).'
    );
  };

  const handleOpenBrowser = async () => {
    try {
      const st = await api.openBrowser();
      setBrowserStatus(st);
      if (st.needsLogin) {
        showToast('Hãy đăng nhập tài khoản Google trên cửa sổ Chrome vừa mở.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportScript = async (payload: {
    scriptText: string;
    defaultMode: SceneMode;
    defaultDurationSec: number;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
  }) => {
    if (!activeProject) return;
    const res = await api.importScenes(activeProject.id, payload);
    setScenes(res.scenes);
    showToast(`Đã tạo ${res.importedCount} scene từ kịch bản.`);
  };

  const handleAddScene = async () => {
    if (!activeProject) return;
    const created = await api.addScene(activeProject.id, {
      title: `Scene ${scenes.length + 1}`,
      durationSec: 8,
      mode: scenes.length === 0 ? 'image_to_video' : 'chain_last_frame',
    });
    setScenes((prev) => [...prev, created]);
  };

  const handleUpdateScene = async (sceneId: string, patch: Partial<Scene>) => {
    const updated = await api.updateScene(sceneId, patch);
    setScenes((prev) => prev.map((s) => (s.id === sceneId ? updated : s)));
  };

  const handleDeleteScene = async (sceneId: string) => {
    await api.deleteScene(sceneId);
    if (activeProject) await loadProjectDetail(activeProject.id);
  };

  const handleMoveScene = async (index: number, dir: -1 | 1) => {
    if (!activeProject) return;
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= scenes.length) return;
    const next = [...scenes];
    const [item] = next.splice(index, 1);
    next.splice(targetIdx, 0, item);
    const reordered = await api.reorderScenes(
      activeProject.id,
      next.map((s) => s.id)
    );
    setScenes(reordered);
  };

  const handleRegenerateScene = async (sceneId: string, target: 'image' | 'video') => {
    try {
      await api.regenerateScene(sceneId, target);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUploadSceneImage = async (
    sceneId: string,
    file: File,
    slot: 'start' | 'end'
  ) => {
    const updated = await api.uploadSceneImage(sceneId, file, slot);
    setScenes((prev) => prev.map((s) => (s.id === sceneId ? updated : s)));
  };

  const imageReadyCount = scenes.filter(
    (s, idx) => Boolean(s.imageUrl) || s.mode === 'text_to_video' || (s.mode === 'chain_last_frame' && idx > 0)
  ).length;
  const videoReadyCount = scenes.filter((s) => Boolean(s.videoUrl)).length;
  const totalSec = scenes.reduce((sum, s) => sum + (s.durationSec || 8), 0);

  return (
    <div className="h-screen flex flex-col bg-[#0B0D12] text-slate-100 overflow-hidden">
      <TopBar
        projects={projects}
        activeProject={activeProject}
        browserStatus={browserStatus}
        isBusy={isBusy}
        onSelectProject={(id) => void loadProjectDetail(id)}
        onCreateProject={() => void handleCreateProject()}
        onDeleteProject={(id) => void handleDeleteProject(id)}
        onChangeProvider={(p) => void handleChangeProvider(p)}
        onOpenBrowser={() => void handleOpenBrowser()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {activeProject ? (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          <ProjectSidebar
            project={activeProject}
            isBusy={isBusy}
            onUpdateProject={handleUpdateProject}
            onUploadReferences={async (files) => {
              const updated = await api.uploadReferences(activeProject.id, files);
              setActiveProject((curr) => (curr ? { ...curr, ...updated } : updated));
            }}
            onRemoveReference={async (path) => {
              const updated = await api.removeReference(activeProject.id, path);
              setActiveProject((curr) => (curr ? { ...curr, ...updated } : updated));
            }}
            onUploadBgm={async (file) => {
              const updated = await api.uploadBgm(activeProject.id, file);
              setActiveProject((curr) => (curr ? { ...curr, ...updated } : updated));
              showToast('Đã tải lên nhạc nền BGM.');
            }}
            onRemoveBgm={async () => {
              const updated = await api.removeBgm(activeProject.id);
              setActiveProject((curr) => (curr ? { ...curr, ...updated } : updated));
            }}
            onImportScript={handleImportScript}
          />

          <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Workspace Header */}
            <div className="px-5 py-3 border-b border-[#1E2436] bg-[#0D1018] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-sm font-semibold text-white">
                  Storyboard ({scenes.length} cảnh · ~{totalSec}s)
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/30 font-mono text-[11px] text-sky-300">
                  Ảnh: {imageReadyCount}/{scenes.length}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 font-mono text-[11px] text-emerald-300">
                  Video: {videoReadyCount}/{scenes.length}
                </span>
              </div>
              <button
                onClick={() => void handleAddScene()}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#192033] hover:bg-[#222B44] border border-[#2C3654] text-xs font-medium text-slate-100 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-400" />
                <span>Thêm Scene</span>
              </button>
            </div>

            {/* Scene List */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {scenes.length === 0 ? (
                <div className="h-64 rounded-2xl border border-dashed border-[#273047] flex flex-col items-center justify-center text-center p-6">
                  <p className="text-sm text-slate-300 font-medium mb-1">
                    Chưa có scene nào trong dự án này
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mb-4">
                    Hãy dán kịch bản ở cột bên trái và bấm "Chia thành các Scene" hoặc bấm nút Thêm Scene bên trên.
                  </p>
                  <button
                    onClick={() => void handleAddScene()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tạo Scene đầu tiên</span>
                  </button>
                </div>
              ) : (
                scenes.map((scene, idx) => (
                  <SceneCard
                    key={scene.id}
                    scene={scene}
                    index={idx}
                    total={scenes.length}
                    isBusy={isBusy}
                    isActiveScene={runStatus.activeSceneId === scene.id}
                    onUpdate={handleUpdateScene}
                    onDelete={handleDeleteScene}
                    onMove={handleMoveScene}
                    onRegenerate={handleRegenerateScene}
                    onUploadImage={handleUploadSceneImage}
                  />
                ))
              )}
            </div>
          </main>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
          Đang tải workspace...
        </div>
      )}

      {activeProject && (
        <PipelineDock
          project={activeProject}
          scenes={scenes}
          runStatus={runStatus}
          logs={logs}
          onRunImages={() => {
            void api.runImages(activeProject.id).catch((err) => {
              showToast(err instanceof Error ? err.message : String(err));
            });
          }}
          onRunVideos={() => {
            void api.runVideos(activeProject.id).catch((err) => {
              showToast(err instanceof Error ? err.message : String(err));
            });
          }}
          onAssemble={() => {
            void api
              .assembleVideo(activeProject.id)
              .then((updated) => {
                setActiveProject((curr) => (curr ? { ...curr, ...updated } : updated));
                showToast('Đã ghép xong video hoàn chỉnh!');
              })
              .catch((err) => {
                showToast(err instanceof Error ? err.message : String(err));
              });
          }}
          onPause={() => void api.pauseRun()}
          onResume={() => {
            void api.resumeRun().catch((err) => {
              showToast(err instanceof Error ? err.message : String(err));
            });
          }}
          onCancel={() => void api.cancelRun()}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onToast={showToast}
      />

      {toast && (
        <div className="fixed top-16 right-4 z-50 max-w-sm bg-[#181E2E] border border-indigo-500/40 text-slate-100 text-xs px-4 py-2.5 rounded-xl shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
