import fs from 'node:fs';
import path from 'node:path';
import {
  getAppSettings,
  getProject,
  getScene,
  listScenes,
  updateProject,
  updateScene,
} from './db';
import { eventHub } from './events';
import { extractLastFrame } from './media/frame-extractor';
import { assembleProjectVideo } from './media/video-assembler';
import { getProjectDirs, toLogUrl } from './paths';
import { FlowWebProvider } from './providers/flow-web/flow-web.provider';
import { MockLocalProvider } from './providers/mock-local.provider';
import {
  GenerationError,
  type GeneratorProvider,
} from './providers/provider.interface';
import type { Project, ProviderType, RunStatusSnapshot, Scene } from './types';

function combinePrompt(stylePrompt: string, scenePrompt: string): string {
  const s = stylePrompt.trim();
  const p = scenePrompt.trim();
  if (s && p) return `${s}. ${p}`;
  return p || s;
}

function getProvider(type: ProviderType): GeneratorProvider {
  return type === 'mock-local'
    ? new MockLocalProvider()
    : new FlowWebProvider();
}

class PipelineOrchestrator {
  private status: RunStatusSnapshot = {
    phase: 'IDLE',
    activeProjectId: null,
    activeSceneId: null,
    resumePhase: null,
    pauseReason: null,
    pauseScreenshotUrl: null,
    startedAt: null,
    progress: null,
  };

  private pauseRequested = false;
  private cancelRequested = false;

  getStatus(): RunStatusSnapshot {
    return { ...this.status };
  }

  private updateStatus(patch: Partial<RunStatusSnapshot>): void {
    this.status = { ...this.status, ...patch };
    eventHub.emitRunStatus(this.getStatus());
  }

