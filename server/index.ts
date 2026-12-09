import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { resetGeneratingStatusesOnBoot } from './db';
import { eventHub } from './events';
import { orchestrator } from './orchestrator';
import {
  ensureBaseDirs,
  GLOBAL_LOGS_DIR,
  PROJECTS_DIR,
  WEB_DIST_DIR,
} from './paths';
import { browserManager } from './providers/flow-web/browser-manager';
import { browserRouter } from './routes/browser.routes';
import { pipelineRouter } from './routes/pipeline.routes';
import { projectsRouter } from './routes/projects.routes';

ensureBaseDirs();
resetGeneratingStatusesOnBoot();

const app = express();
const PORT = Number(process.env.PORT || 4100);

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Secure static serving for project media files & logs
app.use('/media', express.static(PROJECTS_DIR));
app.use('/logs', express.static(GLOBAL_LOGS_DIR));

// SSE real-time stream
app.get('/api/events', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  eventHub.addClient(res);

  const browserStatus = await browserManager.getStatus();
  const initPayload = {
    runStatus: orchestrator.getStatus(),
    browserStatus,
    logs: eventHub.getRecentLogs(),
  };
  res.write(`event: init\ndata: ${JSON.stringify(initPayload)}\n\n`);

  const heartbeat = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    eventHub.removeClient(res);
  });
});

app.use('/api', projectsRouter);
app.use('/api', pipelineRouter);
app.use('/api', browserRouter);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

if (fs.existsSync(WEB_DIST_DIR)) {
  app.use(express.static(WEB_DIST_DIR));
  app.get('*splat', (req, res, next) => {
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/media') ||
      req.path.startsWith('/logs')
    ) {
      next();
      return;
    }
    res.sendFile(path.join(WEB_DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`FlowStudio server listening on http://localhost:${PORT}`);
});
