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
    DO $$ BEGIN
      CREATE TYPE case_status AS ENUM ('open','in_review','response_submitted','closed','reopened');
    EXCEPTION WHEN duplicate_object THEN null; END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE document_status AS ENUM ('pending','processing','ready','failed');
    EXCEPTION WHEN duplicate_object THEN null; END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE confidentiality_level AS ENUM ('public','internal','confidential');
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

  // ---------------------------------------------------------------------
  // Slice A: cases, documents and their links (FR-CASE, FR-DOC)
  // ---------------------------------------------------------------------

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      title text NOT NULL,
      case_number text,
      tax_type text NOT NULL,
      tax_years text[] NOT NULL DEFAULT '{}',
      authority text,
      status case_status NOT NULL DEFAULT 'open',
      deadline timestamptz,
      closed_at timestamptz,
      reopened_count integer NOT NULL DEFAULT 0,
      created_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cases_tenant_status_idx ON cases (tenant_id, status)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cases_tenant_tax_type_idx ON cases (tenant_id, tax_type)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cases_deadline_idx ON cases (deadline)`);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS cases_tenant_number_unique
      ON cases (tenant_id, case_number) WHERE case_number IS NOT NULL
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      title text NOT NULL,
      original_name text NOT NULL,
      doc_type text,
      tax_type text,
      tax_year integer,
      counterparty text,
      tags text[] NOT NULL DEFAULT '{}',
      confidentiality confidentiality_level NOT NULL DEFAULT 'internal',
      mime_type text NOT NULL,
      size_bytes integer NOT NULL,
      sha256 text NOT NULL,
      storage_key text NOT NULL,
      status document_status NOT NULL DEFAULT 'pending',
      status_reason text,
      extracted_text text,
      extracted_at timestamptz,
      uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS documents_tenant_created_idx ON documents (tenant_id, created_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS documents_tenant_status_idx ON documents (tenant_id, status)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS documents_tenant_sha_idx ON documents (tenant_id, sha256)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS documents_tenant_tax_type_idx ON documents (tenant_id, tax_type)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS case_assignees (
      case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assigned_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (case_id, user_id)
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS case_documents (
      case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      linked_by uuid REFERENCES users(id) ON DELETE SET NULL,
      linked_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (case_id, document_id)
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS case_documents_document_idx ON case_documents (document_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS document_versions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      version integer NOT NULL,
      storage_key text NOT NULL,
      sha256 text NOT NULL,
      size_bytes integer NOT NULL,
      mime_type text NOT NULL,
      original_name text NOT NULL,
      created_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (document_id, version)
    );
  `);
}

export { getDb };
