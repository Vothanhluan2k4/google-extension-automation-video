import { Router } from 'express';
import { getAppSettings, saveAppSettings } from '../db';
import { browserManager } from '../providers/flow-web/browser-manager';
import {
  loadSelectors,
  resetSelectors,
  saveSelectors,
} from '../providers/flow-web/selectors-store';

export const browserRouter = Router();

browserRouter.get('/browser/status', async (_req, res) => {
  const status = await browserManager.getStatus();
  res.json(status);
});

browserRouter.post('/browser/open', async (_req, res) => {
  try {
    const status = await browserManager.openBrowser(true);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

browserRouter.post('/browser/close', async (_req, res) => {
  const status = await browserManager.closeBrowser();
  res.json(status);
});

browserRouter.post('/browser/inspect', async (_req, res) => {
  try {
    const result = await browserManager.inspectDom();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

browserRouter.get('/settings', (_req, res) => {
  res.json(getAppSettings());
});

browserRouter.put('/settings', (req, res) => {
  const saved = saveAppSettings(req.body ?? {});
  res.json(saved);
});

browserRouter.get('/selectors', (_req, res) => {
  res.json(loadSelectors());
});

browserRouter.put('/selectors', (req, res) => {
  try {
    const saved = saveSelectors(req.body ?? {});
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

browserRouter.post('/selectors/reset', (_req, res) => {
  res.json(resetSelectors());
});
