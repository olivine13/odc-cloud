import { getApiUrl } from '@/config/api';
import type { ApiError } from './request';

export interface StreamScriptLog {
  stdout: string;
  stderr: string;
  exit_code: number;
}

export interface OdcServerStreamResult {
  username: string;
  message: string;
  script_log?: StreamScriptLog;
  odc_status?: {
    status: string;
    odc_port: number | null;
  } | null;
}

export type OdcServerAction = 'start' | 'stop';

type StreamEvent =
  | { type: 'stdout'; text: string }
  | { type: 'stderr'; text: string }
  | {
      type: 'done';
      success: boolean;
      data: OdcServerStreamResult;
      exit_code: number;
    }
  | {
      type: 'error';
      message: string;
      script_log?: StreamScriptLog;
      exit_code?: number;
    };

function createStreamApiError(
  messageText: string,
  apiResponse?: ApiError['apiResponse']
): ApiError {
  const err = new Error(messageText) as ApiError;
  err.apiResponse = apiResponse;
  return err;
}

async function streamOdcServerAction(
  username: string,
  action: OdcServerAction,
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => void
): Promise<OdcServerStreamResult> {
  const token = localStorage.getItem('token');
  const response = await fetch(getApiUrl(`/users/${username}/odc-server/${action}-stream`), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok && contentType.includes('application/json')) {
    const body = (await response.json()) as {
      message?: string;
      code?: number;
      data?: unknown;
    };
    throw createStreamApiError(body.message || 'Request failed', body);
  }

  if (!contentType.includes('ndjson')) {
    throw createStreamApiError('Unexpected response from server');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw createStreamApiError('No response body');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      let event: StreamEvent;
      try {
        event = JSON.parse(line) as StreamEvent;
      } catch {
        continue;
      }

      if (event.type === 'stdout' || event.type === 'stderr') {
        onOutput(event.type, event.text);
      } else if (event.type === 'done') {
        return event.data;
      } else if (event.type === 'error') {
        throw createStreamApiError(event.message, {
          data: event.script_log ? { script_log: event.script_log } : undefined,
          message: event.message,
        });
      }
    }
  }

  throw createStreamApiError('Stream ended unexpectedly');
}

export function streamOdcServerStart(
  username: string,
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => void
): Promise<OdcServerStreamResult> {
  return streamOdcServerAction(username, 'start', onOutput);
}

export function streamOdcServerStop(
  username: string,
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => void
): Promise<OdcServerStreamResult> {
  return streamOdcServerAction(username, 'stop', onOutput);
}
