import { createRequire } from 'node:module';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const require = createRequire(import.meta.url);
let pkgVersion = '0.1.0';
try {
  pkgVersion = (require('../../package.json') as { version: string }).version;
} catch {
  // dist layout may differ; fall back to the default below
}

const DEV_ACCESS_SECRET = 'development-only-access-secret-0123456789abcdef';
const DEV_REFRESH_SECRET = 'development-only-refresh-secret-0123456789abcdef';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  // CORS: single explicit origin, never a wildcard (DEP-04)
  FRONTEND_ORIGIN: z.url().default('http://localhost:3000'),

  // Optional at boot: the API starts in degraded mode without it (see /health)
  DATABASE_URL: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || v.startsWith('postgres://') || v.startsWith('postgresql://'), {
      message: 'DATABASE_URL must be a postgres:// or postgresql:// URL',
    })
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  JWT_ACCESS_SECRET: z.string().min(32).optional(),
  JWT_REFRESH_SECRET: z.string().min(32).optional(),
  ACCESS_TOKEN_TTL: z
    .string()
    .regex(/^\d+[smhd]$/, 'ACCESS_TOKEN_TTL must look like 15m, 1h or 7d')
    .default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  REFRESH_TOKEN_TTL_DAYS_REMEMBER: z.coerce.number().int().positive().default(30),

  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),

  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  // LLM adapter (optional in Phase 1; falls back to the mock provider)
  GEMINI_API_KEY: z.string().trim().optional().transform((v) => (v && v.length > 0 ? v : undefined)),
  LLM_PRIMARY_MODEL: z.string().default('gemini-3.6-flash'),
  LLM_BULK_MODEL: z.string().default('gemini-3.5-flash-lite'),
  EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),

  CONTACT_INBOX_EMAIL: z.email().default('admin@taxvault.example'),
  EMAIL_FROM: z.string().default('noreply@taxvault.example'),

  // File storage (SRS 3.4.2). `local` is the default until B2 credentials
  // exist; the S3 adapter slots in behind the same interface later.
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().trim().default('./storage'),
  // AES-256-GCM key for application-level file encryption (NFR-S-01).
  // Derived from a dev value when unset so local development works.
  FILE_ENCRYPTION_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // Upload limits (FR-DOC-02)
  UPLOAD_MAX_MB: z.coerce.number().int().positive().max(512).default(50),
  UPLOAD_MAX_FILES: z.coerce.number().int().positive().max(50).default(20),

  REFRESH_COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  GIT_COMMIT: z.string().default('dev'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  process.exit(1);
}

const raw = parsed.data;

if (raw.NODE_ENV === 'production' && (!raw.JWT_ACCESS_SECRET || !raw.JWT_REFRESH_SECRET)) {
  console.error(
    'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are required in production (minimum 32 characters).',
  );
  process.exit(1);
}

const usingDevSecrets = !raw.JWT_ACCESS_SECRET || !raw.JWT_REFRESH_SECRET;

export { usingDevSecrets };

export const env = Object.freeze({
  ...raw,
  JWT_ACCESS_SECRET: raw.JWT_ACCESS_SECRET ?? DEV_ACCESS_SECRET,
  JWT_REFRESH_SECRET: raw.JWT_REFRESH_SECRET ?? DEV_REFRESH_SECRET,
  usingDevSecrets,
  version: process.env.APP_VERSION ?? pkgVersion,
});

export type Env = typeof env;
