import { getApiUrl } from '@/config/api';
import type { ApiError } from './request';

export interface StreamScriptLog {
  stdout: string;
  stderr: string;
  exit_code: number;
}

export interface OdcEnvironmentStreamResult {
  username: string;
  message: string;
  script_log?: StreamScriptLog;
}

export type OdcStreamMode = 'init' | 'configure';

export interface OdcEnvFormPayload {
  default_agent: string;
  wecom_bot_id: string;
  wecom_secret: string;
  wecom_owner_id: string;
  wecom_owner_name: string;
  odc_port: number;
  odc_display_name: string;
}

type StreamEvent =
  | { type: 'stdout'; text: string }
  | { type: 'stderr'; text: string }
  | {
      type: 'done';
      success: boolean;
      data: OdcEnvironmentStreamResult;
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

async function readNdjsonStream(
  response: Response,
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => void
): Promise<OdcEnvironmentStreamResult> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw createStreamApiError('No response body');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: OdcEnvironmentStreamResult | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      let event: StreamEvent;
      try {
        event = JSON.parse(trimmed) as StreamEvent;
      } catch {
        continue;
      }

      if (event.type === 'stdout' || event.type === 'stderr') {
        onOutput(event.type, event.text);
        continue;
      }

      if (event.type === 'done' && event.success) {
        finalResult = event.data;
        continue;
      }

      if (event.type === 'error') {
        throw createStreamApiError(event.message, {
          code: 500,
          message: event.message,
          data: event.script_log ? { script_log: event.script_log } : null,
        });
      }
    }
  }

  if (!finalResult) {
    throw createStreamApiError('Stream ended without result');
  }

  return finalResult;
}

export async function streamOdcEnvTask(
  username: string,
  mode: OdcStreamMode,
  payload: OdcEnvFormPayload,
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => void
): Promise<OdcEnvironmentStreamResult> {
  const token = localStorage.getItem('token');
  const path =
    mode === 'init'
      ? `/users/${username}/odc-env/init-stream`
      : `/users/${username}/odc-env/configure-stream`;

  const response = await fetch(getApiUrl(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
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

  return readNdjsonStream(response, onOutput);
}
