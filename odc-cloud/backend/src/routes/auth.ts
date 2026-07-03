/**
 * Authentication Routes
 * - POST /api/auth/login - Login with username/password
 * - GET /api/auth/me - Get current user info
 * - POST /api/auth/logout - Logout
 */

import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../database';
import { config } from '../config';
import { authMiddleware } from '../middleware/auth';
import { ApiResponse, LoginResponse, JwtPayload } from '../types';
import { logger } from '../utils/logger';

const router = Router();

/**
 * POST /api/auth/login
 * Authenticate user and return JWT token
 */
router.post('/login', (req: Request, res: Response) => {
  try {
    const { username, password } = req.body as { username?: string; password?: string };

    if (!username || !password) {
      const response: ApiResponse<null> = {
        code: 400,
        data: null,
        message: 'Username and password are required',
      };
      res.status(400).json(response);
      return;
    }

    // Find user in database
    const user = db.prepare(
      'SELECT id, username, password, role FROM users WHERE username = ?'
    ).get(username) as { id: number; username: string; password: string; role: string } | undefined;

    if (!user) {
      const response: ApiResponse<null> = {
        code: 401,
        data: null,
        message: 'Invalid username or password',
      };
      res.status(401).json(response);
      return;
    }

    // Verify password
    const validPassword = bcrypt.compareSync(password, user.password);
    if (!validPassword) {
      const response: ApiResponse<null> = {
        code: 401,
        data: null,
        message: 'Invalid username or password',
      };
      res.status(401).json(response);
      return;
    }

    // Generate JWT token
    const payload: JwtPayload = {
      userId: user.id,
      username: user.username,
      role: user.role as 'admin' | 'user',
    };

    const token = jwt.sign(payload, config.jwtSecret, {
      expiresIn: config.jwtExpiresIn,
    });

    logger.info(`User logged in: ${username}`);

    const response: ApiResponse<LoginResponse> = {
      code: 200,
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role as 'admin' | 'user',
        },
      },
      message: 'Login successful',
    };

    res.json(response);
  } catch (err) {
    logger.error('Login error:', err);
    const response: ApiResponse<null> = {
      code: 500,
      data: null,
      message: 'Internal server error during login',
    };
    res.status(500).json(response);
  }
});

/**
 * GET /api/auth/me
 * Return current authenticated user info
 */
router.get('/me', authMiddleware, (req: Request, res: Response) => {
  try {
    const user = req.user!;

    const response: ApiResponse<{ id: number; username: string; role: string }> = {
      code: 200,
      data: {
        id: user.userId,
        username: user.username,
        role: user.role,
      },
      message: 'Success',
    };

    res.json(response);
  } catch (err) {
    logger.error('Get me error:', err);
    const response: ApiResponse<null> = {
      code: 500,
      data: null,
      message: 'Internal server error',
    };
    res.status(500).json(response);
  }
});

/**
 * POST /api/auth/logout
 * Clear login state (client-side token removal)
 */
router.post('/logout', authMiddleware, (req: Request, res: Response) => {
  logger.info(`User logged out: ${req.user?.username}`);

  const response: ApiResponse<null> = {
    code: 200,
    data: null,
    message: 'Logout successful',
  };

  res.json(response);
});

export default router;
