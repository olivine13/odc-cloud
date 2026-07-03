/**
 * Workspace Admin Backend - Entry Point
 * Starts HTTP server and WebSocket server for SSH terminals + ODC status monitor
 */

import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import url from 'url';

import { createApp } from './app';
import { initDatabase, db } from './database';
import { config } from './config';
import { logger } from './utils/logger';
import { createSSHSession, closeSSHSession } from './services/ssh-session';
import { odcStatusMonitor } from './services/odc-status-monitor';
import { JwtPayload } from './types';

function wsPathMatches(pathname: string | null | undefined, suffix: string): boolean {
  if (!pathname) {
    return false;
  }
  return pathname === suffix || pathname.endsWith(suffix);
}

function verifyJwtToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, config.jwtSecret) as JwtPayload;
  } catch {
    return null;
  }
}

// Initialize database
initDatabase();

// Create Express app
const app = createApp();

// Create HTTP server
const server = http.createServer(app);

const sshWss = new WebSocketServer({ noServer: true });
const odcStatusWss = new WebSocketServer({ noServer: true });

/**
 * WebSocket connection handler for SSH terminals
 * Connection URL: ws://host:port/ws/ssh?token=<jwt>&username=<target_username>
 */
sshWss.on('connection', (ws: WebSocket, req) => {
  try {
    const parsedUrl = url.parse(req.url || '', true);
    const token = parsedUrl.query.token as string;
    const targetUsername = parsedUrl.query.username as string;

    if (!token) {
      ws.send(JSON.stringify({ type: 'error', data: 'Missing authentication token' }));
      ws.close();
      return;
    }

    if (!targetUsername) {
      ws.send(JSON.stringify({ type: 'error', data: 'Missing target username' }));
      ws.close();
      return;
    }

    const decoded = verifyJwtToken(token);
    if (!decoded) {
      ws.send(JSON.stringify({ type: 'error', data: 'Invalid or expired token' }));
      ws.close();
      return;
    }

    if (decoded.role !== 'admin' && decoded.username !== targetUsername) {
      ws.send(
        JSON.stringify({
          type: 'error',
          data: 'Forbidden: Can only connect to your own container',
        })
      );
      ws.close();
      return;
    }

    const targetUser = db
      .prepare('SELECT username, ssh_port, container_ip FROM users WHERE username = ?')
      .get(targetUsername) as {
      username: string;
      ssh_port: number;
      container_ip: string;
    } | undefined;

    if (!targetUser) {
      ws.send(JSON.stringify({ type: 'error', data: `User "${targetUsername}" not found` }));
      ws.close();
      return;
    }

    if (!targetUser.ssh_port) {
      ws.send(
        JSON.stringify({
          type: 'error',
          data: `SSH port not configured for user "${targetUsername}"`,
        })
      );
      ws.close();
      return;
    }

    logger.info(
      `WebSocket SSH connection: ${decoded.username} -> ${targetUsername} (port ${targetUser.ssh_port})`
    );

    const sshConfig = {
      host: config.sshHost,
      port: targetUser.ssh_port,
      username: targetUser.username,
      password: '123456',
    };

    const session = createSSHSession(ws, sshConfig);

    ws.on('close', () => {
      logger.info(`WebSocket closed for ${targetUsername}`);
      closeSSHSession(session);
    });

    ws.on('error', (err) => {
      logger.error(`WebSocket error for ${targetUsername}:`, err);
      closeSSHSession(session);
    });
  } catch (err) {
    logger.error('WebSocket connection handler error:', err);
    ws.send(JSON.stringify({ type: 'error', data: 'Internal server error' }));
    ws.close();
  }
});

/**
 * WebSocket for ODC server status push (admin only)
 * Connection URL: ws://host:port/ws/odc-status?token=<jwt>
 */
odcStatusWss.on('connection', (ws: WebSocket, req) => {
  const parsedUrl = url.parse(req.url || '', true);
  const token = parsedUrl.query.token as string;

  if (!token) {
    ws.send(JSON.stringify({ type: 'error', data: 'Missing authentication token' }));
    ws.close();
    return;
  }

  const decoded = verifyJwtToken(token);
  if (!decoded) {
    ws.send(JSON.stringify({ type: 'error', data: 'Invalid or expired token' }));
    ws.close();
    return;
  }

  if (decoded.role !== 'admin') {
    ws.send(JSON.stringify({ type: 'error', data: 'Forbidden: admin only' }));
    ws.close();
    return;
  }

  logger.info(`WebSocket ODC status connection: ${decoded.username}`);
  odcStatusMonitor.addClient(ws);

  ws.on('close', () => {
    odcStatusMonitor.removeClient(ws);
  });

  ws.on('error', (err) => {
    logger.error('WebSocket ODC status error:', err);
    odcStatusMonitor.removeClient(ws);
  });
});

server.on('upgrade', (request, socket, head) => {
  const { pathname } = url.parse(request.url || '');

  if (wsPathMatches(pathname, '/ws/ssh')) {
    sshWss.handleUpgrade(request, socket, head, (ws) => {
      sshWss.emit('connection', ws, request);
    });
    return;
  }

  if (wsPathMatches(pathname, '/ws/odc-status')) {
    odcStatusWss.handleUpgrade(request, socket, head, (ws) => {
      odcStatusWss.emit('connection', ws, request);
    });
    return;
  }

  socket.destroy();
});

odcStatusMonitor.start();

const PORT = config.port;

server.listen(PORT, () => {
  logger.info(`Workspace Admin server running on port ${PORT}`);
  logger.info(`WebSocket SSH endpoint: ws://localhost:${PORT}/ws/ssh`);
  logger.info(`WebSocket ODC status endpoint: ws://localhost:${PORT}/ws/odc-status`);
  logger.info(`Environment: ${config.nodeEnv}`);
});

function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  odcStatusMonitor.stop();
  server.close(() => {
    logger.info('HTTP server closed');
    sshWss.close(() => {
      odcStatusWss.close(() => {
        logger.info('WebSocket server closed');
        process.exit(0);
      });
    });
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
