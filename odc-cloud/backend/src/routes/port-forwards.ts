/**
 * Port Forward Management Routes
 * - GET /api/port-forwards - List port forwards (from manage-port-forward.sh list)
 * - POST /api/port-forwards - Add port forward
 * - DELETE /api/port-forwards/:username/:hostPort - Remove port forward
 */

import { Router, Request, Response } from 'express';
import { db, logOperation } from '../database';
import { authMiddleware } from '../middleware/auth';
import { requireAdmin } from '../middleware/rbac';
import { isValidUsername, isValidPort } from '../config';
import {
  addPortForwardScript,
  removePortForwardScript,
  listPortForwardsScript,
} from '../services/script-executor';
import {
  parseListPortForwardsOutput,
  listPortForwardsToPublic,
  enrichScannedPortForwardsFromDb,
} from '../services/port-forward-info';
import { ApiResponse, PortForwardWithUsername } from '../types';
import { logger } from '../utils/logger';

const router = Router();

/**
 * GET /api/port-forwards
 * List port forwards from manage-port-forward.sh list (script scan)
 */
router.get(
  '/',
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      const user = req.user!;
      const page = parseInt(req.query.page as string) || 1;
      const pageSize = parseInt(req.query.pageSize as string) || 20;

      const listUsername = user.role === 'admin' ? undefined : user.username;
      const result = await listPortForwardsScript(listUsername);

      if (result.exitCode !== 0) {
        logger.error('Failed to list port forwards from script:', result.stderr);
        const response: ApiResponse<null> = {
          code: 500,
          data: null,
          message: `Failed to list port forwards: ${result.stderr || 'Script error'}`,
        };
        res.status(500).json(response);
        return;
      }

      let items = listPortForwardsToPublic(parseListPortForwardsOutput(result.stdout));

      const dbRows = db.prepare(
        `SELECT pf.id, pf.host_port, pf.protocol, pf.description, u.username
         FROM port_forwards pf
         JOIN users u ON pf.user_id = u.id`
      ).all() as Array<{
        id: number;
        username: string;
        host_port: number;
        protocol: 'tcp' | 'udp';
        description: string | null;
      }>;

      items = enrichScannedPortForwardsFromDb(items, dbRows);

      items.sort((a, b) => {
        const byUser = a.username.localeCompare(b.username);
        if (byUser !== 0) {
          return byUser;
        }
        return a.host_port - b.host_port;
      });

      const total = items.length;
      const offset = (page - 1) * pageSize;
      const pagedItems = items.slice(offset, offset + pageSize);

      const response: ApiResponse<{ items: PortForwardWithUsername[]; total: number }> = {
        code: 200,
        data: {
          items: pagedItems,
          total,
        },
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get port forwards error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to get port forwards',
      };
      res.status(500).json(response);
    }
  }
);

/**
 * POST /api/port-forwards
 * Add a port forward (admin only)
 */
