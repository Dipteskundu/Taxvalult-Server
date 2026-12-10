import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { USER_ROLES, USER_STATUSES } from '../types/roles.js';
import {
  CASE_STATUSES,
  CONFIDENTIALITY_LEVELS,
  DOCUMENT_STATUSES,
} from '../config/tax.js';

/**
 * Postgres `tsvector` column (FR-SEARCH). Drizzle has no built-in type for it,
 * so it is declared as a custom type; full-text vectors are generated columns
 * so they can never drift from the text they index.
 */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => 'tsvector',
});

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const userRoleEnum = pgEnum('user_role', USER_ROLES);
export const userStatusEnum = pgEnum('user_status', USER_STATUSES);
export const contactStatusEnum = pgEnum('contact_status', ['new', 'read', 'replied', 'archived']);
export const tokenKindEnum = pgEnum('token_kind', ['email_verification', 'password_reset', 'invite']);
export const caseStatusEnum = pgEnum('case_status', CASE_STATUSES);
export const documentStatusEnum = pgEnum('document_status', DOCUMENT_STATUSES);
export const confidentialityEnum = pgEnum('confidentiality_level', CONFIDENTIALITY_LEVELS);

// Notice assistant + gap analysis (FR-NOTICE, FR-GAP)
export const noticeStatusEnum = pgEnum('notice_status', ['pending', 'extracted', 'confirmed', 'failed']);
export const noticeItemTypeEnum = pgEnum('notice_item_type', ['period', 'topic', 'document_request', 'deadline']);
export const checklistStatusEnum = pgEnum('checklist_status', ['present', 'missing', 'needs_review', 'not_applicable']);

// ---------------------------------------------------------------------------
// Tenants and users (FR-AUTH, FR-ORG)
// ---------------------------------------------------------------------------

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  fiscalYearStart: integer('fiscal_year_start').notNull().default(7), // month, 1-12 (July for Bangladesh)
  settings: jsonb('settings').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: userRoleEnum('role').notNull().default('tax_analyst'),
    status: userStatusEnum('status').notNull().default('active'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_email_unique').on(table.email),
    index('users_tenant_idx').on(table.tenantId),
  ],
);

// ---------------------------------------------------------------------------
// Refresh tokens (FR-AUTH-03): only the SHA-256 hash is stored
// ---------------------------------------------------------------------------

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('refresh_tokens_hash_unique').on(table.tokenHash),
    index('refresh_tokens_user_idx').on(table.userId),
  ],
);

// ---------------------------------------------------------------------------
// Single-purpose tokens: e-mail verification, password reset, invitations
// (SRS 7.2 - tokens are stored only as hashes)
// ---------------------------------------------------------------------------

export const oneTimeTokens = pgTable(
  'one_time_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: tokenKindEnum('kind').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email'), // invitations are addressed to an email before a user exists
    role: userRoleEnum('role'), // role granted when an invitation is accepted
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('one_time_tokens_hash_unique').on(table.tokenHash),
    index('one_time_tokens_kind_email_idx').on(table.kind, table.email),
  ],
);

// ---------------------------------------------------------------------------
// Contact messages (FR-WEB-08)
// ---------------------------------------------------------------------------

export const contactMessages = pgTable(
  'contact_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    company: text('company'),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    status: contactStatusEnum('status').notNull().default('new'),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contact_messages_created_idx').on(table.createdAt)],
);

// ---------------------------------------------------------------------------
// Audit trail (FR-LOG): append-only by convention; no update/delete code paths
// ---------------------------------------------------------------------------

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_tenant_created_idx').on(table.tenantId, table.createdAt),
    index('audit_logs_action_idx').on(table.action),
  ],
);

// ---------------------------------------------------------------------------
// Cases (FR-CASE): a tax matter scoped to a tenant, with status and deadline
// ---------------------------------------------------------------------------

export const cases = pgTable(
  'cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    caseNumber: text('case_number'),
    taxType: text('tax_type').notNull(),
    /** Postgres text[]: the case may span several tax years (SRS 7.1). */
    taxYears: text('tax_years').array().notNull().default([]),
    authority: text('authority'),
    status: caseStatusEnum('status').notNull().default('open'),
    deadline: timestamp('deadline', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** Increments each time a closed case is reopened (FR-CASE-06). */
    reopenedCount: integer('reopened_count').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('cases_tenant_status_idx').on(table.tenantId, table.status),
    index('cases_tenant_tax_type_idx').on(table.tenantId, table.taxType),
    index('cases_deadline_idx').on(table.deadline),
    uniqueIndex('cases_tenant_number_unique')
      .on(table.tenantId, table.caseNumber)
      .where(sql`${table.caseNumber} IS NOT NULL`),
  ],
);

