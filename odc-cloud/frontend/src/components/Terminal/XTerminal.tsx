import React, { useEffect, useRef, useCallback } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import { WebLinksAddon } from 'xterm-addon-web-links';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/noto-sans-sc/chinese-simplified-400.css';
import { getWsUrl } from '../../config/api';
import 'xterm/css/xterm.css';

interface XTerminalProps {
  username: string;
  host?: string;
  port?: number;
  token: string;
  onStatusChange?: (status: 'connecting' | 'connected' | 'disconnected' | 'error', message?: string) => void;
}

type WsControlMessage =
  | { type: 'status'; data: string }
  | { type: 'error'; data: string };

/** JetBrains Mono 保持英文字宽；中文缺字时回退到 Noto Sans SC */
const TERMINAL_FONT_FAMILY =
  "'JetBrains Mono', 'Noto Sans SC', 'Fira Code', 'Cascadia Code', monospace";

function parseControlMessage(data: string): WsControlMessage | undefined {
  if (!data.startsWith('{')) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(data) as WsControlMessage;
    if (parsed.type === 'status' || parsed.type === 'error') {
      return parsed;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function mapStatusMessage(
  status: string
): 'connecting' | 'connected' | 'disconnected' | 'error' {
  if (status === 'connected') {
    return 'connected';
  }
  if (status === 'disconnected') {
    return 'disconnected';
  }
  if (status === 'connecting') {
    return 'connecting';
  }
  return 'error';
}

const XTerminal: React.FC<XTerminalProps> = ({
  username,
  token,
  onStatusChange,
}) => {
  const terminalRef = useRef<HTMLDivElement>(null);
  const terminalInstance = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const connectGenerationRef = useRef(0);

  const sendResize = useCallback((ws: WebSocket) => {
    if (ws.readyState !== WebSocket.OPEN || !fitAddonRef.current) {
      return;
    }
    const dims = fitAddonRef.current.proposeDimensions();
    if (!dims) {
      return;
    }
    ws.send(
      JSON.stringify({
        type: 'resize',
        cols: dims.cols,
        rows: dims.rows,
      })
    );
  }, []);

  const handleServerMessage = useCallback(
    async (payload: string | ArrayBuffer | Blob) => {
      const term = terminalInstance.current;
      if (!term) {
        return;
      }

      if (typeof payload === 'string') {
        const control = parseControlMessage(payload);
        if (control?.type === 'status') {
          onStatusChange?.(mapStatusMessage(control.data), control.data);
          return;
        }
        if (control?.type === 'error') {
          onStatusChange?.('error', control.data);
          term.writeln(`\r\n\x1b[31m[Error] ${control.data}\x1b[0m`);
          return;
        }
        term.write(payload);
        return;
      }

      if (payload instanceof ArrayBuffer) {
        term.write(new Uint8Array(payload));
        return;
      }

      const text = await payload.text();
      const control = parseControlMessage(text);
      if (control?.type === 'status') {
        onStatusChange?.(mapStatusMessage(control.data), control.data);
        return;
      }
      if (control?.type === 'error') {
        onStatusChange?.('error', control.data);
        term.writeln(`\r\n\x1b[31m[Error] ${control.data}\x1b[0m`);
        return;
      }
      term.write(text);
    },
    [onStatusChange]
  );

  const disconnect = useCallback(() => {
    connectGenerationRef.current += 1;
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
  }, []);

  const connect = useCallback(() => {
    disconnect();

    const generation = connectGenerationRef.current;
    onStatusChange?.('connecting');

    const wsUrl = getWsUrl(token, username);
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      if (generation !== connectGenerationRef.current) {
        return;
      }
      sendResize(ws);
    };

    ws.onmessage = (event) => {
      if (generation !== connectGenerationRef.current) {
        return;
      }
      void handleServerMessage(event.data);
    };

    ws.onclose = () => {
      if (generation !== connectGenerationRef.current) {
        return;
      }
      onStatusChange?.('disconnected');
      if (terminalInstance.current) {
        terminalInstance.current.writeln('\r\n\x1b[33m[Disconnected]\x1b[0m');
      }
    };

    ws.onerror = () => {
      if (generation !== connectGenerationRef.current) {
        return;
      }
      onStatusChange?.('error', 'WebSocket connection failed');
      if (terminalInstance.current) {
        terminalInstance.current.writeln('\r\n\x1b[31m[Connection Error]\x1b[0m');
      }
    };
  }, [disconnect, handleServerMessage, onStatusChange, sendResize, token, username]);

  const resize = useCallback(() => {
    if (fitAddonRef.current) {
      fitAddonRef.current.fit();
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      sendResize(wsRef.current);
    }
  }, [sendResize]);

  useEffect(() => {
    if (!terminalRef.current) {
      return undefined;
    }

    const term = new Terminal({
      fontFamily: TERMINAL_FONT_FAMILY,
      fontSize: 14,
      theme: {
        background: '#000000',
        foreground: '#00ff00',
        cursor: '#00ff00',
        selectionBackground: '#008800',
        black: '#000000',
        red: '#ff0000',
        green: '#00ff00',
        yellow: '#ffff00',
        blue: '#0000ff',
        magenta: '#ff00ff',
        cyan: '#00ffff',
        white: '#ffffff',
      },
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 10000,
      rows: 30,
    });

    terminalInstance.current = term;

    const fitAddon = new FitAddon();
    fitAddonRef.current = fitAddon;

    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(terminalRef.current);
    fitAddon.fit();

    term.onData((data) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(data);
      }
    });

    term.writeln('\x1b[36m=== ODC Cloud Terminal ===\x1b[0m');
    term.writeln(`\x1b[33mConnecting to ${username}...\x1b[0m`);
    term.writeln('');

    const connectTimer = window.setTimeout(() => {
      connect();
    }, 300);

    const handleResize = () => {
      resize();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.clearTimeout(connectTimer);
      window.removeEventListener('resize', handleResize);
      disconnect();
      term.dispose();
      terminalInstance.current = null;
      fitAddonRef.current = null;
    };
  }, [connect, disconnect, resize, username]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: '#000',
        borderRadius: 4,
        overflow: 'hidden',
      }}
    >
      <div
        ref={terminalRef}
        style={{
          width: '100%',
          height: '100%',
          padding: 8,
        }}
      />
    </div>
  );
};

export default XTerminal;
