import { z } from 'zod';

const envSchema = z.object({
  // Application
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),

  // Frontend Origin for CORS
  FRONTEND_ORIGIN: z.string().url(),

  // Database (Neon PostgreSQL)
  DATABASE_URL: z.string().url().startsWith('postgresql://'),
  DATABASE_URL_DIRECT: z.string().url().startsWith('postgresql://'),

  // JWT Secrets
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),

  // Backblaze B2
  B2_ENDPOINT: z.string().url(),
  B2_KEY_ID: z.string().min(1),
  B2_APP_KEY: z.string().min(1),
  B2_BUCKET: z.string().min(1),
  B2_REGION: z.string().min(1).default('us-west-004'),

  // File Encryption
  FILE_ENCRYPTION_KEY: z.string().min(43, 'FILE_ENCRYPTION_KEY must be 32-byte base64 (43+ chars)'),

  // Google Gemini API
  GEMINI_API_KEY: z.string().min(1),
  LLM_PRIMARY_MODEL: z.string().default('gemini-1.5-flash'),
  LLM_BULK_MODEL: z.string().default('gemini-1.5-flash-8b'),
  EMBEDDING_MODEL: z.string().default('embedding-001'),

  // Email (Brevo)
  BREVO_API_KEY: z.string().min(1),
  EMAIL_FROM: z.string().email(),
  EMAIL_FROM_NAME: z.string().default('TaxVault'),

  // Worker
  RUN_WORKER: z.enum(['true', 'false']).default('false'),

  // Logging
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${errors}`);
  }

  cachedEnv = result.data;
  return cachedEnv;
}

export function validateEnv(): void {
  getEnv();
}