/** Assignees on a case (FR-CASE-01); also the input to canEditCase (FR-ORG-03). */
export const caseAssignees = pgTable(
  'case_assignees',
  {
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.caseId, table.userId] })],
);

/** Many-to-many link between cases and documents (FR-CASE-03). */
export const caseDocuments = pgTable(
  'case_documents',
  {
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    linkedBy: uuid('linked_by').references(() => users.id, { onDelete: 'set null' }),
    linkedAt: timestamp('linked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.caseId, table.documentId] }),
    index('case_documents_document_idx').on(table.documentId),
  ],
);

// ---------------------------------------------------------------------------
// Documents (FR-DOC): metadata, ingestion status and storage location.
// The original bytes live in the storage adapter, encrypted at rest.
// ---------------------------------------------------------------------------

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    originalName: text('original_name').notNull(),
    docType: text('doc_type'),
    taxType: text('tax_type'),
    taxYear: integer('tax_year'),
    counterparty: text('counterparty'),
    tags: text('tags').array().notNull().default([]),
    confidentiality: confidentialityEnum('confidentiality').notNull().default('internal'),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    /** Ingestion pipeline state (SRS 3.2). */
    status: documentStatusEnum('status').notNull().default('pending'),
    /** Why processing failed, in plain language; shown next to Retry. */
    statusReason: text('status_reason'),
    /** Raw extracted text; Slice B chunks and embeds this (AI-01). */
    extractedText: text('extracted_text'),
    extractedAt: timestamp('extracted_at', { withTimezone: true }),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    /** Soft delete with a restore window (FR-DOC-10). */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Weighted metadata vector for keyword search (FR-SEARCH-01). */
    searchVector: tsvector('search_vector').generatedAlwaysAs(sql`
      setweight(to_tsvector('english', coalesce("title", '')), 'A') ||
      setweight(to_tsvector('english', coalesce("original_name", '') || ' ' || coalesce("counterparty", '')), 'B') ||
      setweight(to_tsvector('english', coalesce("doc_type", '') || ' ' || coalesce("tax_type", '')), 'C')
    `),
  },
  (table) => [
    index('documents_tenant_created_idx').on(table.tenantId, table.createdAt),
    index('documents_tenant_status_idx').on(table.tenantId, table.status),
    index('documents_tenant_sha_idx').on(table.tenantId, table.sha256),
    index('documents_tenant_tax_type_idx').on(table.tenantId, table.taxType),
    // Weighted metadata vector for keyword search (FR-SEARCH-01): title rules,
    // then file name and counterparty, then classification. Tags are excluded
    // because array_to_string is not immutable (tags remain a filter,
    // FR-SEARCH-02) — they are almost always covered by title or body text.
    index('documents_search_vector_idx').using('gin', table.searchVector),
  ],
);

/** Version history (FR-DOC-08): files are never overwritten, only superseded. */
export const documentVersions = pgTable(
  'document_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    storageKey: text('storage_key').notNull(),
    sha256: text('sha256').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    mimeType: text('mime_type').notNull(),
    originalName: text('original_name').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('document_versions_doc_version_unique')
      .on(table.documentId, table.version),
  ],
);

// ---------------------------------------------------------------------------
// Search chunks (SRS 3.2 step 4, FR-SEARCH-01/04)
// One row per ~800-character slice of extracted text, keeping the source page
// number so results can cite document + page. Rows are immutable: the worker
// replaces a document's chunks wholesale whenever it re-ingests.
// ---------------------------------------------------------------------------

export const chunks = pgTable(
  'chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    /** 1-based source page (FR-SEARCH-04); non-PDF formats are always 1. */
    page: integer('page').notNull().default(1),
    /** 0-based sequence across the whole document. */
    chunkIndex: integer('chunk_index').notNull(),
    text: text('text').notNull(),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`to_tsvector('english', coalesce("text", ''))`,
    ),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('chunks_search_vector_idx').using('gin', table.searchVector),
    index('chunks_document_idx').on(table.documentId),
    index('chunks_tenant_idx').on(table.tenantId),
    uniqueIndex('chunks_doc_index_unique').on(table.documentId, table.chunkIndex),
  ],
);

