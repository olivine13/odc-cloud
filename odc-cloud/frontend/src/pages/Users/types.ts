export interface User {
  id: number;
  username: string;
  ssh_port: number;
  container_ip: string;
  status: string;
  disk_usage: string;
  role: string;
  created_at: string;
}

export interface UserInfo {
  username: string;
  machine: string;
  container_ip: string;
  ssh_port: number;
  workspace: string;
  disk_usage: string;
  container_status: string;
  ssh_command: string;
  vscode_config: string;
}

export interface ScriptLog {
  stdout: string;
  stderr: string;
  exit_code: number;
}

export type TaskLogStatus = 'idle' | 'running' | 'success' | 'failed' | 'partial';

export type TaskType =
  | 'createUser'
  | 'odcInit'
  | 'odcConfigure'
  | 'odcStart'
  | 'odcStop';

export const ODC_AGENTS = [
  'claude',
  'codebuddy',
  'codex',
  'cursor',
  'gemini',
  'kimi',
] as const;
