/**
 * User Management Routes (Admin Only)
 * - GET /api/users - List container development users
 * - POST /api/users/create-stream - Create new user (stream)
 * - DELETE /api/users/:username - Delete user
 * - POST /api/users/:username/fix-nat - Fix NAT rules
 * - GET /api/users/:username/info - Get container info
 */

import { Router, Request, Response } from 'express';
import { db, logOperation } from '../database';
import { authMiddleware } from '../middleware/auth';
import { requireAdmin } from '../middleware/rbac';
import { isValidUsername } from '../config';
import {
  createUserScript,
  deleteUserScript,
  fixNatScript,
  listUsersScript,
  getOdcEnvStatusScript,
  getOdcEnvConfigScript,
  getOdcServerStatusScript,
  startOdcServerScript,
  stopOdcServerScript,
  runOdcEnvScript,
  ScriptResult,
} from '../services/script-executor';
import {
  parseCreateUserOutput,
  parseListUsersOutput,
  listUsersToPublic,
  enrichScannedUsersFromDb,
  getContainerInfo,
} from '../services/container-info';
import {
  buildOdcEnvScriptArgs,
  buildOdcEnvStatus,
  defaultOdcEnvConfig,
  isOdcConfigPresentInContainer,
  parseOdcServerStatusOutput,
  parseOdcEnvConfigOutput,
  parseOdcEnvStatusOutput,
  validateOdcEnvPayload,
} from '../services/odc-env';
import {
  ApiResponse,
  UserPublic,
  CreateUserResponse,
  ContainerInfo,
  ScriptLog,
  OdcEnvironmentStatus,
  OdcEnvironmentStreamResult,
} from '../types';
import { logger } from '../utils/logger';

const router = Router();

function toScriptLog(result: ScriptResult): ScriptLog {
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exit_code: result.exitCode,
  };
}

function writeNdjson(res: Response, payload: Record<string, unknown>): void {
  res.write(`${JSON.stringify(payload)}\n`);
}

type CreateUserFinalizeResult =
  | { ok: true; data: CreateUserResponse }
  | { ok: false; status: number; message: string; script_log?: ScriptLog };

async function finalizeUserCreation(
  req: Request,
  username: string,
  result: ScriptResult
): Promise<CreateUserFinalizeResult> {
  if (result.exitCode !== 0) {
    logOperation(req.user?.userId || null, 'CREATE_USER', username, result.stderr, 'failed');
    return {
      ok: false,
      status: 500,
      message: `Failed to create user: ${result.stderr || 'Unknown error'}`,
      script_log: toScriptLog(result),
    };
  }

  let containerInfo;
  try {
    containerInfo = parseCreateUserOutput(result.stdout);
  } catch (parseErr) {
    logger.error('Failed to parse create output:', parseErr);
    logOperation(req.user?.userId || null, 'CREATE_USER', username, 'Failed to parse output', 'failed');
    return {
      ok: false,
      status: 500,
      message: 'User created but failed to parse container info',
      script_log: toScriptLog(result),
    };
  }

  const insertResult = db.prepare(
    `INSERT INTO users (username, password, role, ssh_port, container_ip, status)
     VALUES (?, '', 'user', ?, ?, 'active')`
  ).run(containerInfo.username, containerInfo.sshPort, containerInfo.containerIp);

  logOperation(
    req.user?.userId || null,
    'CREATE_USER',
    username,
    `SSH port: ${containerInfo.sshPort}, IP: ${containerInfo.containerIp}`,
    'success'
  );

  logger.info(`Created user ${username} with ID ${insertResult.lastInsertRowid}`);

  return {
    ok: true,
    data: {
      id: Number(insertResult.lastInsertRowid),
      username: containerInfo.username,
      password: '123456',
      ssh_port: containerInfo.sshPort,
      container_ip: containerInfo.containerIp,
      message: 'User created successfully',
      script_log: toScriptLog(result),
    },
  };
}

/**
 * GET /api/users
 * List container development users from manage-users.sh list (script scan)
 */
