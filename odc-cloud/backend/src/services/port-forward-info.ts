/**
 * Parse manage-port-forward.sh list output into port forward records.
 */

import { PortForwardWithUsername, Protocol } from '../types';

export interface ScannedPortForward {
  username: string;
  host_port: number;
  container_port: number;
  protocol: Protocol;
  lan_ip: string | null;
  container_ip: string | null;
  rule: string;
}

function portForwardStableId(username: string, hostPort: number, protocol: string): number {
  const key = `${username}:${hostPort}:${protocol}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function parseListPortForwardsOutput(output: string): ScannedPortForward[] {
  const rules: ScannedPortForward[] = [];

  for (const line of output.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('-A PREROUTING')) {
      continue;
    }
    if (!trimmed.includes('nspawn-pf:') || trimmed.includes('nspawn-pf-fwd')) {
      continue;
    }

    const tagMatch = trimmed.match(/nspawn-pf:(dev-[a-z0-9_]+):(\d+):(tcp|udp)/);
    if (!tagMatch) {
      continue;
    }

    const machine = tagMatch[1];
    const username = machine.startsWith('dev-') ? machine.slice(4) : machine;
    const host_port = parseInt(tagMatch[2], 10);
    const protocol = tagMatch[3] as Protocol;

    const dnatMatch = trimmed.match(/--to-destination ([0-9.]+):(\d+)/);
    const container_ip = dnatMatch?.[1] ?? null;
    const container_port = dnatMatch ? parseInt(dnatMatch[2], 10) : 0;

    const lanMatch = trimmed.match(/-A PREROUTING -d ([0-9.]+)/);
    const lan_ip = lanMatch?.[1] ?? null;

    rules.push({
      username,
      host_port,
      container_port,
      protocol,
      lan_ip,
      container_ip,
      rule: trimmed,
    });
  }

  return rules;
}

export function listPortForwardsToPublic(
  scanned: ScannedPortForward[]
): PortForwardWithUsername[] {
  return scanned.map((item) => ({
    id: portForwardStableId(item.username, item.host_port, item.protocol),
    user_id: 0,
    username: item.username,
    host_port: item.host_port,
    container_port: item.container_port,
    protocol: item.protocol,
    lan_ip: item.lan_ip,
    description: null,
    status: 'active',
    created_at: '',
    updated_at: '',
    rule: item.rule,
  }));
}

type DbPortForwardRow = {
  id: number;
  username: string;
  host_port: number;
  protocol: Protocol;
  description: string | null;
};

export function enrichScannedPortForwardsFromDb(
  scanned: PortForwardWithUsername[],
  dbRows: DbPortForwardRow[]
): PortForwardWithUsername[] {
  const dbByKey = new Map<string, DbPortForwardRow>();
  for (const row of dbRows) {
    dbByKey.set(`${row.username}:${row.host_port}:${row.protocol}`, row);
  }

  return scanned.map((item) => {
    const row = dbByKey.get(`${item.username}:${item.host_port}:${item.protocol}`);
    if (!row) {
      return item;
    }
    return {
      ...item,
      id: row.id,
      description: row.description,
    };
  });
}
