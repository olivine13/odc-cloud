/**
 * Container Information Service
 * Fetches container status, IP, SSH port, and other details
 */

import { spawn } from 'child_process';
import { logger } from '../utils/logger';
import { ContainerInfo, User, UserPublic } from '../types';
import { config } from '../config';

/**
 * Execute a shell command and return output
 */
function execCommand(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { timeout: 30000 });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    child.on('close', (exitCode) => {
      if (exitCode !== 0 && exitCode !== null) {
        reject(new Error(`Command failed with exit code ${exitCode}: ${stderr}`));
      } else {
        resolve(stdout.trim());
      }
    });

    child.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Parse manage-users.sh list output lines into user records.
 * Example: zhenqilai (UID=2001, SSH端口=22001, 使用=1.2G, 容器=dev-zhenqilai, IP=10.0.0.5)
 */
export function parseListUsersOutput(output: string): Array<{
  username: string;
  uid: number | null;
  ssh_port: number | null;
  disk_usage: string | null;
  machine: string;
  container_ip: string | null;
}> {
  const users: Array<{
    username: string;
    uid: number | null;
    ssh_port: number | null;
    disk_usage: string | null;
    machine: string;
    container_ip: string | null;
  }> = [];

  const linePattern =
    /^(\w+)\s+\(UID=([^,]+),\s*SSH端口=([^,]+),\s*使用=([^,]+),\s*容器=([^,]+),\s*IP=([^)]+)\)$/;

  for (const line of output.split('\n')) {
    const trimmed = line.trim();
    const match = trimmed.match(linePattern);
    if (!match) {
      continue;
    }

    const uidRaw = match[2].trim();
    const sshPortRaw = match[3].trim();
    const ipRaw = match[6].trim();

    users.push({
      username: match[1],
      uid: uidRaw === 'N/A' ? null : parseInt(uidRaw, 10),
      ssh_port: sshPortRaw === '-' ? null : parseInt(sshPortRaw, 10),
      disk_usage: match[4].trim() === '-' ? null : match[4].trim(),
      machine: match[5].trim(),
      container_ip: ipRaw === '-' ? null : ipRaw,
    });
  }

  return users;
}

export function listUsersToPublic(
  scanned: ReturnType<typeof parseListUsersOutput>
): UserPublic[] {
  return scanned.map((user) => ({
    id: user.uid ?? 0,
    username: user.username,
    role: 'user' as const,
    ssh_port: user.ssh_port,
    container_ip: user.container_ip,
    status: user.container_ip && user.ssh_port ? 'active' : 'inactive',
    disk_usage: user.disk_usage,
    created_at: '',
    updated_at: '',
  }));
}

type DbUserRow = Pick<
  User,
  'id' | 'username' | 'role' | 'ssh_port' | 'container_ip' | 'status' | 'created_at' | 'updated_at'
>;

export function enrichScannedUsersFromDb(
  scanned: UserPublic[],
  dbUsers: DbUserRow[]
): UserPublic[] {
  const dbByName = new Map<string, DbUserRow>();
  for (const row of dbUsers) {
    if (row.role === 'user') {
      dbByName.set(row.username, row);
    }
  }

  return scanned.map((user) => {
    const row = dbByName.get(user.username);
    if (!row) {
      return user;
    }
    return {
      ...user,
      id: row.id,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });
}

/**
 * Parse manage-users.sh create output to extract container details
 */
export function parseCreateUserOutput(output: string): {
  username: string;
  containerName: string;
  containerIp: string;
  sshPort: number;
} {
  const usernameMatch = output.match(/用户\s+(\w+)\s+配置完成/);
  const containerMatch = output.match(/容器名:\s+(dev-\w+)/);
  const ipMatch = output.match(/容器\s*IP:\s+([\d.]+)/);
  const portMatch = output.match(/SSH\s*端口:\s+(\d+)/);

  if (!usernameMatch || !containerMatch || !ipMatch || !portMatch) {
    logger.error('Failed to parse create user output:', output);
    throw new Error('Failed to parse user creation output from script');
  }

  return {
    username: usernameMatch[1],
    containerName: containerMatch[1],
    containerIp: ipMatch[1],
    sshPort: parseInt(portMatch[1], 10),
  };
}

/**
 * Check if a container is running
 */
export async function getContainerStatus(
  username: string
): Promise<string> {
  try {
    const output = await execCommand('machinectl', ['show', `dev-${username}`]);
    if (output.includes('State=running')) {
      return 'running';
    }
    return 'stopped';
  } catch {
    return 'not_found';
  }
}

/**
 * Get disk usage for a user's workspace
 */
export async function getDiskUsage(username: string): Promise<string> {
  try {
    const output = await execCommand('du', ['-sh', `/workspace/users/${username}`]);
    const match = output.match(/^(\S+)/);
    return match ? match[1] : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Get full container info for a user
 */
export async function getContainerInfo(
  username: string,
  containerIp: string,
  sshPort: number
): Promise<ContainerInfo> {
  const [containerStatus, diskUsage] = await Promise.all([
    getContainerStatus(username),
    getDiskUsage(username),
  ]);

  // Get host IP
  let hostIp = '127.0.0.1';
  try {
    const output = await execCommand('hostname', ['-I']);
    const ips = output.split(' ').filter(ip => ip.trim());
    if (ips.length > 0) {
      hostIp = ips[0];
    }
  } catch {
    // fallback to 127.0.0.1
  }

  return {
    username,
    machine: `dev-${username}`,
    container_ip: containerIp,
    ssh_port: sshPort,
    workspace: `/workspace/users/${username}`,
    disk_usage: diskUsage,
    container_status: containerStatus,
    ssh_command: `ssh -p ${sshPort} ${username}@${hostIp}`,
    vscode_config: `HostName ${hostIp}; Port ${sshPort}; User ${username}`,
  };
}

/**
 * Get host system stats
 */
export async function getHostStats(): Promise<{
  host_ip: string;
  disk_total: string;
  disk_used: string;
  memory_total: string;
  memory_used: string;
}> {
  let host_ip = '127.0.0.1';
  let disk_total = 'unknown';
  let disk_used = 'unknown';
  let memory_total = 'unknown';
  let memory_used = 'unknown';

  try {
    const ipOutput = await execCommand('hostname', ['-I']);
    const ips = ipOutput.split(' ').filter(ip => ip.trim());
    if (ips.length > 0) {
      host_ip = ips[0];
    }
  } catch {
    // ignore
  }

  try {
    const diskOutput = await execCommand('df', ['-h', '/workspace']);
    const lines = diskOutput.split('\n');
    if (lines.length > 1) {
      const parts = lines[1].split(/\s+/);
      disk_total = parts[1] || 'unknown';
      disk_used = parts[2] || 'unknown';
    }
  } catch {
    // ignore
  }

  try {
    const memOutput = await execCommand('free', ['-h']);
    const lines = memOutput.split('\n');
    const memLine = lines.find(l => l.startsWith('Mem:'));
    if (memLine) {
      const parts = memLine.split(/\s+/);
      memory_total = parts[1] || 'unknown';
      memory_used = parts[2] || 'unknown';
    }
  } catch {
    // ignore
  }

  return {
    host_ip,
    disk_total,
    disk_used,
    memory_total,
    memory_used,
  };
}