router.get(
  '/',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const pageSize = parseInt(req.query.pageSize as string) || 20;
      const search = (req.query.search as string || '').trim().toLowerCase();

      const result = await listUsersScript();
      if (result.exitCode !== 0) {
        logger.error('Failed to list users from script:', result.stderr);
        const response: ApiResponse<null> = {
          code: 500,
          data: null,
          message: `Failed to list users: ${result.stderr || 'Script error'}`,
        };
        res.status(500).json(response);
        return;
      }
      logger.info('list users from script success');

      let items = listUsersToPublic(parseListUsersOutput(result.stdout));

      const dbUsers = db.prepare(
        `SELECT id, username, role, ssh_port, container_ip, status, created_at, updated_at
         FROM users WHERE role = 'user'`
      ).all() as Array<{
        id: number;
        username: string;
        role: 'user';
        ssh_port: number | null;
        container_ip: string | null;
        status: 'active' | 'inactive';
        created_at: string;
        updated_at: string;
      }>;

      items = enrichScannedUsersFromDb(items, dbUsers);

      if (search) {
        items = items.filter(
          (user) =>
            user.username.toLowerCase().includes(search) ||
            user.container_ip?.includes(search)
        );
      }

      items.sort((a, b) => a.username.localeCompare(b.username));

      const total = items.length;
      const offset = (page - 1) * pageSize;
      const pagedItems = items.slice(offset, offset + pageSize);

      const response: ApiResponse<{ items: UserPublic[]; total: number }> = {
        code: 200,
        data: {
          items: pagedItems,
          total,
        },
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get users error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: 'Failed to get user list',
      };
      res.status(500).json(response);
    }
  }
);

/**
 * POST /api/users/create-stream
 * Create user with NDJSON stream of script stdout/stderr
 */
router.post(
  '/create-stream',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    const { username } = req.body as { username?: string };

    if (!username || !isValidUsername(username)) {
      res.status(400).json({
        code: 400,
        data: null,
        message: 'Invalid username. Must be 3-20 characters, lowercase letters, numbers, and underscores only.',
      } satisfies ApiResponse<null>);
      return;
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existingUser) {
      res.status(409).json({
        code: 409,
        data: null,
        message: `User "${username}" already exists`,
      } satisfies ApiResponse<null>);
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    try {
      const result = await createUserScript(username, (stream, chunk) => {
        writeNdjson(res, { type: stream, text: chunk });
      });

      const finalized = await finalizeUserCreation(req, username, result);
      if (!finalized.ok) {
        writeNdjson(res, {
          type: 'error',
          message: finalized.message,
          script_log: finalized.script_log,
          exit_code: result.exitCode,
        });
        res.end();
        return;
      }

      writeNdjson(res, {
        type: 'done',
        success: true,
        data: finalized.data,
        exit_code: result.exitCode,
      });
      res.end();
    } catch (err) {
      logger.error('Create user stream error:', err);
      writeNdjson(res, {
        type: 'error',
        message: `Failed to create user: ${(err as Error).message}`,
      });
      res.end();
    }
  }
);

/**
 * DELETE /api/users/:username
 * Delete a user (calls manage-users.sh delete)
 */
router.delete(
  '/:username',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const username = String(req.params.username);

      if (!isValidUsername(username)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid username format',
        };
        res.status(400).json(response);
        return;
      }

      // Cannot delete admin
      if (username === 'admin') {
        const response: ApiResponse<null> = {
          code: 403,
          data: null,
          message: 'Cannot delete admin user',
        };
        res.status(403).json(response);
        return;
      }

      // Check if user exists in database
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

      // Delete port forwards first
      db.prepare('DELETE FROM port_forwards WHERE user_id = ?').run(user.id);

      // Delete user from database
      db.prepare('DELETE FROM users WHERE username = ?').run(username);

      // Execute delete script
      const result = await deleteUserScript(username);

      if (result.exitCode !== 0) {
        logger.warn(`Script delete returned non-zero for ${username}:`, result.stderr);
      }

      logOperation(req.user?.userId || null, 'DELETE_USER', username, null, 'success');

      const response: ApiResponse<null> = {
        code: 200,
        data: null,
        message: `User "${username}" deleted successfully`,
      };

      res.json(response);
    } catch (err) {
      logger.error('Delete user error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: `Failed to delete user: ${(err as Error).message}`,
      };
      res.status(500).json(response);
    }
  }
);