router.post(
  '/',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const {
        username,
        host_port,
        container_port,
        protocol,
        lan_ip,
        description,
      } = req.body as {
        username?: string;
        host_port?: number;
        container_port?: number;
        protocol?: string;
        lan_ip?: string;
        description?: string;
      };

      if (!username || !isValidUsername(username)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid username',
        };
        res.status(400).json(response);
        return;
      }

      if (!host_port || !isValidPort(host_port)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid host_port. Must be 1-65535.',
        };
        res.status(400).json(response);
        return;
      }

      if (!container_port || !isValidPort(container_port)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid container_port. Must be 1-65535.',
        };
        res.status(400).json(response);
        return;
      }

      const proto = protocol === 'udp' ? 'udp' : 'tcp';

      const user = db.prepare(
        'SELECT id FROM users WHERE username = ?'
      ).get(username) as { id: number } | undefined;

      if (!user) {
        const response: ApiResponse<null> = {
          code: 404,
          data: null,
          message: `User "${username}" not found`,
        };
        res.status(404).json(response);
        return;
      }

      const listResult = await listPortForwardsScript();
      if (listResult.exitCode === 0) {
        const existingRules = parseListPortForwardsOutput(listResult.stdout);
        const conflict = existingRules.find(
          (rule) => rule.host_port === host_port && rule.protocol === proto
        );
        if (conflict) {
          const response: ApiResponse<null> = {
            code: 409,
            data: null,
            message: `Port ${host_port}/${proto} is already in use`,
          };
          res.status(409).json(response);
          return;
        }
      }

      const result = await addPortForwardScript(
        username,
        host_port,
        container_port,
        proto,
        lan_ip
      );

      if (result.exitCode !== 0) {
        logOperation(
          req.user?.userId || null,
          'ADD_PORT_FORWARD',
          `${username}:${host_port}`,
          result.stderr,
          'failed'
        );
        const response: ApiResponse<null> = {
          code: 500,
          data: null,
          message: `Failed to add port forward: ${result.stderr || 'Unknown error'}`,
        };
        res.status(500).json(response);
        return;
      }

      const dbResult = db.prepare(
        `INSERT INTO port_forwards (user_id, host_port, container_port, protocol, lan_ip, description, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      ).run(
        user.id,
        host_port,
        container_port,
        proto,
        lan_ip || null,
        description || null
      );

      logOperation(
        req.user?.userId || null,
        'ADD_PORT_FORWARD',
        `${username}:${host_port}`,
        `container_port=${container_port}, proto=${proto}`,
        'success'
      );

      const response: ApiResponse<{ id: number }> = {
        code: 200,
        data: { id: Number(dbResult.lastInsertRowid) },
        message: 'Port forward added successfully',
      };

      res.json(response);
    } catch (err) {
      logger.error('Add port forward error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: `Failed to add port forward: ${(err as Error).message}`,
      };
      res.status(500).json(response);
    }
  }
);

/**
 * DELETE /api/port-forwards/:username/:hostPort
 * Remove a port forward by script identity
 */
router.delete(
  '/:username/:hostPort',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const username = String(req.params.username);
      const hostPort = parseInt(String(req.params.hostPort), 10);
      const protocol = (req.query.protocol as string) === 'udp' ? 'udp' : 'tcp';

      if (!isValidUsername(username)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid username',
        };
        res.status(400).json(response);
        return;
      }

      if (!isValidPort(hostPort)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid host port',
        };
        res.status(400).json(response);
        return;
      }

      const listResult = await listPortForwardsScript();
      if (listResult.exitCode !== 0) {
        const response: ApiResponse<null> = {
          code: 500,
          data: null,
          message: `Failed to verify port forward: ${listResult.stderr || 'Script error'}`,
        };
        res.status(500).json(response);
        return;
      }

      const existingRules = parseListPortForwardsOutput(listResult.stdout);
      const matched = existingRules.find(
        (rule) =>
          rule.username === username &&
          rule.host_port === hostPort &&
          rule.protocol === protocol
      );

      if (!matched) {
        const response: ApiResponse<null> = {
          code: 404,
          data: null,
          message: 'Port forward not found',
        };
        res.status(404).json(response);
        return;
      }

      const result = await removePortForwardScript(username, hostPort, protocol);

      if (result.exitCode !== 0) {
        logOperation(
          req.user?.userId || null,
          'REMOVE_PORT_FORWARD',
          `${username}:${hostPort}`,
          result.stderr,
          'failed'
        );
        const response: ApiResponse<null> = {
          code: 500,
          data: null,
          message: `Failed to remove port forward: ${result.stderr || 'Unknown error'}`,
        };
        res.status(500).json(response);
        return;
      }

      db.prepare(
        `DELETE FROM port_forwards
         WHERE host_port = ? AND protocol = ?
           AND user_id = (SELECT id FROM users WHERE username = ?)`
      ).run(hostPort, protocol, username);

      logOperation(
        req.user?.userId || null,
        'REMOVE_PORT_FORWARD',
        `${username}:${hostPort}`,
        null,
        'success'
      );

      const response: ApiResponse<null> = {
        code: 200,
        data: null,
        message: 'Port forward removed successfully',
      };

      res.json(response);
    } catch (err) {
      logger.error('Remove port forward error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: `Failed to remove port forward: ${(err as Error).message}`,
      };
      res.status(500).json(response);
    }
  }
);

export default router;
