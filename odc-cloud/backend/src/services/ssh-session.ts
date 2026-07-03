/**
 * SSH Session Management Service
 * Manages SSH connections via ssh2 library for WebSocket terminal access
 */

import { Client, ClientChannel } from 'ssh2';
import WebSocket from 'ws';
import { logger } from '../utils/logger';
import { config } from '../config';
import { SSHConfig, TerminalResizeMessage, SSHStatusMessage, SSHErrorMessage } from '../types';

export interface SSHSession {
  ws: WebSocket;
  sshClient: Client;
  stream: ClientChannel | null;
  config: SSHConfig;
  connected: boolean;
  pendingInput: Buffer[];
  pendingResize?: { rows: number; cols: number };
}

function isResizeMessage(
  value: unknown
): value is TerminalResizeMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const msg = value as TerminalResizeMessage;
  return (
    msg.type === 'resize' &&
    typeof msg.cols === 'number' &&
    typeof msg.rows === 'number'
  );
}

function handleTerminalInput(session: SSHSession, data: Buffer): void {
  if (!session.stream) {
    session.pendingInput.push(data);
    return;
  }
  session.stream.write(data);
}

function handleWsClientMessage(session: SSHSession, message: WebSocket.RawData): void {
  const raw = Buffer.isBuffer(message)
    ? message
    : Buffer.from(message.toString(), 'utf8');
  const text = raw.toString('utf8');

  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (isResizeMessage(parsed)) {
        if (session.stream) {
          session.stream.setWindow(parsed.rows, parsed.cols);
        } else {
          session.pendingResize = { rows: parsed.rows, cols: parsed.cols };
        }
        return;
      }
    } catch {
      // Not a control message; forward raw bytes to the shell.
    }
  }

  handleTerminalInput(session, raw);
}

function flushPendingInput(session: SSHSession): void {
  if (!session.stream) {
    return;
  }
  if (session.pendingResize) {
    session.stream.setWindow(
      session.pendingResize.rows,
      session.pendingResize.cols
    );
    session.pendingResize = undefined;
  }
  if (session.pendingInput.length === 0) {
    return;
  }
  for (const chunk of session.pendingInput) {
    session.stream.write(chunk);
  }
  session.pendingInput = [];
}

/**
 * Send status message to WebSocket client
 */
function sendStatus(ws: WebSocket, status: string): void {
  if (ws.readyState === WebSocket.OPEN) {
    const msg: SSHStatusMessage = { type: 'status', data: status };
    ws.send(JSON.stringify(msg));
  }
}

/**
 * Send error message to WebSocket client
 */
function sendError(ws: WebSocket, error: string): void {
  if (ws.readyState === WebSocket.OPEN) {
    const msg: SSHErrorMessage = { type: 'error', data: error };
    ws.send(JSON.stringify(msg));
  }
}

/**
 * Create and establish an SSH session
 */
export function createSSHSession(
  ws: WebSocket,
  sshConfig: SSHConfig
): SSHSession {
  const sshClient = new Client();

  const session: SSHSession = {
    ws,
    sshClient,
    stream: null,
    config: sshConfig,
    connected: false,
    pendingInput: [],
  };

  ws.on('message', (message: WebSocket.RawData) => {
    handleWsClientMessage(session, message);
  });

  sshClient.on('ready', () => {
    logger.info(`SSH connection ready for ${sshConfig.username}@${sshConfig.host}:${sshConfig.port}`);

    sshClient.shell(
      {
        term: 'xterm-256color',
        cols: 80,
        rows: 24,
      },
      (err: Error | undefined, stream: any) => {
        if (err) {
          logger.error('Failed to open SSH shell:', err);
          sendError(ws, `Failed to open shell: ${err.message}`);
          closeSSHSession(session);
          return;
        }

        session.stream = stream;
        session.connected = true;
        sendStatus(ws, 'connected');
        flushPendingInput(session);

        // Forward SSH stream data to WebSocket
        stream.on('data', (data: Buffer) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(data);
          }
        });

        stream.on('close', () => {
          logger.info(`SSH stream closed for ${sshConfig.username}`);
          session.connected = false;
          sendStatus(ws, 'disconnected');
          closeSSHSession(session);
        });

        stream.on('error', (err: Error) => {
          logger.error('SSH stream error:', err);
          sendError(ws, `Stream error: ${err.message}`);
        });
      }
    );
  });

  sshClient.on('error', (err: Error) => {
    logger.error(`SSH connection error for ${sshConfig.username}:`, err);
    sendError(ws, `SSH connection error: ${err.message}`);
    session.connected = false;
  });

  sshClient.on('close', () => {
    logger.info(`SSH connection closed for ${sshConfig.username}`);
    session.connected = false;
    if (ws.readyState === WebSocket.OPEN) {
      sendStatus(ws, 'disconnected');
      ws.close();
    }
  });

  // Start connection
  try {
    sshClient.connect({
      host: sshConfig.host,
      port: sshConfig.port,
      username: sshConfig.username,
      password: sshConfig.password,
      readyTimeout: 20000,
      keepaliveInterval: 10000,
      keepaliveCountMax: 3,
    });
  } catch (err) {
    logger.error('Failed to initiate SSH connection:', err);
    sendError(ws, 'Failed to initiate SSH connection');
  }

  return session;
}

/**
 * Close SSH session and cleanup resources
 */
export function closeSSHSession(session: SSHSession): void {
  if (session.stream) {
    try {
      session.stream.close();
    } catch {
      // ignore
    }
    session.stream = null;
  }

  if (session.sshClient) {
    try {
      session.sshClient.end();
    } catch {
      // ignore
    }
  }

  session.connected = false;
  session.pendingInput = [];

  if (session.ws.readyState === WebSocket.OPEN) {
    session.ws.close();
  }
}

/**
 * Get SSH config for a user from database values
 */
export function getSSHConfig(
  username: string,
  sshPort: number,
  password: string = '123456'
): SSHConfig {
  return {
    host: config.sshHost,
    port: sshPort,
    username,
    password,
  };
}
