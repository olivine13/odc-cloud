/**
 * JWT Authentication Middleware
 * Validates JWT token from Authorization header
 */

import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { JwtPayload } from '../types';
import { ApiResponse } from '../types';
import { logger } from '../utils/logger';

/**
 * JWT authentication middleware
 * Expects: Authorization: Bearer <token>
 */
export function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      const response: ApiResponse<null> = {
        code: 401,
        data: null,
        message: 'Unauthorized: Missing or invalid token format',
      };
      res.status(401).json(response);
      return;
    }

    const token = authHeader.substring(7);

    if (!token) {
      const response: ApiResponse<null> = {
        code: 401,
        data: null,
        message: 'Unauthorized: Token is empty',
      };
      res.status(401).json(response);
      return;
    }

    const decoded = jwt.verify(token, config.jwtSecret) as JwtPayload;

    req.user = decoded;
    next();
  } catch (err) {
    logger.error('JWT verification failed:', err);
    const response: ApiResponse<null> = {
      code: 401,
      data: null,
      message: 'Unauthorized: Invalid or expired token',
    };
    res.status(401).json(response);
  }
}