// ---------------------------------------------------------------------------
// Audit notices (FR-NOTICE-01..06): intake, AI extraction, response checklist
// ---------------------------------------------------------------------------
//
// A notice belongs to a case. Its source is either pasted text or an uploaded
// vault document (whose extracted text the ingest worker produces). Extracted
// items stay *suggestions* (confirmed=false) until a human reviews and saves
// them (FR-NOTICE-02); only then is the response checklist built.

export const notices = pgTable(
  'notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** 'paste' | 'document' */
    sourceType: text('source_type').notNull().default('paste'),
    documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
    rawText: text('raw_text'),
    status: noticeStatusEnum('status').notNull().default('pending'),
    statusReason: text('status_reason'),
    deadline: timestamp('deadline', { withTimezone: true }),
    extractedAt: timestamp('extracted_at', { withTimezone: true }),
    extractedBy: uuid('extracted_by').references(() => users.id, { onDelete: 'set null' }),
    coverSummary: text('cover_summary'),
    coverGeneratedAt: timestamp('cover_generated_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notices_tenant_case_idx').on(table.tenantId, table.caseId),
    index('notices_tenant_created_idx').on(table.tenantId, table.createdAt),
  ],
);

export const noticeItems = pgTable(
  'notice_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    noticeId: uuid('notice_id')
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    type: noticeItemTypeEnum('type').notNull(),
    text: text('text').notNull(),
    /** False = AI suggestion awaiting human review (FR-NOTICE-02). */
    confirmed: boolean('confirmed').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notice_items_notice_idx').on(table.noticeId),
    index('notice_items_tenant_idx').on(table.tenantId),
  ],
);

/** Response checklist (FR-NOTICE-03/04): one row per extracted item. */
export const noticeChecklistItems = pgTable(
  'notice_checklist_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    noticeId: uuid('notice_id')
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => noticeItems.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
    chunkId: uuid('chunk_id').references(() => chunks.id, { onDelete: 'set null' }),
    /** Source page of the matched chunk (FR-SEARCH-04). */
    page: integer('page'),
    status: checklistStatusEnum('status').notNull().default('missing'),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    dueDate: timestamp('due_date', { withTimezone: true }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notice_checklist_item_unique').on(table.itemId),
    index('notice_checklist_notice_idx').on(table.noticeId),
    index('notice_checklist_tenant_idx').on(table.tenantId),
  ],
);

// ---------------------------------------------------------------------------
// Gap analysis (FR-GAP): tenant templates + per-case status overrides
// Built-in templates live in code (gap-analysis/templates.ts); only
// tenant-customised templates and human overrides are stored.
// ---------------------------------------------------------------------------

export const gapTemplates = pgTable(
  'gap_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    taxType: text('tax_type').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('gap_templates_tenant_idx').on(table.tenantId, table.taxType)],
);

export const gapTemplateItems = pgTable(
  'gap_template_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => gapTemplates.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    /** Search terms used to match vault documents to this requirement. */
    terms: text('terms').array().notNull().default([]),
    required: boolean('required').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('gap_template_items_template_idx').on(table.templateId)],
);

/** Human overrides ("not applicable", forced present/missing) per case item. */
export const gapOverrides = pgTable(
  'gap_overrides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    /** Stable key: template item id, or 'builtin:<label>' for built-ins. */
    itemKey: text('item_key').notNull(),
    status: checklistStatusEnum('status').notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('gap_overrides_case_item_unique').on(table.tenantId, table.caseId, table.itemKey),
    index('gap_overrides_case_idx').on(table.caseId),
  ],
);

// ---------------------------------------------------------------------------
// Type exports
// ---------------------------------------------------------------------------

export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type RefreshToken = typeof refreshTokens.$inferSelect;
export type OneTimeToken = typeof oneTimeTokens.$inferSelect;
export type ContactMessage = typeof contactMessages.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type Case = typeof cases.$inferSelect;
export type NewCase = typeof cases.$inferInsert;
export type CaseAssignee = typeof caseAssignees.$inferSelect;
export type CaseDocument = typeof caseDocuments.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type Chunk = typeof chunks.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type DocumentVersion = typeof documentVersions.$inferSelect;
export type Notice = typeof notices.$inferSelect;
export type NewNotice = typeof notices.$inferInsert;
export type NoticeItem = typeof noticeItems.$inferSelect;
export type NoticeChecklistItem = typeof noticeChecklistItems.$inferSelect;
export type GapTemplate = typeof gapTemplates.$inferSelect;
export type GapTemplateItem = typeof gapTemplateItems.$inferSelect;
export type GapOverride = typeof gapOverrides.$inferSelect;
