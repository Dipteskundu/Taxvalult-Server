import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { pingDatabase } from '../../db/client.js';

/**
 * GET /health - wakes free-tier hosts and reports status (NFR-F-01, DEP-07/11).
 * Always returns 200 when the process is alive; the `db` field reports
 * connectivity so monitoring can distinguish degraded mode.
 */
export async function health(_req: Request, res: Response): Promise<void> {
  const db = await pingDatabase();
  res.status(200).json({
    status: db === 'down' ? 'degraded' : 'ok',
    version: env.version,
    commit: env.GIT_COMMIT,
    db,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}
