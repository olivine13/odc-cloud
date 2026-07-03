/**
 * TypeScript type definitions for Workspace Admin
 */

import type { OdcAgentType } from '../config';

// ============================================================================
// User Types
// ============================================================================

export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'inactive';

export interface User {
  id: number;
  username: string;
  password: string; // bcrypt hash
  role: UserRole;
  ssh_port: number | null;
  container_ip: string | null;
  status: UserStatus;
  disk_usage: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserPublic {
  id: number;
  username: string;
  role: UserRole;
  ssh_port: number | null;
  container_ip: string | null;
  status: UserStatus;
  disk_usage: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScriptLog {
  stdout: string;
  stderr: string;
  exit_code: number;
}

export interface CreateUserResponse {
  id: number;
  username: string;
  password: string;
  ssh_port: number;
  container_ip: string;
  message: string;
  script_log: ScriptLog;
}

// ============================================================================
// Port Forward Types
// ============================================================================

export type Protocol = 'tcp' | 'udp';
export type PortForwardStatus = 'active' | 'inactive';

export interface PortForward {
  id: number;
  user_id: number;
  host_port: number;
  container_port: number;
  protocol: Protocol;
  lan_ip: string | null;
  description: string | null;
  status: PortForwardStatus;
  created_at: string;
  updated_at: string;
}

export interface PortForwardWithUsername extends PortForward {
  username: string;
  rule?: string;
}

// ============================================================================
// Operation Log Types
// ============================================================================

export interface OperationLog {
  id: number;
  user_id: number | null;
  action: string;
  target: string | null;
  details: string | null;
  status: string;
  created_at: string;
}

// ============================================================================
// System Config Types
// ============================================================================

export interface SystemConfig {
  key: string;
  value: string;
  updated_at: string;
}

// ============================================================================
// Auth Types
// ============================================================================

export interface LoginResponse {
  token: string;
  user: {
    id: number;
    username: string;
    role: UserRole;
  };
}

export interface JwtPayload {
  userId: number;
  username: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

// ============================================================================
// API Response Types
// ============================================================================

export interface ApiResponse<T = unknown> {
  code: number;
  data: T;
  message: string;
}

// ============================================================================
// Container Info Types
// ============================================================================

export interface ContainerInfo {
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

// ============================================================================
// ODC Environment Types
// ============================================================================

export interface OdcEnvironmentConfig {
  default_agent: OdcAgentType;
  wecom_bot_id: string;
  wecom_secret: string;
  wecom_owner_id: string;
  wecom_owner_name: string;
  odc_port: number;
  odc_display_name: string;
}

export interface OdcEnvironmentStatus {
  username: string;
  initialized: boolean;
  settings_path: string;
  config: OdcEnvironmentConfig | null;
  wecom_secret_masked?: string;
}

export interface OdcEnvironmentStreamResult {
  username: string;
  message: string;
  script_log: ScriptLog;
}

export type OdcServerStatus = 'active' | 'stop';

export interface OdcServerStatusInfo {
  username: string;
  initialized: boolean;
  odc_port: number | null;
  status: OdcServerStatus;
}

// ============================================================================
// System Stats Types
// ============================================================================

export interface SystemStats {
  total_users: number;
  active_containers: number;
  total_port_forwards: number;
  host_ip: string;
  disk_total: string;
  disk_used: string;
  memory_total: string;
  memory_used: string;
}

// ============================================================================
// SSH Session Types
// ============================================================================

export interface SSHConfig {
  host: string;
  port: number;
  username: string;
  password: string;
}

export interface TerminalResizeMessage {
  type: 'resize';
  cols: number;
  rows: number;
}

export interface SSHStatusMessage {
  type: 'status';
  data: string;
}

export interface SSHErrorMessage {
  type: 'error';
  data: string;
}

// ============================================================================
// Express Request Extension
// ============================================================================

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}