/**
 * POST /api/users/:username/fix-nat
 * Fix NAT rules for a user
 */
router.post(
  '/:username/fix-nat',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const username = String(req.params.username);

      if (!isValidUsername(username)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid username format',
        };
        res.status(400).json(response);
        return;
      }

      const result = await fixNatScript(username);

      if (result.exitCode !== 0) {
        logOperation(req.user?.userId || null, 'FIX_NAT', username, result.stderr, 'failed');
        const response: ApiResponse<null> = {
          code: 500,
          data: null,
          message: `Failed to fix NAT: ${result.stderr || 'Unknown error'}`,
        };
        res.status(500).json(response);
        return;
      }

      logOperation(req.user?.userId || null, 'FIX_NAT', username, result.stdout, 'success');

      const response: ApiResponse<string> = {
        code: 200,
        data: result.stdout,
        message: 'NAT rules fixed successfully',
      };

      res.json(response);
    } catch (err) {
      logger.error('Fix NAT error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: `Failed to fix NAT: ${(err as Error).message}`,
      };
      res.status(500).json(response);
    }
  }
);

/**
 * POST /api/users/:username/odc-server/start-stream
 */
router.post(
  '/:username/odc-server/start-stream',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    const username = String(req.params.username);
    if (!isValidUsername(username)) {
      res.status(400).json({
        code: 400,
        data: null,
        message: 'Invalid username format',
      } satisfies ApiResponse<null>);
      return;
    }

    const dbUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!dbUser) {
      res.status(404).json({
        code: 404,
        data: null,
        message: `User "${username}" not found`,
      } satisfies ApiResponse<null>);
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    try {
      const result = await startOdcServerScript(username, (stream, chunk) => {
        writeNdjson(res, { type: stream, text: chunk });
      });

      if (result.exitCode !== 0) {
        logOperation(
          req.user?.userId || null,
          'ODC_SERVER_START',
          username,
          result.stderr,
          'failed'
        );
        writeNdjson(res, {
          type: 'error',
          message: result.stderr || 'Failed to start ODC server',
          script_log: toScriptLog(result),
          exit_code: result.exitCode,
        });
        res.end();
        return;
      }

      logOperation(
        req.user?.userId || null,
        'ODC_SERVER_START',
        username,
        'pm2 odc-server',
        'success'
      );

      const dbRow = db
        .prepare('SELECT container_ip FROM users WHERE username = ?')
        .get(username) as { container_ip: string | null } | undefined;

      const statusResult = await getOdcServerStatusScript(
        username,
        dbRow?.container_ip ?? null
      );
      const odcStatus =
        statusResult.exitCode === 0
          ? parseOdcServerStatusOutput(statusResult.stdout)
          : null;

      writeNdjson(res, {
        type: 'done',
        success: true,
        data: {
          username,
          message: 'ODC server started',
          script_log: toScriptLog(result),
          odc_status: odcStatus,
        },
        exit_code: result.exitCode,
      });
      res.end();
    } catch (err) {
      logger.error('Start ODC server stream error:', err);
      writeNdjson(res, {
        type: 'error',
        message: `Failed to start ODC server: ${(err as Error).message}`,
      });
      res.end();
    }
  }
);

/**
 * POST /api/users/:username/odc-server/stop-stream
 */
