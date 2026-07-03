/**
 * Global Error Handling Middleware
 * Catches all errors and returns unified API response format
 */

import { Request, Response, NextFunction } from 'express';
import { ApiResponse } from '../types';
import { logger } from '../utils/logger';

/**
 * Custom application error with status code
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: number;

  constructor(message: string, statusCode: number = 500, code?: number) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code || statusCode;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Not found error - 404
 */
export class NotFoundError extends AppError {
  constructor(message: string = 'Resource not found') {
    super(message, 404);
    this.name = 'NotFoundError';
  }
}

/**
 * Bad request error - 400
 */
export class BadRequestError extends AppError {
  constructor(message: string = 'Bad request') {
    super(message, 400);
    this.name = 'BadRequestError';
  }
}

/**
 * Unauthorized error - 401
 */
export class UnauthorizedError extends AppError {
  constructor(message: string = 'Unauthorized') {
    super(message, 401);
    this.name = 'UnauthorizedError';
  }
}

/**
 * Forbidden error - 403
 */
export class ForbiddenError extends AppError {
  constructor(message: string = 'Forbidden') {
    super(message, 403);
    this.name = 'ForbiddenError';
  }
}

/**
 * Global error handler middleware
 * Must have 4 parameters to be recognized as error handler
 */
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  logger.error('Error:', err);

  if (err instanceof AppError) {
    const response: ApiResponse<null> = {
      code: err.code,
      data: null,
      message: err.message,
    };
    res.status(err.statusCode).json(response);
    return;
  }

  // Generic error
  const response: ApiResponse<null> = {
    code: 500,
    data: null,
    message: process.env['NODE_ENV'] === 'production'
      ? 'Internal server error'
      : err.message,
  };
  res.status(500).json(response);
}

/**
 * 404 not found handler for undefined routes
 */
export function notFoundHandler(
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const response: ApiResponse<null> = {
    code: 404,
    data: null,
    message: `Route not found: ${req.method} ${req.path}`,
  };
  res.status(404).json(response);
}
