/**
 * Configuration Management
 * Loads from environment variables with sensible defaults
 */

import fs from 'fs';
import path from 'path';

function resolveOdcProjectRoot(): string {
  if (process.env['ODC_PROJECT_ROOT']) {
    return process.env['ODC_PROJECT_ROOT'];
  }
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'marketplace'))) {
    return cwd;
  }
  if (fs.existsSync(path.join(cwd, '..', 'marketplace'))) {
    return path.join(cwd, '..');
  }
  return path.join(cwd, '..');
}

const odcProjectRoot = resolveOdcProjectRoot();

export const config = {
  // Server
  port: parseInt(process.env['PORT'] || '25172', 10),
  nodeEnv: process.env['NODE_ENV'] || 'development',

  // JWT
  jwtSecret: process.env['JWT_SECRET'] || 'workspace-admin-secret-key-change-in-production',
  jwtExpiresIn: '24h',

  // Admin
  adminUsername: process.env['ADMIN_USERNAME'] || 'admin',
  adminPassword: process.env['ADMIN_PASSWORD'] || '123456',

  // Paths
  infraDir: process.env['INFRA_DIR'] || '/workspace/infra',
  dbPath: process.env['DB_PATH'] || '/workspace/admin/data/admin.db',
  workspaceDir: process.env['WORKSPACE_DIR'] || '/workspace/users',
  odcProjectRoot,

  // Scripts (absolute paths)
  get manageUsersScript(): string {
    return path.join(this.infraDir, 'scripts', 'manage-users.sh');
  },
  get managePortForwardScript(): string {
    return path.join(this.infraDir, 'scripts', 'manage-port-forward.sh');
  },
  get manageOdcEnvScript(): string {
    return path.join(this.infraDir, 'scripts', 'manage-odc-env.sh');
  },

  // ODC environment
  get odcMarketplaceSource(): string {
    return (
      process.env['ODC_MARKETPLACE_SOURCE'] ||
      path.join(this.infraDir, 'odc', 'marketplace')
    );
  },
  odcSettingsTemplate:
    process.env['ODC_SETTINGS_TEMPLATE'] || path.join(odcProjectRoot, 'odc-settings.json.example'),
  get agentInstallersJson(): string {
    return (
      process.env['AGENT_INSTALLERS_JSON'] ||
      path.join(this.infraDir, 'odc', 'agent-installers.json')
    );
  },
  odcPortOffset: parseInt(process.env['ODC_PORT_OFFSET'] || '5000', 10),

  // SSH
  sshHost: '127.0.0.1',
  sshPortBase: 20000,

  // Base UID for container users
  baseUid: 2001,

  // Validation
  usernameRegex: /^[a-z0-9_]{3,20}$/,
  portMin: 1,
  portMax: 65535,
} as const;

export const ODC_AGENT_TYPES = [
  'claude',
  'codebuddy',
  'codex',
  'cursor',
  'gemini',
  'kimi',
] as const;

export type OdcAgentType = (typeof ODC_AGENT_TYPES)[number];

export function isValidOdcAgent(agent: string): agent is OdcAgentType {
  return (ODC_AGENT_TYPES as readonly string[]).includes(agent);
}

// Validation helpers
export function isValidUsername(username: string): boolean {
  return config.usernameRegex.test(username);
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= config.portMin && port <= config.portMax;
}

export function getDefaultOdcPortForUid(uid: number): number {
  return uid + config.odcPortOffset;
}

export function getOdcSettingsPath(username: string): string {
  return path.join(config.workspaceDir, username, '.odc', 'config', 'settings.json');
}
