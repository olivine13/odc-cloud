/**
 * Role-Based Access Control (RBAC) Middleware
 * Restricts endpoints to specific user roles
 */

import { Request, Response, NextFunction } from 'express';
import { ApiResponse, UserRole } from '../types';

/**
 * Middleware factory - restricts to specified roles
 */
export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      const response: ApiResponse<null> = {
        code: 401,
        data: null,
        message: 'Unauthorized: User not authenticated',
      };
      res.status(401).json(response);
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      const response: ApiResponse<null> = {
        code: 403,
        data: null,
        message: 'Forbidden: Insufficient permissions',
      };
      res.status(403).json(response);
      return;
    }

    next();
  };
}

/**
 * Shorthand for admin-only routes
 */
export const requireAdmin = requireRole('admin');
