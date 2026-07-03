import type { ScriptLog } from './types';

export function formatRawScriptLog(log: ScriptLog | undefined): string {
  if (!log) {
    return '';
  }
  const parts: string[] = [];
  if (log.stdout) {
    parts.push(log.stdout);
  }
  if (log.stderr) {
    if (parts.length > 0 && !log.stdout.endsWith('\n')) {
      parts.push('\n');
    }
    parts.push(log.stderr);
  }
  return parts.join('');
}

export function extractScriptLog(payload: unknown): ScriptLog | undefined {
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }
  const data = payload as { script_log?: ScriptLog };
  return data.script_log;
}

export function getStatusColor(status: string): string {
  switch (status) {
    case 'active':
    case 'running':
      return 'success';
    case 'inactive':
    case 'stopped':
      return 'default';
    case 'error':
      return 'error';
    default:
      return 'processing';
  }
}
