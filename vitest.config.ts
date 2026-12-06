import 'dotenv/config';
import { defineConfig } from 'vitest/config';

/**
 * Loads server/.env so DATABASE_URL (when configured) reaches the
 * integration suite; without a .env the suite still skips as before.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-access-secret-value-0123456789abcdef',
      JWT_REFRESH_SECRET: 'test-refresh-secret-value-0123456789abcdef',
      BCRYPT_ROUNDS: '4',
      LOG_LEVEL: 'silent',
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts'],
    },
  },
});
