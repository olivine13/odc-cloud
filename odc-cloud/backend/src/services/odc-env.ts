/**
 * ODC environment helpers: status parsing, container config reads
 */

import { execSync } from 'child_process';
import {
  config,
  getDefaultOdcPortForUid,
  getOdcSettingsPath,
  isValidOdcAgent,
} from '../config';
import { OdcEnvironmentConfig, OdcEnvironmentStatus, OdcServerStatus, OdcServerStatusInfo } from '../types';
import {
  getOdcEnvConfigScript,
  getOdcEnvStatusScript,
  getOdcServerStatusScript,
} from './script-executor';

export interface OdcEnvScriptStatus {
  username: string;
  settings_path: string;
  initialized: boolean;
}

export interface OdcEnvScriptConfigResult {
  username: string;
  found: boolean;
  config: OdcEnvironmentConfig | null;
}

export function parseOdcEnvStatusOutput(output: string): OdcEnvScriptStatus | null {
  const trimmed = output.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as OdcEnvScriptStatus;
    if (typeof parsed.initialized !== 'boolean') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseOdcEnvConfigOutput(output: string): OdcEnvScriptConfigResult | null {
  const trimmed = output.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as OdcEnvScriptConfigResult;
    if (typeof parsed.found !== 'boolean') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function maskSecret(secret: string): string {
  if (secret.length <= 4) {
    return '****';
  }
  return `${secret.slice(0, 2)}****${secret.slice(-2)}`;
}

export async function getOdcInitializedMap(usernames: string[]): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  const results = await Promise.all(
    usernames.map(async (username) => {
      try {
        const result = await getOdcEnvStatusScript(username);
        const status =
          result.exitCode === 0 ? parseOdcEnvStatusOutput(result.stdout) : null;
        return [username, status?.initialized ?? false] as const;
      } catch {
        return [username, false] as const;
      }
    })
  );

  for (const [username, initialized] of results) {
    map.set(username, initialized);
  }
  return map;
}

export function parseOdcServerStatusOutput(output: string): OdcServerStatusInfo | null {
  const trimmed = output.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as OdcServerStatusInfo;
    if (parsed.status !== 'active' && parsed.status !== 'stop') {
      if ((parsed as { status?: string }).status === 'unavailable') {
        parsed.status = 'stop';
      } else {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildOdcEnvStatus(
  username: string,
  scriptStatus: OdcEnvScriptStatus | null,
  scriptConfig: OdcEnvScriptConfigResult | null
): OdcEnvironmentStatus {
  const settingsPath = getOdcSettingsPath(username);
  const initialized = scriptStatus?.initialized ?? false;
  const configData = scriptConfig?.found ? scriptConfig.config : null;

  if (!configData) {
    return {
      username,
      initialized,
      settings_path: settingsPath,
      config: null,
    };
  }

  return {
    username,
    initialized,
    settings_path: settingsPath,
    config: configData,
    wecom_secret_masked: maskSecret(configData.wecom_secret),
  };
}

export function defaultOdcEnvConfig(username: string): OdcEnvironmentConfig {
  return {
    default_agent: 'claude',
    wecom_bot_id: '',
    wecom_secret: '',
    wecom_owner_id: '',
    wecom_owner_name: '',
    odc_port: resolveDefaultOdcPort(username),
    odc_display_name: `${username}@odc-cloud`,
  };
}

export async function isOdcConfigPresentInContainer(username: string): Promise<boolean> {
  try {
    const result = await getOdcEnvConfigScript(username);
    if (result.exitCode !== 0) {
      return false;
    }
    const parsed = parseOdcEnvConfigOutput(result.stdout);
    return parsed?.found === true;
  } catch {
    return false;
  }
}

export function resolveDefaultOdcPort(username: string): number {
  try {
    const uidRaw = execSync(`id -u ${username}`, { encoding: 'utf8' }).trim();
    const uid = parseInt(uidRaw, 10);
    if (Number.isInteger(uid)) {
      return getDefaultOdcPortForUid(uid);
    }
  } catch {
    // fallback below
  }

  return getDefaultOdcPortForUid(config.baseUid);
}

export function validateOdcEnvPayload(
  body: Record<string, unknown>,
  username: string
): OdcEnvironmentConfig {
  const default_agent = String(body['default_agent'] || '');
  const wecom_bot_id = String(body['wecom_bot_id'] || '').trim();
  const wecom_secret = String(body['wecom_secret'] || '').trim();
  const wecom_owner_id = String(body['wecom_owner_id'] || '').trim();
  const wecom_owner_name = String(body['wecom_owner_name'] || '').trim();
  const odc_port_raw = body['odc_port'];
  const odc_port =
    odc_port_raw === undefined || odc_port_raw === null || odc_port_raw === ''
      ? resolveDefaultOdcPort(username)
      : parseInt(String(odc_port_raw), 10);
  const odc_display_name =
    String(body['odc_display_name'] || '').trim() || `${username}@odc-cloud`;

  if (!isValidOdcAgent(default_agent)) {
    throw new Error('Invalid default_agent');
  }
  if (!Number.isInteger(odc_port) || odc_port < 1 || odc_port > 65535) {
    throw new Error('Invalid odc_port');
  }

  return {
    default_agent,
    wecom_bot_id,
    wecom_secret,
    wecom_owner_id,
    wecom_owner_name,
    odc_port,
    odc_display_name,
  };
}

export function getOdcEnvScriptEnv(): Record<string, string> {
  return {
    ODC_MARKETPLACE_SOURCE: config.odcMarketplaceSource,
    ODC_SETTINGS_TEMPLATE: config.odcSettingsTemplate,
    AGENT_INSTALLERS_JSON: config.agentInstallersJson,
    ODC_PORT_OFFSET: String(config.odcPortOffset),
    WORKSPACE: config.workspaceDir,
    ODC_NODE_VERSION: process.env['ODC_NODE_VERSION'] || '24.7.0',
  };
}

export function buildOdcEnvScriptArgs(
  subcommand: 'init' | 'apply',
  username: string,
  envConfig: OdcEnvironmentConfig
): string[] {
  return [
    subcommand,
    username,
    '--agent',
    envConfig.default_agent,
    '--wecom-bot-id',
    envConfig.wecom_bot_id,
    '--wecom-secret',
    envConfig.wecom_secret,
    '--wecom-owner-id',
    envConfig.wecom_owner_id,
    '--wecom-owner-name',
    envConfig.wecom_owner_name,
    '--odc-port',
    String(envConfig.odc_port),
    '--odc-display-name',
    envConfig.odc_display_name,
  ];
}
