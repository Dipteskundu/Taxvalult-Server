import { createApp } from './app.js';
import { env, usingDevSecrets } from './config/env.js';
import { logger } from './config/logger.js';
import { closeDatabase, pingDatabase } from './db/client.js';
import { registerIngestWorker, recoverStaleJobs } from './jobs/ingest.worker.js';

async function start(): Promise<void> {
  if (usingDevSecrets && env.NODE_ENV === 'production') {
    // env.ts already exits for production without secrets; this is a belt-and-braces log.
    logger.fatal('JWT secrets must be set in production');
    process.exit(1);
  }
  if (usingDevSecrets) {
    logger.warn('Using built-in development JWT secrets (set JWT_ACCESS_SECRET/JWT_REFRESH_SECRET)');
  }
  if (!env.DATABASE_URL) {
    logger.warn('DATABASE_URL not set - running in degraded mode; /health will report db: unconfigured');
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, version: env.version },
      'taxvault-api listening',
    );
    // Warm the database connection so the first user request is fast (NFR-F-03)
    void pingDatabase().then((status) => logger.info({ db: status }, 'database warm-up'));
  });

  // Background ingestion runs inside the API process for the MVP (DEP-12).
  registerIngestWorker();
  void recoverStaleJobs().catch((err) =>
    logger.warn({ err }, 'failed to recover stale ingestion jobs'),
  );

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(() => {
      void closeDatabase().finally(() => process.exit(0));
    });
    // Force exit if connections refuse to close
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled rejection');
  });
}

void start();
