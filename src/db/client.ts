import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/errors.js';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;

let pool: pg.Pool | null = null;
let database: Database | null = null;

function createDatabase(connectionString: string): Database {
  const p = new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  p.on('error', (err) => logger.error({ err }, 'unexpected postgres pool error'));
  pool = p;
  return drizzle(p, { schema });
}

/**
 * Returns the shared Drizzle instance, creating it on first use.
 * Returns null when DATABASE_URL is not configured (degraded dev mode).
 */
export function getDb(): Database | null {
  if (!env.DATABASE_URL) return null;
  if (!database) {
    database = createDatabase(env.DATABASE_URL);
  }
  return database;
}

/** Throws a friendly error when the database is required but not configured. */
export function requireDb(): Database {
  const db = getDb();
  if (!db) {
    throw ApiError.serviceUnavailable(
      'The database is not configured. Add DATABASE_URL to server/.env (see .env.example) and restart.',
    );
  }
  return db;
}

/**
 * Trivial query used by GET /health to wake free-tier hosts and verify
 * connectivity (NFR-F-01). Retries up to 3 times with backoff (NFR-F-03).
 */
export async function pingDatabase(): Promise<'up' | 'down' | 'unconfigured'> {
  if (!env.DATABASE_URL) return 'unconfigured';
  if (!getDb()) return 'unconfigured';

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      if (!pool) return 'unconfigured';
      await pool.query('SELECT 1');
      return 'up';
    } catch (err) {
      lastError = err;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** (attempt - 1)));
      }
    }
  }
  logger.warn({ err: lastError }, 'database ping failed after retries');
  return 'down';
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    database = null;
  }
}
