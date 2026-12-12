import { useCallback, useEffect, useRef, useState } from 'react';
import {
  generateStoryboardWithGemini,
  generateTikTokAdStoryboardWithGemini,
  type VietnameseVoiceStyle,
} from '../shared/gemini-planner';
import { splitScriptToScenes } from '../shared/script-splitter';
import {
  DEFAULT_SETTINGS,
  createProject,
  createScene,
  deleteMediaBlob,
  deleteProject,
  deleteScene,
  getMediaBlob,
  getProject,
  listProjects,
  listScenes,
  loadSettings,
  reorderScenes,
  resetStuckStatuses,
  saveMediaBlob,
  saveSettings,
  updateProject,
  updateScene,
} from '../shared/storage-db';
import type {
  AppSettings,
  FlowTabInfo,
  LogEntry,
  Project,
  RunStatusSnapshot,
  Scene,
  SceneMode,
  TikTokAdBrief,
  TransitionType,
} from '../shared/types';
import { ExportTab } from './components/ExportTab';
import { HeaderBar } from './components/HeaderBar';
import { PipelineFooter } from './components/PipelineFooter';
import { ScriptTab } from './components/ScriptTab';
import { SettingsTab } from './components/SettingsTab';
import { StoryboardTab } from './components/StoryboardTab';
import {
  ExtensionOrchestrator,
  openOrFocusFlowTab,
  queryFlowTab,
  testFlowImageAttachment,
} from './orchestrator';

type TabKey = 'script' | 'storyboard' | 'export' | 'settings';

