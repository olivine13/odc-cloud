/**
 * System Routes
 * - GET /api/system/stats - Get system statistics
 * - GET /api/system/logs - Get operation logs (admin only)
 * - GET /api/system/config - Get system config
 * - PUT /api/system/config - Update system config (admin only)
 */

import { Router, Request, Response } from 'express';
import { db } from '../database';
import { authMiddleware } from '../middleware/auth';
import { requireAdmin } from '../middleware/rbac';
import { getHostStats } from '../services/container-info';
import { ApiResponse, SystemStats, OperationLog, SystemConfig } from '../types';
import { logger } from '../utils/logger';

const router = Router();

/**
 * GET /api/system/stats
 * Get system statistics
 */
router.get(
  '/stats',
  authMiddleware,
  async (_req: Request, res: Response) => {
    try {
      // Count users
      const userCount = db.prepare(
        "SELECT COUNT(*) as count FROM users WHERE role = 'user'"
      ).get() as { count: number };

      // Count active containers (users with ssh_port set)
      const activeContainers = db.prepare(
        "SELECT COUNT(*) as count FROM users WHERE role = 'user' AND ssh_port IS NOT NULL AND status = 'active'"
      ).get() as { count: number };

      // Count port forwards
      const pfCount = db.prepare(
        'SELECT COUNT(*) as count FROM port_forwards'
      ).get() as { count: number };

      // Get host stats
      const hostStats = await getHostStats();

      const stats: SystemStats = {
        total_users: userCount.count,
        active_containers: activeContainers.count,
        total_port_forwards: pfCount.count,
        host_ip: hostStats.host_ip,
        disk_total: hostStats.disk_total,
        disk_used: hostStats.disk_used,
        memory_total: hostStats.memory_total,
        memory_used: hostStats.memory_used,
      };

      const response: ApiResponse<SystemStats> = {
        code: 200,
        data: stats,
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get system stats error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to get system statistics',
      };
      res.status(500).json(response);
    }
  }
);

/**
 * GET /api/system/logs
 * Get operation logs (admin only)
 */
router.get(
  '/logs',
  authMiddleware,
  requireAdmin,
  (req: Request, res: Response) => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const pageSize = parseInt(req.query.pageSize as string) || 20;
      const offset = (page - 1) * pageSize;

      const items = db.prepare(
        `SELECT ol.*, u.username as operator_username
         FROM operation_logs ol
         LEFT JOIN users u ON ol.user_id = u.id
         ORDER BY ol.created_at DESC
         LIMIT ? OFFSET ?`
      ).all(pageSize, offset) as (OperationLog & { operator_username: string })[];

      const totalResult = db.prepare(
        'SELECT COUNT(*) as count FROM operation_logs'
      ).get() as { count: number };

      const response: ApiResponse<{ items: (OperationLog & { operator_username: string })[]; total: number }> = {
        code: 200,
        data: {
          items,
          total: totalResult.count,
        },
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get logs error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to get operation logs',
      };
      res.status(500).json(response);
    }
  }
);

/**
 * GET /api/system/config
 * Get system configuration
 */
router.get(
  '/config',
  authMiddleware,
  requireAdmin,
  (_req: Request, res: Response) => {
    try {
      const configs = db.prepare(
        'SELECT key, value, updated_at FROM system_config ORDER BY key'
      ).all() as SystemConfig[];

      const response: ApiResponse<SystemConfig[]> = {
        code: 200,
        data: configs,
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get config error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to get system config',
      };
      res.status(500).json(response);
    }
  }
);

/**
 * PUT /api/system/config
 * Update system configuration (admin only)
 */
router.put(
  '/config',
  authMiddleware,
  requireAdmin,
  (req: Request, res: Response) => {
    try {
      const { key, value } = req.body as { key?: string; value?: string };

      if (!key || value === undefined) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Key and value are required',
        };
        res.status(400).json(response);
        return;
      }

      // Validate key is one of the allowed config keys
      const allowedKeys = ['admin_username', 'ssh_port_base', 'base_uid'];
      if (!allowedKeys.includes(key)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: `Invalid config key. Allowed: ${allowedKeys.join(', ')}`,
        };
        res.status(400).json(response);
        return;
      }

      db.prepare(
        'INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)'
      ).run(key, value);

      const response: ApiResponse<null> = {
        code: 200,
        data: null,
        message: 'Config updated successfully',
      };

      res.json(response);
    } catch (err) {
      logger.error('Update config error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to update config',
      };
      res.status(500).json(response);
    }
  }
);

export default router;
