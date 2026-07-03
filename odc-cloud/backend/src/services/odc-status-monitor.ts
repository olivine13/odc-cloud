/**
 * ODC 服务状态后台监听：独立于 /api/users，定时调用 odc-status 并推送给前端
 */

import { WebSocket } from 'ws';
import { logger } from '../utils/logger';
import { listUsersScript, getOdcServerStatusScript } from './script-executor';
import { parseListUsersOutput } from './container-info';
import { parseOdcServerStatusOutput } from './odc-env';

export type OdcMonitorStatus = 'active' | 'stop';

export interface OdcUserStatusSnapshot {
  status: OdcMonitorStatus;
  port: number | null;
  initialized: boolean;
}

export type OdcStatusSnapshot = Record<string, OdcUserStatusSnapshot>;

const POLL_INTERVAL_MS = parseInt(process.env['ODC_STATUS_POLL_MS'] || '15000', 10);

function snapshotsEqual(a: OdcStatusSnapshot, b: OdcStatusSnapshot): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    const left = a[key];
    const right = b[key];
    if (!right || left.status !== right.status || left.port !== right.port
        || left.initialized !== right.initialized) {
      return false;
    }
  }
  return true;
}

class OdcStatusMonitor {
  private clients = new Set<WebSocket>();
  private snapshot: OdcStatusSnapshot = {};
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  start(): void {
    if (this.timer) {
      return;
    }
    void this.poll();
    this.timer = setInterval(() => {
      void this.poll();
    }, POLL_INTERVAL_MS);
    logger.info(`ODC status monitor started (interval ${POLL_INTERVAL_MS}ms)`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const ws of this.clients) {
      ws.close();
    }
    this.clients.clear();
  }

  addClient(ws: WebSocket): void {
    this.clients.add(ws);
    this.sendTo(ws, 'snapshot', this.snapshot);
    void this.poll();
  }

  removeClient(ws: WebSocket): void {
    this.clients.delete(ws);
  }

  getSnapshot(): OdcStatusSnapshot {
    return this.snapshot;
  }

  private sendTo(ws: WebSocket, type: 'snapshot' | 'update', data: OdcStatusSnapshot): void {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    ws.send(JSON.stringify({ type, data }));
  }

  private broadcast(type: 'snapshot' | 'update', data: OdcStatusSnapshot): void {
    for (const ws of this.clients) {
      this.sendTo(ws, type, data);
    }
  }

  private async poll(): Promise<void> {
    if (this.polling) {
      return;
    }
    this.polling = true;
    try {
      const next = await this.collectStatuses();
      const changed = !snapshotsEqual(this.snapshot, next);
      this.snapshot = next;
      if (this.clients.size === 0) {
        return;
      }
      if (changed) {
        this.broadcast('update', this.snapshot);
      }
    } catch (err) {
      logger.error('ODC status monitor poll failed:', err);
    } finally {
      this.polling = false;
    }
  }

  private async collectStatuses(): Promise<OdcStatusSnapshot> {
    const result = await listUsersScript();
    if (result.exitCode !== 0) {
      throw new Error(result.stderr || 'list users script failed');
    }

    const users = parseListUsersOutput(result.stdout);
    const snapshot: OdcStatusSnapshot = {};

    await Promise.all(
      users.map(async (user) => {
        try {
          const statusResult = await getOdcServerStatusScript(
            user.username,
            user.container_ip
          );
          const info =
            statusResult.exitCode === 0
              ? parseOdcServerStatusOutput(statusResult.stdout)
              : null;
          snapshot[user.username] = {
            status: info?.status === 'active' ? 'active' : 'stop',
            port: info?.odc_port ?? null,
            initialized: info?.initialized ?? false,
          };
        } catch {
          snapshot[user.username] = { status: 'stop', port: null, initialized: false };
        }
      })
    );

    return snapshot;
  }
}

export const odcStatusMonitor = new OdcStatusMonitor();
