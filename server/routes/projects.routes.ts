import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import {
  createProject,
  createScene,
  deleteProject,
  deleteScene,
  getProject,
  getScene,
  listProjects,
  listScenes,
  reorderScenes,
  updateProject,
  updateScene,
} from '../db';
import { eventHub } from '../events';
import { getProjectDirs, toMediaUrl } from '../paths';
import { splitScriptToScenes } from '../script-splitter';
import type { Project, Scene, SceneMode, TransitionType } from '../types';

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const tmp = path.join(process.cwd(), 'data', '_tmp_uploads');
      fs.mkdirSync(tmp, { recursive: true });
      cb(null, tmp);
    },
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}_${safe}`);
    },
  }),
});

export function serializeProject(p: Project) {
  return {
    ...p,
    referenceImageUrls: p.referenceImages
      .map((abs) => ({ path: abs, url: toMediaUrl(abs) }))
      .filter((item) => item.url !== null),
    bgmUrl: toMediaUrl(p.bgmPath),
    finalVideoUrl: toMediaUrl(p.finalVideoPath),
  };
}

export function serializeScene(s: Scene) {
  return {
    ...s,
    imageUrl: toMediaUrl(s.imagePath),
    endImageUrl: toMediaUrl(s.endImagePath),
    videoUrl: toMediaUrl(s.videoPath),
  };
}

export const projectsRouter = Router();

projectsRouter.get('/projects', (_req, res) => {
  const list = listProjects().map((p) => ({
    ...serializeProject(p),
    sceneCount: listScenes(p.id).length,
  }));
  res.json(list);
});

projectsRouter.post('/projects', (req, res) => {
  const { name, aspectRatio, fps, stylePrompt, provider, burnSubtitles } = req.body ?? {};
  const created = createProject({
    name: typeof name === 'string' && name.trim() ? name : 'Dự án Flow mới',
    aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
    fps: Number(fps) === 30 ? 30 : 24,
    stylePrompt: typeof stylePrompt === 'string' ? stylePrompt : '',
    provider: provider === 'mock-local' ? 'mock-local' : 'flow-web',
    burnSubtitles: Boolean(burnSubtitles),
  });
  res.status(201).json({
    ...serializeProject(created),
    scenes: [],
  });
});

projectsRouter.get('/projects/:id', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  const scenes = listScenes(project.id).map(serializeScene);
  res.json({
    ...serializeProject(project),
    scenes,
  });
});

projectsRouter.patch('/projects/:id', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  const { name, aspectRatio, fps, stylePrompt, provider, bgmVolume, burnSubtitles } =
    req.body ?? {};

  const updated = updateProject(project.id, {
    ...(name !== undefined ? { name: String(name) } : {}),
    ...(aspectRatio !== undefined
      ? { aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9' }
      : {}),
    ...(fps !== undefined ? { fps: Number(fps) === 30 ? 30 : 24 } : {}),
    ...(stylePrompt !== undefined ? { stylePrompt: String(stylePrompt) } : {}),
    ...(provider !== undefined
      ? { provider: provider === 'mock-local' ? 'mock-local' : 'flow-web' }
      : {}),
    ...(bgmVolume !== undefined ? { bgmVolume: Number(bgmVolume) } : {}),
    ...(burnSubtitles !== undefined ? { burnSubtitles: Boolean(burnSubtitles) } : {}),
  })!;
  eventHub.emitProjectUpdated(updated);
  res.json(serializeProject(updated));
});

projectsRouter.delete('/projects/:id', (req, res) => {
  const ok = deleteProject(String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  res.json({ ok: true });
});

projectsRouter.post(
  '/projects/:id/references',
  upload.array('files', 10),
  (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Không tìm thấy dự án.' });
      return;
    }
    const files = (req.files as Express.Multer.File[]) ?? [];
    const dirs = getProjectDirs(project.id);
    const savedPaths: string[] = [...project.referenceImages];

    for (const file of files) {
      const dest = path.join(dirs.refs, path.basename(file.path));
      fs.renameSync(file.path, dest);
      savedPaths.push(dest);
    }

    const updated = updateProject(project.id, { referenceImages: savedPaths })!;
    eventHub.emitProjectUpdated(updated);
    res.json(serializeProject(updated));
  }
);

projectsRouter.delete('/projects/:id/references', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  const targetPath = String(req.body?.path ?? '');
  const nextRefs = project.referenceImages.filter((p) => p !== targetPath);
  if (targetPath && fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
  const updated = updateProject(project.id, { referenceImages: nextRefs })!;
  eventHub.emitProjectUpdated(updated);
  res.json(serializeProject(updated));
});

projectsRouter.post('/projects/:id/bgm', upload.single('file'), (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'Chưa chọn tệp âm thanh.' });
    return;
  }
  const dirs = getProjectDirs(project.id);
  const dest = path.join(dirs.audio, path.basename(req.file.path));
  fs.renameSync(req.file.path, dest);
  const updated = updateProject(project.id, { bgmPath: dest })!;
  eventHub.emitProjectUpdated(updated);
  res.json(serializeProject(updated));
});

projectsRouter.delete('/projects/:id/bgm', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  if (project.bgmPath && fs.existsSync(project.bgmPath)) {
    fs.unlinkSync(project.bgmPath);
  }
  const updated = updateProject(project.id, { bgmPath: null })!;
  eventHub.emitProjectUpdated(updated);
  res.json(serializeProject(updated));
});

projectsRouter.post('/projects/:id/scenes', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  const scene = createScene(project.id, req.body ?? {});
  res.status(201).json(serializeScene(scene));
});

projectsRouter.post('/projects/:id/scenes/import', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  const { scriptText, defaultMode, defaultDurationSec, defaultTransition, replaceExisting } =
    req.body ?? {};
  const drafts = splitScriptToScenes(String(scriptText ?? ''), {
    defaultMode: defaultMode as SceneMode | undefined,
    defaultDurationSec: defaultDurationSec ? Number(defaultDurationSec) : undefined,
    defaultTransition: defaultTransition as TransitionType | undefined,
  });

  if (drafts.length === 0) {
    res.status(400).json({ error: 'Nội dung kịch bản trống hoặc không phân tích được.' });
    return;
  }

  if (replaceExisting) {
    for (const old of listScenes(project.id)) {
      deleteScene(old.id);
    }
  }

  const created = drafts.map((d) => createScene(project.id, d));
  res.status(201).json({
    importedCount: created.length,
    scenes: listScenes(project.id).map(serializeScene),
  });
});

projectsRouter.post('/projects/:id/scenes/reorder', (req, res) => {
  const project = getProject(String(req.params.id));
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return;
  }
  const sceneIds = Array.isArray(req.body?.sceneIds)
    ? req.body.sceneIds.map(String)
    : [];
  const reordered = reorderScenes(project.id, sceneIds);
  res.json(reordered.map(serializeScene));
});

projectsRouter.patch('/scenes/:sceneId', (req, res) => {
  const scene = getScene(String(req.params.sceneId));
  if (!scene) {
    res.status(404).json({ error: 'Không tìm thấy scene.' });
    return;
  }
  const updated = updateScene(scene.id, req.body ?? {})!;
  eventHub.emitSceneUpdated(updated);
  res.json(serializeScene(updated));
});

projectsRouter.delete('/scenes/:sceneId', (req, res) => {
  const ok = deleteScene(String(req.params.sceneId));
  if (!ok) {
    res.status(404).json({ error: 'Không tìm thấy scene.' });
    return;
  }
  res.json({ ok: true });
});

projectsRouter.post(
  '/scenes/:sceneId/image',
  upload.single('file'),
  (req, res) => {
    const scene = getScene(String(req.params.sceneId));
    if (!scene) {
      res.status(404).json({ error: 'Không tìm thấy scene.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Chưa chọn tệp ảnh.' });
      return;
    }
    const dirs = getProjectDirs(scene.projectId);
    const dest = path.join(dirs.images, `scene_${scene.id}_upload_${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
    fs.renameSync(req.file.path, dest);

    const slot = req.body?.slot === 'end' ? 'end' : 'start';
    const updated = updateScene(
      scene.id,
      slot === 'end'
        ? { endImagePath: dest }
        : { imagePath: dest, status: 'IMAGE_READY', errorMessage: null }
    )!;
    eventHub.emitSceneUpdated(updated);
    res.json(serializeScene(updated));
  }
);
