import { sql } from 'drizzle-orm';
import { getDb, requireDb } from './client.js';

/**
 * Best-effort schema creation for Phase 1. The canonical, versioned
 * migrations live in /drizzle and are applied with `npm run db:migrate`
 * once DATABASE_URL is available; this helper keeps `npm run db:seed`
 * usable on a brand-new database.
 */
export async function ensureSchema(): Promise<void> {
  const db = requireDb();

  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE user_role AS ENUM ('system_admin','org_admin','tax_manager','tax_analyst','external_auditor');
    EXCEPTION WHEN duplicate_object THEN null; END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE user_status AS ENUM ('active','invited','suspended');
    EXCEPTION WHEN duplicate_object THEN null; END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE contact_status AS ENUM ('new','read','replied','archived');
    EXCEPTION WHEN duplicate_object THEN null; END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE token_kind AS ENUM ('email_verification','password_reset','invite');
    EXCEPTION WHEN duplicate_object THEN null; END $$;
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenants (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      fiscal_year_start integer NOT NULL DEFAULT 7,
      settings jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name text NOT NULL,
      email text NOT NULL,
      password_hash text NOT NULL,
      role user_role NOT NULL DEFAULT 'tax_analyst',
      status user_status NOT NULL DEFAULT 'active',
      email_verified_at timestamptz,
      failed_login_count integer NOT NULL DEFAULT 0,
      locked_until timestamptz,
      last_login_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS users_tenant_idx ON users (tenant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash text NOT NULL,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS refresh_tokens_hash_unique ON refresh_tokens (token_hash)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS one_time_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      kind token_kind NOT NULL,
      user_id uuid REFERENCES users(id) ON DELETE CASCADE,
      tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
      email text,
      role user_role,
      token_hash text NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS one_time_tokens_hash_unique ON one_time_tokens (token_hash)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS one_time_tokens_kind_email_idx ON one_time_tokens (kind, email)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      email text NOT NULL,
      company text,
      subject text NOT NULL,
      message text NOT NULL,
      status contact_status NOT NULL DEFAULT 'new',
      ip text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS contact_messages_created_idx ON contact_messages (created_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id bigserial PRIMARY KEY,
      tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      action text NOT NULL,
      entity_type text,
      entity_id text,
      ip text,
      user_agent text,
      metadata jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS audit_logs_tenant_created_idx ON audit_logs (tenant_id, created_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs (action)`);
}

export { getDb };
