/**
 * Express Application Configuration (API Only - Decoupled Frontend)
 * Sets up middleware, routes, and error handling
 */

import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import { errorHandler, notFoundHandler } from './middleware/error';
import { logger } from './utils/logger';

// Import routes
import authRoutes from './routes/auth';
import usersRoutes from './routes/users';
import portForwardRoutes from './routes/port-forwards';
import sshRoutes from './routes/ssh';
import systemRoutes from './routes/system';

/**
 * Create and configure Express application
 */
export function createApp(): Application {
  const app = express();

  // CORS - allow frontend origin
  const corsOrigin = process.env.CORS_ORIGIN || '*';
  app.use(cors({
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  }));

  // Security middleware
  app.use(helmet());

  // Request logging
  app.use(
    morgan('combined', {
      stream: {
        write: (message: string) => logger.info(message.trim()),
      },
    })
  );

  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Health check (no auth required)
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/port-forwards', portForwardRoutes);
  app.use('/api/ssh', sshRoutes);
  app.use('/api/system', systemRoutes);

  // Serve frontend static files (FRONTEND_DIST defaults to ../../frontend/dist from backend/dist/app.js)
  const frontendDist = process.env.FRONTEND_DIST || path.join(__dirname, '..', '..', 'frontend', 'dist');
  app.use(express.static(frontendDist));

  // SPA fallback (Express 5 requires named wildcard)
  app.get('/*splat', (_req: Request, res: Response) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });

  // Error handlers
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
