import { Router } from 'express';
import type { Request, Response } from 'express';
import { prisma } from '../../app.js';
import { logger } from '../../config/logger.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req: Request, res: Response) => {
  let dbStatus = 'disconnected';
  let dbLatency = 0;

  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatency = Date.now() - dbStart;
    dbStatus = 'connected';
  } catch (error) {
    logger.error('Health check database query failed', { error });
    dbStatus = 'error';
  }

  const version = process.env.npm_package_version || '0.1.0';
  const commit = process.env.GITHUB_SHA || process.env.RENDER_GIT_COMMIT || 'unknown';

  const status = dbStatus === 'connected' ? 'ok' : 'degraded';

  res.status(status === 'ok' ? 200 : 503).json({
    status,
    version,
    commit,
    database: {
      status: dbStatus,
      latencyMs: dbLatency,
    },
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get('/ready', async (req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ready: true });
  } catch {
    res.status(503).json({ ready: false });
  }
});