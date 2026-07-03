/**
 * SSH Configuration Routes
 * - GET /api/ssh/config/:username - Get SSH connection config for a user
 */

import { Router, Request, Response } from 'express';
import { db } from '../database';
import { authMiddleware } from '../middleware/auth';
import { requireAdmin } from '../middleware/rbac';
import { isValidUsername } from '../config';
import { ApiResponse, SSHConfig } from '../types';
import { logger } from '../utils/logger';

const router = Router();

/**
 * GET /api/ssh/config/:username
 * Get SSH connection configuration for a specific user
 * Admin can get any user's config; regular users can only get their own
 */
router.get(
  '/config/:username',
  authMiddleware,
  (req: Request, res: Response) => {
    try {
      const username = String(req.params.username);
      const currentUser = req.user!;

      if (!isValidUsername(username)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid username format',
        };
        res.status(400).json(response);
        return;
      }

      // Regular users can only get their own config
      if (currentUser.role !== 'admin' && currentUser.username !== username) {
        const response: ApiResponse<null> = {
          code: 403,
          data: null,
          message: 'Forbidden: Can only access your own SSH config',
        };
        res.status(403).json(response);
        return;
      }

      const user = db.prepare(
        'SELECT username, ssh_port FROM users WHERE username = ?'
      ).get(username) as { username: string; ssh_port: number } | undefined;

      if (!user) {
        const response: ApiResponse<null> = {
          code: 404,
          data: null,
          message: `User "${username}" not found`,
        };
        res.status(404).json(response);
        return;
      }

      if (!user.ssh_port) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'SSH port not configured for this user',
        };
        res.status(400).json(response);
        return;
      }

      // Return SSH config (password is always the default for containers)
      const config: SSHConfig = {
        host: '127.0.0.1',
        port: user.ssh_port,
        username: user.username,
        password: '123456', // default container password
      };

      const response: ApiResponse<SSHConfig> = {
        code: 200,
        data: config,
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get SSH config error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to get SSH config',
      };
      res.status(500).json(response);
    }
  }
);

export default router;
