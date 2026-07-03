import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getOdcStatusWsUrl } from '@/config/api';
import { useAuthStore } from '@/stores/auth';

export type OdcMonitorStatus = 'active' | 'stop';

export interface OdcUserStatus {
  status: OdcMonitorStatus;
  port: number | null;
  initialized: boolean;
}

type OdcStatusMap = Record<string, OdcUserStatus>;

interface OdcStatusContextValue {
  getStatus: (username: string) => OdcUserStatus;
}

const defaultUserStatus: OdcUserStatus = { status: 'stop', port: null, initialized: false };

const OdcStatusContext = createContext<OdcStatusContextValue>({
  getStatus: () => defaultUserStatus,
});

export const OdcStatusProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAdmin, token } = useAuthStore();
  const [statusMap, setStatusMap] = useState<OdcStatusMap>({});
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mergeSnapshot = useCallback((data: OdcStatusMap) => {
    setStatusMap((prev) => ({ ...prev, ...data }));
  }, []);

  useEffect(() => {
    if (!isAdmin || !token) {
      setStatusMap({});
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const connect = () => {
      if (cancelled) {
        return;
      }
      const ws = new WebSocket(getOdcStatusWsUrl(token));
      wsRef.current = ws;

      ws.onopen = () => {
        // connected
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as {
            type?: string;
            data?: OdcStatusMap;
          };
          if (!message.data || typeof message.data !== 'object') {
            return;
          }
          if (message.type === 'snapshot') {
            setStatusMap(message.data);
          } else {
            mergeSnapshot(message.data);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (!cancelled) {
          reconnectTimerRef.current = setTimeout(connect, 3000);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [isAdmin, token, mergeSnapshot]);

  const getStatus = useCallback(
    (username: string): OdcUserStatus => statusMap[username] ?? defaultUserStatus,
    [statusMap]
  );

  const value = useMemo(() => ({ getStatus }), [getStatus]);

  return <OdcStatusContext.Provider value={value}>{children}</OdcStatusContext.Provider>;
};

export function useOdcStatus(username: string): OdcUserStatus {
  const { getStatus } = useContext(OdcStatusContext);
  return getStatus(username);
}

export function useOdcStatusReader(): (username: string) => OdcUserStatus {
  const { getStatus } = useContext(OdcStatusContext);
  return getStatus;
}
