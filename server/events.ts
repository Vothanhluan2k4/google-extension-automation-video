import type { Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { BrowserStatus, LogEntry, Project, RunStatusSnapshot, Scene } from './types';

class EventHub {
  private clients = new Set<Response>();
  private logs: LogEntry[] = [];
  private readonly maxLogs = 200;

  addClient(res: Response): void {
    this.clients.add(res);
  }

  removeClient(res: Response): void {
    this.clients.delete(res);
  }

  getRecentLogs(): LogEntry[] {
    return [...this.logs];
  }

  emitLog(
    level: LogEntry['level'],
    message: string,
    extra?: { projectId?: string; sceneId?: string }
  ): LogEntry {
    const entry: LogEntry = {
      id: uuidv4(),
      timestamp: new Date().toISOString(),
      level,
      message,
      ...extra,
    };
    this.logs.push(entry);
    if (this.logs.length > this.maxLogs) {
      this.logs.shift();
    }
    this.broadcast('log', entry);
    return entry;
  }

  emitSceneUpdated(scene: Scene): void {
    this.broadcast('scene_updated', scene);
  }

  emitProjectUpdated(project: Project): void {
    this.broadcast('project_updated', project);
  }

  emitRunStatus(status: RunStatusSnapshot): void {
    this.broadcast('run_status', status);
  }

  emitBrowserStatus(status: BrowserStatus): void {
    this.broadcast('browser_status', status);
  }

  private broadcast(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients) {
      try {
        client.write(payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }
}

export const eventHub = new EventHub();
