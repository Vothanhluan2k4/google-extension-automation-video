import { Router } from 'express';
import { orchestrator } from '../orchestrator';
import { serializeProject, serializeScene } from './projects.routes';

export const pipelineRouter = Router();

pipelineRouter.get('/run/status', (_req, res) => {
  res.json(orchestrator.getStatus());
});

pipelineRouter.post('/projects/:id/run/images', async (req, res) => {
  try {
    const sceneIds = Array.isArray(req.body?.sceneIds)
      ? req.body.sceneIds.map(String)
      : undefined;
    const status = await orchestrator.startImages(String(req.params.id), sceneIds);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

pipelineRouter.post('/projects/:id/run/videos', async (req, res) => {
  try {
    const sceneIds = Array.isArray(req.body?.sceneIds)
      ? req.body.sceneIds.map(String)
      : undefined;
    const status = await orchestrator.startVideos(String(req.params.id), sceneIds);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

pipelineRouter.post('/projects/:id/run/assemble', async (req, res) => {
  try {
    const project = await orchestrator.startAssemble(String(req.params.id));
    res.json(serializeProject(project));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

pipelineRouter.post('/scenes/:sceneId/regenerate', async (req, res) => {
  try {
    const target = req.body?.target === 'video' ? 'video' : 'image';
    const scene = await orchestrator.regenerateScene(String(req.params.sceneId), target);
    res.json(serializeScene(scene));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

pipelineRouter.post('/run/pause', (_req, res) => {
  res.json(orchestrator.requestPause());
});

pipelineRouter.post('/run/resume', async (_req, res) => {
  try {
    const status = await orchestrator.resumeRun();
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

pipelineRouter.post('/run/cancel', (_req, res) => {
  res.json(orchestrator.cancelRun());
});
