import { createApp, connectDatabase, disconnectDatabase } from './app.js';
import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { startWorker } from './jobs/index.js';

const env = getEnv();

async function main() {
  try {
    validateEnv();

    await connectDatabase();

    const app = createApp();

    const server = app.listen(env.PORT, () => {
      logger.info(`Server started on port ${env.PORT} in ${env.NODE_ENV} mode`);
    });

    if (env.RUN_WORKER === 'true') {
      await startWorker();
      logger.info('Background worker started in same process');
    }

    const shutdown = async (signal: string) => {
      logger.info('Shutdown signal received', { signal });
      server.close(async () => {
        logger.info('HTTP server closed');
        try {
          await disconnectDatabase();
          logger.info('Graceful shutdown complete');
          process.exit(0);
        } catch (error) {
          logger.error('Error during shutdown', { error });
          process.exit(1);
        }
      });

      setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
      }, 10000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught exception', { error });
      shutdown('uncaughtException');
    });
    process.on('unhandledRejection', (reason) => {
      logger.error('Unhandled rejection', { reason });
      shutdown('unhandledRejection');
    });
  } catch (error) {
    logger.error('Failed to start server', { error });
    process.exit(1);
  }
}

function validateEnv(): void {
  try {
    getEnv();
  } catch (error) {
    logger.error('Environment validation failed', { error });
    throw error;
  }
}

main();