export default function App() {
  const [tab, setTab] = useState<TabKey>('script');
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [flowTab, setFlowTab] = useState<FlowTabInfo>({
    found: false,
    tabId: null,
    url: null,
    title: null,
    needsLogin: false,
  });
  const [runStatus, setRunStatus] = useState<RunStatusSnapshot>({
    phase: 'IDLE',
    activeProjectId: null,
    activeSceneId: null,
    resumePhase: null,
    pauseReason: null,
    progress: null,
  });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  const orchestratorRef = useRef<ExtensionOrchestrator | null>(null);
  if (!orchestratorRef.current) {
    orchestratorRef.current = new ExtensionOrchestrator({
      onStatus: (s) => setRunStatus(s),
      onLog: (entry) => setLogs((prev) => [...prev.slice(-199), entry]),
      onSceneChanged: (updated) => {
        setScenes((prev) =>
          prev.some((s) => s.id === updated.id)
            ? prev.map((s) => (s.id === updated.id ? updated : s))
            : prev
        );
      },
      onProjectChanged: (updated) => {
        setActiveProject((curr) =>
          curr && curr.id === updated.id ? updated : curr
        );
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p))
        );
      },
      onAutoComplete: () => {
        setTab('export');
        showToast('Đã tự động tạo ảnh, tạo video và ghép hoàn chỉnh!');
      },
    });
  }

  const loadProjectDetail = useCallback(async (projectId: string) => {
    await resetStuckStatuses(projectId);
    const p = await getProject(projectId);
    const sc = await listScenes(projectId);
    setActiveProject(p);
    setScenes(sc);
  }, []);

  useEffect(() => {
    void (async () => {
      const [loadedSettings, initialProjects] = await Promise.all([
        loadSettings(),
        listProjects(),
      ]);
      setSettings(loadedSettings);
      let list = initialProjects;
      if (list.length === 0) {
        const first = await createProject({
          name: 'Video Google Flow #1',
          aspectRatio: '16:9',
          fps: 24,
          provider: 'flow-tab',
        });
        list = [first];
      }
      setProjects(list);
      await loadProjectDetail(list[0].id);
    })();
  }, [loadProjectDetail]);

  useEffect(() => {
    const refreshFlow = () => {
      void queryFlowTab().then(setFlowTab).catch(() => {});
    };
    refreshFlow();
    const timer = setInterval(refreshFlow, 3000);
    return () => clearInterval(timer);
  }, []);

  const isBusy =
    runStatus.phase === 'RUNNING_IMAGES' ||
    runStatus.phase === 'RUNNING_VIDEOS' ||
    runStatus.phase === 'ASSEMBLING';

  const handleCreateProject = async () => {
    const name = window.prompt(
      'Tên dự án mới:',
      `Dự án Flow #${projects.length + 1}`
    );
    if (!name) return;
    const created = await createProject({
      name,
      provider: activeProject?.provider ?? 'flow-tab',
    });
    setProjects((prev) => [created, ...prev]);
    await loadProjectDetail(created.id);
  };

  const handleDeleteProject = async (id: string) => {
    if (!window.confirm('Xóa dự án này và toàn bộ scene?')) return;
    await deleteProject(id);
    const list = await listProjects();
    setProjects(list);
    if (list.length > 0) await loadProjectDetail(list[0].id);
  };

  const handleUpdateProject = async (patch: Partial<Project>) => {
    if (!activeProject) return;
    setActiveProject((curr) => (curr ? { ...curr, ...patch } : curr));
    const updated = await updateProject(activeProject.id, patch);
    if (!updated) return;
    setActiveProject(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleImportScript = async (payload: {
    scriptText: string;
    defaultMode: SceneMode;
    defaultDurationSec: number;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
  }) => {
    if (!activeProject) return;
    const drafts = splitScriptToScenes(payload.scriptText, {
      defaultMode: payload.defaultMode,
      defaultDurationSec: payload.defaultDurationSec,
      defaultTransition: payload.defaultTransition,
    });
    if (drafts.length === 0) {
      showToast('Không tách được scene nào từ kịch bản.');
      return;
    }
    if (payload.replaceExisting) {
      for (const old of scenes) {
        await deleteScene(old.id);
      }
    }
    for (const d of drafts) {
      await createScene(activeProject.id, d);
    }
    setScenes(await listScenes(activeProject.id));
    setTab('storyboard');
    showToast(`Đã tạo ${drafts.length} scene.`);
  };

  const handleSaveQuickGeminiKey = async (apiKey: string) => {
    const saved = await saveSettings({ geminiApiKey: apiKey.trim() });
    setSettings(saved);
    showToast('Đã lưu Gemini API Key.');
  };

  const handleGenerateWithGemini = async (payload: {
    topic: string;
    sceneCount: number;
    defaultMode: SceneMode;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
    voiceStyle: VietnameseVoiceStyle;
  }) => {
    if (!activeProject) return;
    const latestSettings = await loadSettings();
    setSettings(latestSettings);
    if (!latestSettings.geminiApiKey.trim()) {
      showToast('Vui lòng nhập Gemini API Key trước khi đề xuất cảnh.');
      setTab('settings');
      return;
    }

    try {
      const res = await generateStoryboardWithGemini({
        apiKey: latestSettings.geminiApiKey,
        model: latestSettings.geminiModel,
        topic: payload.topic,
        sceneCount: payload.sceneCount,
        aspectRatio: activeProject.aspectRatio,
        defaultMode: payload.defaultMode,
        defaultTransition: payload.defaultTransition,
        voiceStyle: payload.voiceStyle,
      });

      const isDefaultName =
        activeProject.name === 'Video Google Flow #1' ||
        activeProject.name.startsWith('Dự án Flow');
      await handleUpdateProject({
        stylePrompt: res.stylePrompt,
        ...(isDefaultName && res.projectTitle ? { name: res.projectTitle } : {}),
      });

      if (payload.replaceExisting) {
        for (const old of scenes) {
          await deleteScene(old.id);
        }
      }
      for (const sc of res.scenes) {
        await createScene(activeProject.id, sc);
      }

      setScenes(await listScenes(activeProject.id));
      setTab('storyboard');
      const fallbackNote =
        res.usedModel && res.usedModel !== latestSettings.geminiModel
          ? ` (Model dự phòng: ${res.usedModel})`
          : '';
      showToast(
        `Đã tạo ${res.scenes.length} cảnh bằng Gemini AI!${fallbackNote} Bấm "Tự Động Chạy Trọn Bộ" để chạy trên Flow.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGenerateTikTokAd = async (payload: {
    adBrief: TikTokAdBrief;
    extraNotes: string;
    sceneCount: number;
    defaultMode: SceneMode;
    defaultTransition: TransitionType;
    replaceExisting: boolean;
    voiceStyle: VietnameseVoiceStyle;
  }) => {
    if (!activeProject) return;
    const latestSettings = await loadSettings();
    setSettings(latestSettings);
    if (!latestSettings.geminiApiKey.trim()) {
      showToast('Vui lòng nhập Gemini API Key trước khi tạo kịch bản TikTok.');
      setTab('settings');
      return;
    }

    try {
      const charBlobs: Blob[] = [];
      for (const mId of activeProject.characterMediaIds.slice(0, 2)) {
        const m = await getMediaBlob(mId);
        if (m) charBlobs.push(m.blob);
      }
      const prodBlobs: Blob[] = [];
      for (const mId of activeProject.productMediaIds.slice(0, 3)) {
        const m = await getMediaBlob(mId);
        if (m) prodBlobs.push(m.blob);
      }
      const refVideoMedia = activeProject.referenceVideoMediaId
        ? await getMediaBlob(activeProject.referenceVideoMediaId)
        : null;

      await handleUpdateProject({ adBrief: payload.adBrief });

      const res = await generateTikTokAdStoryboardWithGemini({
        apiKey: latestSettings.geminiApiKey,
        model: latestSettings.geminiModel,
        adBrief: payload.adBrief,
        extraNotes: payload.extraNotes,
        sceneCount: payload.sceneCount,
        aspectRatio: activeProject.aspectRatio,
        defaultMode: payload.defaultMode,
        defaultTransition: payload.defaultTransition,
        voiceStyle: payload.voiceStyle,
        characterBlobs: charBlobs,
        productBlobs: prodBlobs,
        referenceVideoBlob: refVideoMedia?.blob ?? null,
      });

      const isDefaultName =
        activeProject.name === 'Video Google Flow #1' ||
        activeProject.name.startsWith('Dự án Flow');
      await handleUpdateProject({
        stylePrompt: res.stylePrompt,
        adBrief: payload.adBrief,
        ...(isDefaultName && res.projectTitle ? { name: res.projectTitle } : {}),
      });

      if (payload.replaceExisting) {
        for (const old of scenes) {
          await deleteScene(old.id);
        }
      }
      const useOriginalProductForBroll =
        payload.adBrief.useOriginalProductForBroll !== false;
      const firstProdMedia =
        useOriginalProductForBroll && activeProject.productMediaIds[0]
          ? await getMediaBlob(activeProject.productMediaIds[0])
          : null;

      let directProductCount = 0;
      for (let idx = 0; idx < res.scenes.length; idx++) {
        const sc = res.scenes[idx];
        const canUseOriginalProduct =
          Boolean(firstProdMedia) &&
          sc.subjectFocus === 'product' &&
          sc.mode !== 'ingredients_to_video' &&
          sc.mode !== 'text_to_video' &&
          !(sc.mode === 'chain_last_frame' && idx > 0);
        if (canUseOriginalProduct && firstProdMedia) {
          const copied = await saveMediaBlob(
            firstProdMedia.blob,
            `scene_${idx + 1}_product_original.png`
          );
          await createScene(activeProject.id, {
            ...sc,
            imageMediaId: copied.id,
            status: 'IMAGE_READY',
          });
          directProductCount++;
        } else {
          await createScene(activeProject.id, sc);
        }
      }

      setScenes(await listScenes(activeProject.id));
      setTab('storyboard');
      const vidNote =
        res.videoAnalysisMode === 'inline-video'
          ? ' (đã phân tích video mẫu)'
          : res.videoAnalysisMode === 'keyframes'
            ? ' (đã trích khung hình video mẫu)'
            : '';
      const prodNote =
        directProductCount > 0
          ? ` (${directProductCount} cảnh B-roll dùng ảnh SP gốc)`
          : '';
      showToast(
        `Đã tạo ${res.scenes.length} cảnh TikTok bằng Gemini Vision${vidNote}${prodNote}!`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-screen flex flex-col bg-[#0B0D12] text-slate-100 overflow-hidden">
      <HeaderBar
        projects={projects}
        activeProject={activeProject}
        flowTab={flowTab}
        isBusy={isBusy}
        onSelectProject={(id) => void loadProjectDetail(id)}
        onCreateProject={() => void handleCreateProject()}
        onDeleteProject={(id) => void handleDeleteProject(id)}
        onOpenFlow={() =>
          void openOrFocusFlowTab()
            .then(setFlowTab)
            .catch((e) => showToast(String(e)))
        }
      />

      {/* Tab Navigation */}
      <nav className="grid grid-cols-4 border-b border-[#22283A] bg-[#0E121B] text-[11px] font-medium shrink-0">
        {(
          [
            ['script', 'Kịch bản'],
            ['storyboard', `Storyboard (${scenes.length})`],
            ['export', 'Xuất Video'],
            ['settings', 'Cài đặt'],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`py-2 border-b-2 transition-colors cursor-pointer ${
              tab === key
                ? 'border-indigo-500 text-white bg-[#131826]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Scrollable Tab Body */}
      <main className="flex-1 overflow-y-auto min-h-0">
        {!activeProject ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Đang tải dữ liệu...
          </div>
        ) : tab === 'script' ? (
          <ScriptTab
            project={activeProject}
            isBusy={isBusy}
            hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
            onOpenSettings={() => setTab('settings')}
            onSaveQuickGeminiKey={handleSaveQuickGeminiKey}
            onGenerateWithGemini={handleGenerateWithGemini}
            onGenerateTikTokAd={handleGenerateTikTokAd}
            onTestFlowAttach={() => testFlowImageAttachment(activeProject.id)}
            onUpdateProject={handleUpdateProject}
            onUploadCharacters={async (files) => {
              const ids = [...activeProject.characterMediaIds];
              for (const f of Array.from(files)) {
                if (ids.length >= 2) {
                  showToast('Tối đa 2 ảnh Nhân vật để giữ nhận diện khuôn mặt ổn định.');
                  break;
                }
                const m = await saveMediaBlob(f, f.name);
                ids.push(m.id);
              }
              await handleUpdateProject({ characterMediaIds: ids });
            }}
            onRemoveCharacter={async (mediaId) => {
              await deleteMediaBlob(mediaId);
              await handleUpdateProject({
                characterMediaIds: activeProject.characterMediaIds.filter(
                  (id) => id !== mediaId
                ),
              });
            }}
            onUploadProducts={async (files) => {
              const ids = [...activeProject.productMediaIds];
              for (const f of Array.from(files)) {
                if (ids.length >= 3) {
                  showToast('Tối đa 3 ảnh Đồ vật / Sản phẩm.');
                  break;
                }
                const m = await saveMediaBlob(f, f.name);
                ids.push(m.id);
              }
              await handleUpdateProject({ productMediaIds: ids });
            }}
            onRemoveProduct={async (mediaId) => {
              await deleteMediaBlob(mediaId);
              await handleUpdateProject({
                productMediaIds: activeProject.productMediaIds.filter(
                  (id) => id !== mediaId
                ),
              });
            }}
            onUploadReferenceVideo={async (file) => {
              if (activeProject.referenceVideoMediaId) {
                await deleteMediaBlob(activeProject.referenceVideoMediaId);
              }
              const saved = await saveMediaBlob(file, file.name);
              await handleUpdateProject({ referenceVideoMediaId: saved.id });
              showToast('Đã tải lên Video mẫu TikTok.');
            }}
            onRemoveReferenceVideo={async () => {
              if (activeProject.referenceVideoMediaId) {
                await deleteMediaBlob(activeProject.referenceVideoMediaId);
              }
              await handleUpdateProject({ referenceVideoMediaId: null });
            }}
            onUploadBgm={async (file) => {
              if (activeProject.bgmMediaId) {
                await deleteMediaBlob(activeProject.bgmMediaId);
              }
              const saved = await saveMediaBlob(file, file.name);
              await handleUpdateProject({ bgmMediaId: saved.id });
              showToast('Đã lưu nhạc nền BGM.');
            }}
            onRemoveBgm={async () => {
              if (activeProject.bgmMediaId) {
                await deleteMediaBlob(activeProject.bgmMediaId);
              }
              await handleUpdateProject({ bgmMediaId: null });
            }}
            onImportScript={handleImportScript}
          />
        ) : tab === 'storyboard' ? (
          <StoryboardTab
            scenes={scenes}
            aspectRatio={activeProject.aspectRatio}
            hasProductImage={activeProject.productMediaIds.length > 0}
            activeSceneId={runStatus.activeSceneId}
            isBusy={isBusy}
            onAddScene={async () => {
              const created = await createScene(activeProject.id, {
                title: `Scene ${scenes.length + 1}`,
                durationSec: 8,
                mode: scenes.length === 0 ? 'image_to_video' : 'chain_last_frame',
              });
              setScenes((prev) => [...prev, created]);
            }}
            onUpdateScene={async (sceneId, patch) => {
              const updated = await updateScene(sceneId, patch);
              if (updated) {
                setScenes((prev) =>
                  prev.map((s) => (s.id === sceneId ? updated : s))
                );
              }
            }}
            onDeleteScene={async (sceneId) => {
              await deleteScene(sceneId);
              setScenes(await listScenes(activeProject.id));
            }}
            onMoveScene={async (idx, dir) => {
              const target = idx + dir;
              if (target < 0 || target >= scenes.length) return;
              const next = [...scenes];
              const [moved] = next.splice(idx, 1);
              next.splice(target, 0, moved);
              setScenes(
                await reorderScenes(
                  activeProject.id,
                  next.map((s) => s.id)
                )
              );
            }}
            onRegenerate={async (sceneId, target) => {
              try {
                if (target === 'image') {
                  await orchestratorRef.current!.runImages(activeProject.id, [
                    sceneId,
                  ]);
                } else {
                  await orchestratorRef.current!.runVideos(activeProject.id, [
                    sceneId,
                  ]);
                }
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              }
            }}
            onUploadSceneImage={async (sceneId, file) => {
              const saved = await saveMediaBlob(file, file.name);
              const updated = await updateScene(sceneId, {
                imageMediaId: saved.id,
                status: 'IMAGE_READY',
                errorMessage: null,
              });
              if (updated) {
                setScenes((prev) =>
                  prev.map((s) => (s.id === sceneId ? updated : s))
                );
              }
            }}
            onUseOriginalProductImage={async (sceneId) => {
              const prodId = activeProject.productMediaIds[0];
              if (!prodId) {
                showToast('Chưa có ảnh Sản phẩm trong tab Kịch bản.');
                return;
              }
              const prodMedia = await getMediaBlob(prodId);
              if (!prodMedia) return;
              const copied = await saveMediaBlob(
                prodMedia.blob,
                `scene_${sceneId}_product_original.png`
              );
              const updated = await updateScene(sceneId, {
                imageMediaId: copied.id,
                status: 'IMAGE_READY',
                errorMessage: null,
              });
              if (updated) {
                setScenes((prev) =>
                  prev.map((s) => (s.id === sceneId ? updated : s))
                );
                showToast('Đã gán ảnh Sản phẩm gốc làm Keyframe cho cảnh này!');
              }
            }}
          />
        ) : tab === 'export' ? (
          <ExportTab project={activeProject} scenes={scenes} logs={logs} />
        ) : (
          <SettingsTab
            activeProjectId={activeProject?.id}
            onToast={showToast}
            onSettingsSaved={(saved) => setSettings(saved)}
          />
        )}
      </main>

      {activeProject && (
        <PipelineFooter
          scenes={scenes}
          runStatus={runStatus}
          onRunFullAuto={() => {
            setTab('storyboard');
            void orchestratorRef.current!
              .runFullAuto(activeProject.id)
              .catch((e) => {
                showToast(e instanceof Error ? e.message : String(e));
              });
          }}
          onRunImages={() => {
            setTab('storyboard');
            void orchestratorRef.current!.runImages(activeProject.id).catch((e) => {
              showToast(e instanceof Error ? e.message : String(e));
            });
          }}
          onRunVideos={() => {
            setTab('storyboard');
            void orchestratorRef.current!.runVideos(activeProject.id).catch((e) => {
              showToast(e instanceof Error ? e.message : String(e));
            });
          }}
          onAssemble={() => {
            void orchestratorRef.current!
              .runAssemble(activeProject.id)
              .then(() => {
                setTab('export');
                showToast('Đã ghép xong video hoàn chỉnh!');
              })
              .catch((e) => {
                showToast(e instanceof Error ? e.message : String(e));
              });
          }}
          onPause={() => orchestratorRef.current!.requestPause()}
          onResume={() => {
            void orchestratorRef.current!.resume().catch((e) => {
              showToast(e instanceof Error ? e.message : String(e));
            });
          }}
          onCancel={() => orchestratorRef.current!.cancel()}
        />
      )}

      <footer className="border-t border-[#22283A] bg-[#0B0D12] px-3 py-1.5 text-center text-[11px] text-slate-400 shrink-0 select-none">
        Made by <span className="font-medium text-slate-200">Thành Luận</span>
      </footer>

      {toast && (
        <div className="fixed top-14 right-3 z-50 max-w-xs bg-[#181E2E] border border-indigo-500/40 text-slate-100 text-xs px-3 py-2 rounded-lg shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