router.post(
  '/:username/odc-server/stop-stream',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    const username = String(req.params.username);
    if (!isValidUsername(username)) {
      res.status(400).json({
        code: 400,
        data: null,
        message: 'Invalid username format',
      } satisfies ApiResponse<null>);
      return;
    }

    const dbUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!dbUser) {
      res.status(404).json({
        code: 404,
        data: null,
        message: `User "${username}" not found`,
      } satisfies ApiResponse<null>);
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    try {
      const result = await stopOdcServerScript(username, (stream, chunk) => {
        writeNdjson(res, { type: stream, text: chunk });
      });

      if (result.exitCode !== 0) {
        logOperation(
          req.user?.userId || null,
          'ODC_SERVER_STOP',
          username,
          result.stderr,
          'failed'
        );
        writeNdjson(res, {
          type: 'error',
          message: result.stderr || 'Failed to stop ODC server',
          script_log: toScriptLog(result),
          exit_code: result.exitCode,
        });
        res.end();
        return;
      }

      logOperation(
        req.user?.userId || null,
        'ODC_SERVER_STOP',
        username,
        'pm2 odc-server',
        'success'
      );

      const dbRow = db
        .prepare('SELECT container_ip FROM users WHERE username = ?')
        .get(username) as { container_ip: string | null } | undefined;

      const statusResult = await getOdcServerStatusScript(
        username,
        dbRow?.container_ip ?? null
      );
      const odcStatus =
        statusResult.exitCode === 0
          ? parseOdcServerStatusOutput(statusResult.stdout)
          : null;

      writeNdjson(res, {
        type: 'done',
        success: true,
        data: {
          username,
          message: 'ODC server stopped',
          script_log: toScriptLog(result),
          odc_status: odcStatus,
        },
        exit_code: result.exitCode,
      });
      res.end();
    } catch (err) {
      logger.error('Stop ODC server stream error:', err);
      writeNdjson(res, {
        type: 'error',
        message: `Failed to stop ODC server: ${(err as Error).message}`,
      });
      res.end();
    }
  }
);

/**
 * GET /api/users/:username/odc-env
 */
router.get(
  '/:username/odc-env',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const username = String(req.params.username);
      if (!isValidUsername(username)) {
        res.status(400).json({
          code: 400,
          data: null,
          message: 'Invalid username format',
        } satisfies ApiResponse<null>);
        return;
      }

      const dbUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (!dbUser) {
        res.status(404).json({
          code: 404,
          data: null,
          message: `User "${username}" not found`,
        } satisfies ApiResponse<null>);
        return;
      }

      const [statusResult, configResult] = await Promise.all([
        getOdcEnvStatusScript(username),
        getOdcEnvConfigScript(username),
      ]);
      const scriptStatus =
        statusResult.exitCode === 0
          ? parseOdcEnvStatusOutput(statusResult.stdout)
          : null;
      const scriptConfig =
        configResult.exitCode === 0
          ? parseOdcEnvConfigOutput(configResult.stdout)
          : null;

      const status = buildOdcEnvStatus(username, scriptStatus, scriptConfig);
      if (!status.config) {
        status.config = defaultOdcEnvConfig(username);
      }

      res.json({
        code: 200,
        data: status,
        message: 'Success',
      } satisfies ApiResponse<OdcEnvironmentStatus>);
    } catch (err) {
      logger.error('Get ODC env error:', err);
      res.status(500).json({
        code: 500,
        data: null,
        message: `Failed to get ODC environment: ${(err as Error).message}`,
      } satisfies ApiResponse<null>);
    }
  }
);

