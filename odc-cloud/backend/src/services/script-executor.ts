/**
 * Script Executor Service
 * Securely executes manage-users.sh and manage-port-forward.sh scripts
 * - Uses absolute paths
 * - Validates all parameters
 * - Uses spawn for streaming output
 * - Prevents command injection
 */

import { spawn } from 'child_process';
import { config, isValidUsername, isValidPort } from '../config';
import { logger } from '../utils/logger';

export interface ScriptResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type ScriptOutputHandler = (stream: 'stdout' | 'stderr', chunk: string) => void;

interface ExecuteScriptOptions {
  useSudo?: boolean;
  timeoutMs?: number;
  env?: Record<string, string>;
  onOutput?: ScriptOutputHandler;
  logOutput?: boolean;
}

const DEFAULT_SCRIPT_TIMEOUT_MS = 120000;
const CREATE_USER_TIMEOUT_MS = 900000;
const ODC_ENV_TIMEOUT_MS = 900000;

function resolveScriptCommand(
  scriptPath: string,
  args: string[],
  useSudo: boolean,
  scriptEnv?: Record<string, string>
): { cmd: string; cmdArgs: string[] } {
  const runAsRoot = useSudo && process.getuid?.() !== 0;
  if (!runAsRoot) {
    return { cmd: scriptPath, cmdArgs: args };
  }
  // sudo 默认不继承自定义环境变量，须通过 env 显式传入
  if (scriptEnv && Object.keys(scriptEnv).length > 0) {
    const envPairs = Object.entries(scriptEnv).map(([key, value]) => `${key}=${value}`);
    return { cmd: 'sudo', cmdArgs: ['-n', 'env', ...envPairs, scriptPath, ...args] };
  }
  return { cmd: 'sudo', cmdArgs: ['-n', scriptPath, ...args] };
}

function executeScript(
  scriptPath: string,
  args: string[],
  options: ExecuteScriptOptions = {}
): Promise<ScriptResult> {
  const {
    useSudo = false,
    timeoutMs = DEFAULT_SCRIPT_TIMEOUT_MS,
    env,
    onOutput,
    logOutput = true,
  } = options;

  const { cmd, cmdArgs } = resolveScriptCommand(scriptPath, args, useSudo, env);

  return new Promise((resolve, reject) => {
    logger.info(`Executing: ${cmd} ${cmdArgs.join(' ')}`);

    const child = spawn(cmd, cmdArgs, {
      timeout: timeoutMs,
      env: env ? { ...process.env, ...env } : process.env,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data: Buffer) => {
      const chunk = data.toString();
      stdout += chunk;
      onOutput?.('stdout', chunk);
    });

    child.stderr.on('data', (data: Buffer) => {
      const chunk = data.toString();
      stderr += chunk;
      onOutput?.('stderr', chunk);
    });

    child.on('close', (exitCode) => {
      const result: ScriptResult = {
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        exitCode: exitCode || 0,
      };
      logger.info(`Script exited with code ${result.exitCode}`);
      if (logOutput) {
        if (result.stdout) logger.debug('stdout:', result.stdout);
        if (result.stderr) logger.debug('stderr:', result.stderr);
      }
      resolve(result);
    });

    child.on('error', (err) => {
      logger.error('Script execution error:', err);
      reject(err);
    });
  });
}

// ============================================================================
// manage-users.sh Commands
// ============================================================================

export async function createUserScript(
  username: string,
  onOutput?: ScriptOutputHandler
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error(
      'Invalid username. Must be 3-20 characters, lowercase letters, numbers, and underscores only.'
    );
  }

  return executeScript(config.manageUsersScript, ['create', username], {
    useSudo: true,
    timeoutMs: CREATE_USER_TIMEOUT_MS,
    onOutput,
  });
}

export async function deleteUserScript(
  username: string
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageUsersScript, ['delete', username], {
    useSudo: true,
  });
}

export async function listUsersScript(): Promise<ScriptResult> {
  return executeScript(config.manageUsersScript, ['list'], {
    useSudo: false,
    env: { QUIET_LIST: '1' },
    logOutput: false,
  });
}