  private ensureIdleOrThrow(): void {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS' ||
      this.status.phase === 'ASSEMBLING'
    ) {
      throw new Error('Hệ thống đang chạy một tác vụ khác. Hãy đợi xong hoặc tạm dừng.');
    }
  }

  requestPause(): RunStatusSnapshot {
    if (
      this.status.phase === 'RUNNING_IMAGES' ||
      this.status.phase === 'RUNNING_VIDEOS'
    ) {
      this.pauseRequested = true;
      eventHub.emitLog('warn', 'Đã nhận yêu cầu tạm dừng sau khi hoàn tất cảnh hiện tại...');
    }
    return this.getStatus();
  }

  cancelRun(): RunStatusSnapshot {
    if (this.status.phase === 'PAUSED_FOR_USER') {
      this.updateStatus({
        phase: 'IDLE',
        activeProjectId: null,
        activeSceneId: null,
        resumePhase: null,
        pauseReason: null,
        pauseScreenshotUrl: null,
        startedAt: null,
        progress: null,
      });
      eventHub.emitLog('info', 'Đã hủy phiên tạm dừng.');
      return this.getStatus();
    }

    if (this.status.phase !== 'IDLE') {
      this.cancelRequested = true;
      eventHub.emitLog('warn', 'Đang hủy tác vụ hiện tại...');
    }
    return this.getStatus();
  }

  async resumeRun(): Promise<RunStatusSnapshot> {
    if (this.status.phase !== 'PAUSED_FOR_USER') {
      throw new Error('Không có tác vụ nào đang ở trạng thái tạm dừng.');
    }
    const projectId = this.status.activeProjectId;
    const resumePhase = this.status.resumePhase;
    if (!projectId || !resumePhase) {
      throw new Error('Thiếu thông tin dự án để tiếp tục.');
    }

    this.updateStatus({
      phase: 'IDLE',
      pauseReason: null,
      pauseScreenshotUrl: null,
    });

    if (resumePhase === 'images') {
      return this.startImages(projectId);
    }
    return this.startVideos(projectId);
  }

  async startImages(projectId: string, sceneIds?: string[]): Promise<RunStatusSnapshot> {
    this.ensureIdleOrThrow();
    const project = getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');

    this.pauseRequested = false;
    this.cancelRequested = false;
    this.updateStatus({
      phase: 'RUNNING_IMAGES',
      activeProjectId: projectId,
      activeSceneId: null,
      resumePhase: 'images',
      pauseReason: null,
      pauseScreenshotUrl: null,
      startedAt: new Date().toISOString(),
      progress: { completed: 0, total: 0, currentLabel: 'Đang chuẩn bị...' },
    });

    void this.executeImages(project, sceneIds);
    return this.getStatus();
  }

  async startVideos(projectId: string, sceneIds?: string[]): Promise<RunStatusSnapshot> {
    this.ensureIdleOrThrow();
    const project = getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');

    this.pauseRequested = false;
    this.cancelRequested = false;
    this.updateStatus({
      phase: 'RUNNING_VIDEOS',
      activeProjectId: projectId,
      activeSceneId: null,
      resumePhase: 'videos',
      pauseReason: null,
      pauseScreenshotUrl: null,
      startedAt: new Date().toISOString(),
      progress: { completed: 0, total: 0, currentLabel: 'Đang chuẩn bị...' },
    });

    void this.executeVideos(project, sceneIds);
    return this.getStatus();
  }

  async startAssemble(projectId: string): Promise<Project> {
    this.ensureIdleOrThrow();
    const project = getProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');
    const scenes = listScenes(projectId);

    this.updateStatus({
      phase: 'ASSEMBLING',
      activeProjectId: projectId,
      activeSceneId: null,
      resumePhase: null,
      pauseReason: null,
      pauseScreenshotUrl: null,
      startedAt: new Date().toISOString(),
      progress: { completed: 0, total: scenes.length, currentLabel: 'Đang ghép video FFmpeg...' },
    });

    try {
      const finalPath = await assembleProjectVideo(project, scenes, (level, msg) => {
        eventHub.emitLog(level, msg, { projectId });
      });
      const updated = updateProject(projectId, { finalVideoPath: finalPath })!;
      eventHub.emitProjectUpdated(updated);
      this.updateStatus({
        phase: 'IDLE',
        activeProjectId: null,
        progress: null,
      });
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      eventHub.emitLog('error', `Lỗi ghép video: ${msg}`, { projectId });
      this.updateStatus({
        phase: 'IDLE',
        activeProjectId: null,
        progress: null,
      });
      throw err;
    }
  }

  async regenerateScene(sceneId: string, target: 'image' | 'video'): Promise<Scene> {
    this.ensureIdleOrThrow();
    const scene = getScene(sceneId);
    if (!scene) throw new Error('Không tìm thấy scene.');
    const project = getProject(scene.projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');

    if (target === 'image') {
      await this.startImages(project.id, [scene.id]);
    } else {
      await this.startVideos(project.id, [scene.id]);
    }

    return getScene(sceneId)!;
  }

  private async executeImages(project: Project, sceneIds?: string[]): Promise<void> {
    const settings = getAppSettings();
    const provider = getProvider(project.provider);
    const dirs = getProjectDirs(project.id);
    const allScenes = listScenes(project.id);
    const targetSet = sceneIds ? new Set(sceneIds) : null;

    const queue = allScenes.filter((s, idx) => {
      if (targetSet) return targetSet.has(s.id);
      if (s.mode === 'text_to_video') return false;
      if (s.mode === 'chain_last_frame' && idx > 0) return false;
      return !s.imagePath || !fs.existsSync(s.imagePath) || s.status === 'PENDING' || s.status === 'FAILED';
    });

    this.updateStatus({
      progress: {
        completed: 0,
        total: queue.length,
        currentLabel: queue.length === 0 ? 'Không có ảnh cần tạo' : `Bắt đầu tạo ${queue.length} ảnh`,
      },
    });

    if (queue.length === 0) {
      eventHub.emitLog('info', 'Tất cả ảnh keyframe cần thiết đã sẵn sàng.', {
        projectId: project.id,
      });
      this.updateStatus({ phase: 'IDLE', activeProjectId: null, activeSceneId: null, progress: null });
      return;
    }

    let completed = 0;
    for (const scene of queue) {
      if (this.cancelRequested) {
        eventHub.emitLog('warn', 'Đã dừng tạo ảnh theo yêu cầu người dùng.', {
          projectId: project.id,
        });
        this.updateStatus({ phase: 'IDLE', activeProjectId: null, activeSceneId: null, progress: null });
        return;
      }

      if (this.pauseRequested) {
        this.updateStatus({
          phase: 'PAUSED_FOR_USER',
          activeSceneId: scene.id,
          resumePhase: 'images',
          pauseReason: 'Bạn đã tạm dừng quy trình tạo ảnh.',
        });
        return;
      }

      this.updateStatus({
        activeSceneId: scene.id,
        progress: {
          completed,
          total: queue.length,
          currentLabel: `Đang tạo ảnh: ${scene.title}`,
        },
      });

      const genState = updateScene(scene.id, {
        status: 'IMAGE_GENERATING',
        errorMessage: null,
      })!;
      eventHub.emitSceneUpdated(genState);

      try {
        const prompt = combinePrompt(project.stylePrompt, scene.imagePrompt || scene.videoPrompt);
        const startOut = path.join(dirs.images, `scene_${scene.id}_start_${Date.now()}.png`);

        await this.withRetry(settings.maxRetries, () =>
          provider.generateImage({
            projectId: project.id,
            sceneId: scene.id,
            prompt,
            aspectRatio: project.aspectRatio,
            referenceImages: project.referenceImages,
            outputPath: startOut,
            timeoutMs: settings.imageTimeoutMs,
            onLog: (lvl, msg) => eventHub.emitLog(lvl, msg, { projectId: project.id, sceneId: scene.id }),
          })
        );

        let endOut = scene.endImagePath;
        if (scene.mode === 'first_last_frame' && scene.endImagePrompt.trim()) {
          const nextEnd = path.join(dirs.images, `scene_${scene.id}_end_${Date.now()}.png`);
          const endPrompt = combinePrompt(project.stylePrompt, scene.endImagePrompt);
          await this.withRetry(settings.maxRetries, () =>
            provider.generateImage({
              projectId: project.id,
              sceneId: scene.id,
              prompt: endPrompt,
              aspectRatio: project.aspectRatio,
              referenceImages: project.referenceImages,
              outputPath: nextEnd,
              timeoutMs: settings.imageTimeoutMs,
              onLog: (lvl, msg) => eventHub.emitLog(lvl, msg, { projectId: project.id, sceneId: scene.id }),
            })
          );
          endOut = nextEnd;
        }

        const readyState = updateScene(scene.id, {
          status: 'IMAGE_READY',
          imagePath: startOut,
          endImagePath: endOut ?? null,
          errorMessage: null,
        })!;
        eventHub.emitSceneUpdated(readyState);
        completed++;
        eventHub.emitLog('success', `Xong ảnh keyframe: ${scene.title}`, {
          projectId: project.id,
          sceneId: scene.id,
        });
      } catch (err) {
        if (err instanceof GenerationError && err.kind === 'PAUSE_FOR_USER') {
          const pausedScene = updateScene(scene.id, {
            status: 'PENDING',
            errorMessage: err.message,
          })!;
          eventHub.emitSceneUpdated(pausedScene);
          eventHub.emitLog('warn', err.message, {
            projectId: project.id,
            sceneId: scene.id,
          });
          this.updateStatus({
            phase: 'PAUSED_FOR_USER',
            activeSceneId: scene.id,
            resumePhase: 'images',
            pauseReason: err.message,
            pauseScreenshotUrl: toLogUrl(err.screenshotPath ?? null),
          });
          return;
        }

        const msg = err instanceof Error ? err.message : String(err);
        const failedScene = updateScene(scene.id, {
          status: 'FAILED',
          errorMessage: msg,
          retryCount: scene.retryCount + 1,
        })!;
        eventHub.emitSceneUpdated(failedScene);
        eventHub.emitLog('error', `Lỗi tạo ảnh "${scene.title}": ${msg}`, {
          projectId: project.id,
          sceneId: scene.id,
        });
      }
    }

    this.updateStatus({
      phase: 'IDLE',
      activeProjectId: null,
      activeSceneId: null,
      resumePhase: null,
      progress: null,
    });
    eventHub.emitLog('success', `Hoàn tất tạo ảnh (${completed}/${queue.length} scene). Hãy kiểm tra ảnh trước khi bấm Tạo Video!`, {
      projectId: project.id,
    });
  }

  private async executeVideos(project: Project, sceneIds?: string[]): Promise<void> {
    const settings = getAppSettings();
    const provider = getProvider(project.provider);
    const dirs = getProjectDirs(project.id);
    const allScenes = listScenes(project.id);
    const targetSet = sceneIds ? new Set(sceneIds) : null;

    const queue = allScenes.filter((s) => {
      if (targetSet) return targetSet.has(s.id);
      return !s.videoPath || !fs.existsSync(s.videoPath) || s.status !== 'VIDEO_READY';
    });

    this.updateStatus({
      progress: {
        completed: 0,
        total: queue.length,
        currentLabel: queue.length === 0 ? 'Không có video cần tạo' : `Bắt đầu tạo ${queue.length} clip`,
      },
    });

    if (queue.length === 0) {
      eventHub.emitLog('info', 'Tất cả clip video đã sẵn sàng.', { projectId: project.id });
      this.updateStatus({ phase: 'IDLE', activeProjectId: null, activeSceneId: null, progress: null });
      return;
    }

    let completed = 0;
    for (const scene of queue) {
      if (this.cancelRequested) {
        eventHub.emitLog('warn', 'Đã dừng tạo video theo yêu cầu người dùng.', {
          projectId: project.id,
        });
        this.updateStatus({ phase: 'IDLE', activeProjectId: null, activeSceneId: null, progress: null });
        return;
      }

      if (this.pauseRequested) {
        this.updateStatus({
          phase: 'PAUSED_FOR_USER',
          activeSceneId: scene.id,
          resumePhase: 'videos',
          pauseReason: 'Bạn đã tạm dừng quy trình tạo video.',
        });
        return;
      }

      // Refresh ordered list so chain_last_frame sees just-created previous clip
      const latestOrdered = listScenes(project.id);
      const currentIdx = latestOrdered.findIndex((s) => s.id === scene.id);
      let startFramePath = scene.imagePath;

      if (scene.mode === 'chain_last_frame' && currentIdx > 0) {
        const prevScene = latestOrdered[currentIdx - 1];
        if (!prevScene.videoPath || !fs.existsSync(prevScene.videoPath)) {
          const msg = `Không thể nối frame cuối vì cảnh trước ("${prevScene.title}") chưa có video.`;
          const failed = updateScene(scene.id, { status: 'FAILED', errorMessage: msg })!;
          eventHub.emitSceneUpdated(failed);
          eventHub.emitLog('error', msg, { projectId: project.id, sceneId: scene.id });
          continue;
        }
        const extractedPath = path.join(
          dirs.images,
          `scene_${scene.id}_chained_${Date.now()}.png`
        );
        eventHub.emitLog('info', `Đang trích frame cuối từ "${prevScene.title}" để nối sang "${scene.title}"...`, {
          projectId: project.id,
          sceneId: scene.id,
        });
        await extractLastFrame(prevScene.videoPath, extractedPath);
        startFramePath = extractedPath;
        const chainedUpdate = updateScene(scene.id, { imagePath: extractedPath })!;
        eventHub.emitSceneUpdated(chainedUpdate);
      }

      this.updateStatus({
        activeSceneId: scene.id,
        progress: {
          completed,
          total: queue.length,
          currentLabel: `Đang tạo video: ${scene.title}`,
        },
      });

      const genState = updateScene(scene.id, {
        status: 'VIDEO_GENERATING',
        errorMessage: null,
      })!;
      eventHub.emitSceneUpdated(genState);

      try {
        const prompt = combinePrompt(
          project.stylePrompt,
          scene.videoPrompt || scene.imagePrompt
        );
        const clipOut = path.join(dirs.clips, `scene_${scene.id}_${Date.now()}.mp4`);

        await this.withRetry(settings.maxRetries, () =>
          provider.generateVideo({
            projectId: project.id,
            sceneId: scene.id,
            mode: scene.mode,
            prompt,
            aspectRatio: project.aspectRatio,
            durationSec: scene.durationSec,
            startFramePath,
            endFramePath: scene.endImagePath,
            referenceImages: project.referenceImages,
            outputPath: clipOut,
            timeoutMs: settings.videoTimeoutMs,
            onLog: (lvl, msg) => eventHub.emitLog(lvl, msg, { projectId: project.id, sceneId: scene.id }),
          })
        );

        const readyState = updateScene(scene.id, {
          status: 'VIDEO_READY',
          videoPath: clipOut,
          errorMessage: null,
        })!;
        eventHub.emitSceneUpdated(readyState);
        completed++;
        eventHub.emitLog('success', `Xong clip video: ${scene.title}`, {
          projectId: project.id,
          sceneId: scene.id,
        });
      } catch (err) {
        if (err instanceof GenerationError && err.kind === 'PAUSE_FOR_USER') {
          const pausedScene = updateScene(scene.id, {
            status: startFramePath ? 'IMAGE_READY' : 'PENDING',
            errorMessage: err.message,
          })!;
          eventHub.emitSceneUpdated(pausedScene);
          eventHub.emitLog('warn', err.message, {
            projectId: project.id,
            sceneId: scene.id,
          });
          this.updateStatus({
            phase: 'PAUSED_FOR_USER',
            activeSceneId: scene.id,
            resumePhase: 'videos',
            pauseReason: err.message,
            pauseScreenshotUrl: toLogUrl(err.screenshotPath ?? null),
          });
          return;
        }

        const msg = err instanceof Error ? err.message : String(err);
        const failedScene = updateScene(scene.id, {
          status: 'FAILED',
          errorMessage: msg,
          retryCount: scene.retryCount + 1,
        })!;
        eventHub.emitSceneUpdated(failedScene);
        eventHub.emitLog('error', `Lỗi tạo video "${scene.title}": ${msg}`, {
          projectId: project.id,
          sceneId: scene.id,
        });
      }
    }

    this.updateStatus({
      phase: 'IDLE',
      activeProjectId: null,
      activeSceneId: null,
      resumePhase: null,
      progress: null,
    });
    eventHub.emitLog('success', `Hoàn tất tạo video (${completed}/${queue.length} clip). Sẵn sàng ghép video hoàn chỉnh!`, {
      projectId: project.id,
    });
  }

  private async withRetry<T>(maxRetries: number, fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err) {
        if (err instanceof GenerationError && err.kind !== 'RETRYABLE') {
          throw err;
        }
        attempt++;
        if (attempt > maxRetries) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
}

export const orchestrator = new PipelineOrchestrator();