async function handleOdcEnvStream(
  req: Request,
  res: Response,
  username: string,
  mode: 'init' | 'apply'
): Promise<void> {
  let envConfig;
  try {
    envConfig = validateOdcEnvPayload(req.body as Record<string, unknown>, username);
  } catch (err) {
    res.status(400).json({
      code: 400,
      data: null,
      message: (err as Error).message,
    } satisfies ApiResponse<null>);
    return;
  }

  if (mode === 'apply' && !(await isOdcConfigPresentInContainer(username))) {
    res.status(400).json({
      code: 400,
      data: null,
      message: '未找到 ODC 配置文件，请先执行初始化',
    } satisfies ApiResponse<null>);
    return;
  }

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const scriptArgs = buildOdcEnvScriptArgs(mode, username, envConfig);

  try {
    const result = await runOdcEnvScript(scriptArgs, (stream, chunk) => {
      writeNdjson(res, { type: stream, text: chunk });
    });

    if (result.exitCode !== 0) {
      logOperation(
        req.user?.userId || null,
        mode === 'init' ? 'ODC_ENV_INIT' : 'ODC_ENV_CONFIGURE',
        username,
        result.stderr,
        'failed'
      );
      writeNdjson(res, {
        type: 'error',
        message: result.stderr || 'ODC environment script failed',
        script_log: toScriptLog(result),
        exit_code: result.exitCode,
      });
      res.end();
      return;
    }

    logOperation(
      req.user?.userId || null,
      mode === 'init' ? 'ODC_ENV_INIT' : 'ODC_ENV_CONFIGURE',
      username,
      `agent=${envConfig.default_agent}, port=${envConfig.odc_port}`,
      'success'
    );

    const streamResult: OdcEnvironmentStreamResult = {
      username,
      message:
        mode === 'init'
          ? 'ODC environment initialized successfully'
          : 'ODC environment configured successfully',
      script_log: toScriptLog(result),
    };

    writeNdjson(res, {
      type: 'done',
      success: true,
      data: streamResult,
      exit_code: result.exitCode,
    });
    res.end();
  } catch (err) {
    logger.error('ODC env stream error:', err);
    writeNdjson(res, {
      type: 'error',
      message: `Failed to run ODC environment script: ${(err as Error).message}`,
    });
    res.end();
  }
}

/**
 * POST /api/users/:username/odc-env/init-stream
 */
router.post(
  '/:username/odc-env/init-stream',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    const username = String(req.params.username);
    if (!isValidUsername(username)) {
      res.status(400).json({
        code: 400,
        data: null,
        message: 'Invalid username format',
      } satisfies ApiResponse<null>);
      return;
    }

    const dbUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!dbUser) {
      res.status(404).json({
        code: 404,
        data: null,
        message: `User "${username}" not found`,
      } satisfies ApiResponse<null>);
      return;
    }

    await handleOdcEnvStream(req, res, username, 'init');
  }
);

/**
 * POST /api/users/:username/odc-env/configure-stream
 */
router.post(
  '/:username/odc-env/configure-stream',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    const username = String(req.params.username);
    if (!isValidUsername(username)) {
      res.status(400).json({
        code: 400,
        data: null,
        message: 'Invalid username format',
      } satisfies ApiResponse<null>);
      return;
    }

    const dbUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!dbUser) {
      res.status(404).json({
        code: 404,
        data: null,
        message: `User "${username}" not found`,
      } satisfies ApiResponse<null>);
      return;
    }

    await handleOdcEnvStream(req, res, username, 'apply');
  }
);

/**
 * GET /api/users/:username/info
 * Get detailed container info for a user
 */
router.get(
  '/:username/info',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const username = String(req.params.username);

      if (!isValidUsername(username)) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'Invalid username format',
        };
        res.status(400).json(response);
        return;
      }

      const user = db.prepare(
        'SELECT username, ssh_port, container_ip FROM users WHERE username = ?'
      ).get(username) as { username: string; ssh_port: number; container_ip: string } | undefined;

      if (!user) {
        const response: ApiResponse<null> = {
          code: 404,
          data: null,
          message: `User "${username}" not found`,
        };
        res.status(404).json(response);
        return;
      }

      if (!user.ssh_port || !user.container_ip) {
        const response: ApiResponse<null> = {
          code: 400,
          data: null,
          message: 'User container not fully configured',
        };
        res.status(400).json(response);
        return;
      }

      const info = await getContainerInfo(user.username, user.container_ip, user.ssh_port);

      const response: ApiResponse<ContainerInfo> = {
        code: 200,
        data: info,
        message: 'Success',
      };

      res.json(response);
    } catch (err) {
      logger.error('Get user info error:', err);
      const response: ApiResponse<null> = {
        code: 500,
        data: null,
        message: `Failed to get user info: ${(err as Error).message}`,
      };
      res.status(500).json(response);
    }
  }
);

export default router;