export async function fixNatScript(
  username: string
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageUsersScript, ['fix-nat', username], {
    useSudo: true,
  });
}

// ============================================================================
// manage-port-forward.sh Commands
// ============================================================================

export async function addPortForwardScript(
  username: string,
  hostPort: number,
  containerPort: number,
  protocol: string = 'tcp',
  lanIp?: string
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }
  if (!isValidPort(hostPort) || !isValidPort(containerPort)) {
    throw new Error('Invalid port number. Must be 1-65535.');
  }
  if (protocol !== 'tcp' && protocol !== 'udp') {
    throw new Error('Invalid protocol. Must be tcp or udp.');
  }

  const args = ['add', username, String(hostPort), String(containerPort), '--proto', protocol];
  if (lanIp) {
    args.push('--lan-ip', lanIp);
  }

  return executeScript(config.managePortForwardScript, args, { useSudo: true });
}

export async function removePortForwardScript(
  username: string,
  hostPort: number,
  protocol: string = 'tcp'
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }
  if (!isValidPort(hostPort)) {
    throw new Error('Invalid port number. Must be 1-65535.');
  }
  if (protocol !== 'tcp' && protocol !== 'udp') {
    throw new Error('Invalid protocol. Must be tcp or udp.');
  }

  const args = ['remove', username, String(hostPort), '--proto', protocol];

  return executeScript(config.managePortForwardScript, args, { useSudo: true });
}

export async function listPortForwardsScript(
  username?: string
): Promise<ScriptResult> {
  const args: string[] = ['list'];
  if (username) {
    if (!isValidUsername(username)) {
      throw new Error('Invalid username format');
    }
    args.push(username);
  }

  return executeScript(config.managePortForwardScript, args, {
    useSudo: true,
    logOutput: false,
  });
}

// ============================================================================
// manage-odc-env.sh Commands
// ============================================================================

export async function getOdcEnvStatusScript(username: string): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageOdcEnvScript, ['status', username], {
    useSudo: false,
    logOutput: false,
  });
}

export async function getOdcEnvConfigScript(username: string): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageOdcEnvScript, ['show', username], {
    useSudo: false,
    logOutput: false,
  });
}

export async function getOdcServerStatusScript(
  username: string,
  containerIp?: string | null
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageOdcEnvScript, ['odc-status', username], {
    useSudo: false,
    logOutput: false,
    env:
      containerIp && containerIp !== '-'
        ? { CONTAINER_IP: containerIp }
        : undefined,
  });
}

export async function startOdcServerScript(
  username: string,
  onOutput?: ScriptOutputHandler
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageOdcEnvScript, ['start-odc', username], {
    useSudo: true,
    timeoutMs: ODC_ENV_TIMEOUT_MS,
    onOutput,
    logOutput: !onOutput,
  });
}

export async function stopOdcServerScript(
  username: string,
  onOutput?: ScriptOutputHandler
): Promise<ScriptResult> {
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageOdcEnvScript, ['stop-odc', username], {
    useSudo: true,
    timeoutMs: ODC_ENV_TIMEOUT_MS,
    onOutput,
    logOutput: !onOutput,
  });
}

export async function runOdcEnvScript(
  args: string[],
  onOutput?: ScriptOutputHandler
): Promise<ScriptResult> {
  if (args.length < 2) {
    throw new Error('Invalid ODC env script arguments');
  }
  const username = args[1];
  if (!isValidUsername(username)) {
    throw new Error('Invalid username format');
  }

  return executeScript(config.manageOdcEnvScript, args, {
    useSudo: true,
    timeoutMs: ODC_ENV_TIMEOUT_MS,
    onOutput,
    env: {
      ODC_MARKETPLACE_SOURCE: config.odcMarketplaceSource,
      ODC_SETTINGS_TEMPLATE: config.odcSettingsTemplate,
      AGENT_INSTALLERS_JSON: config.agentInstallersJson,
      ODC_PORT_OFFSET: String(config.odcPortOffset),
      WORKSPACE: config.workspaceDir,
      ODC_NODE_VERSION: process.env['ODC_NODE_VERSION'] || '24.7.0',
    },
  });
}
