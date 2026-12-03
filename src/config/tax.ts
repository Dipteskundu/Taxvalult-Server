/**
 * Canonical tax/document vocabulary for the vault (SRS Appendix A, FR-ADMIN-01).
 *
 * These are tenant-agnostic defaults; per-tenant configuration of document
 * types, tax types and tags lands with the administration module. Everything
 * in the API that accepts a tax type, document type or confidentiality level
 * validates against these lists so the client and server never disagree.
 */

export const TAX_TYPES = [
  'corporate_income_tax',
  'vat',
  'withholding_tax',
  'advance_income_tax',
  'turnover_tax',
  'customs_duty',
  'other',
] as const;
export type TaxType = (typeof TAX_TYPES)[number];

export const DOCUMENT_TYPES = [
  'invoice',
  'contract',
  'filed_return',
  'acknowledgement',
  'challan',
  'receipt',
  'withholding_certificate',
  'intercompany_agreement',
  'transfer_pricing_document',
  'financial_statement',
  'bank_statement',
  'correspondence',
  'board_resolution',
  'working_paper',
  'other',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** SRS 7.1 Document.confidentiality. Visibility enforcement is a Could (FR-DOC-12). */
export const CONFIDENTIALITY_LEVELS = ['public', 'internal', 'confidential'] as const;
export type ConfidentialityLevel = (typeof CONFIDENTIALITY_LEVELS)[number];

/** SRS FR-CASE-02. */
export const CASE_STATUSES = [
  'open',
  'in_review',
  'response_submitted',
  'closed',
  'reopened',
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

/** SRS 3.2 ingestion pipeline states. */
export const DOCUMENT_STATUSES = [
  'pending',
  'processing',
  'ready',
  'failed',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/**
 * Allowed case status transitions (FR-CASE-02, FR-CASE-06).
 * Reopening a closed case is explicit and preserves history.
 */
export const CASE_STATUS_TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  open: ['in_review', 'closed'],
  in_review: ['response_submitted', 'open', 'closed'],
  response_submitted: ['closed', 'in_review'],
  closed: ['reopened'],
  reopened: ['open', 'in_review', 'closed'],
};

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return CASE_STATUS_TRANSITIONS[from].includes(to);
}

/** Human labels used by the UI and API messages. */
export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  open: 'Open',
  in_review: 'In Review',
  response_submitted: 'Response Submitted',
  closed: 'Closed',
  reopened: 'Reopened',
};

export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  pending: 'Pending',
  processing: 'Processing',
  ready: 'Ready',
  failed: 'Failed',
};
