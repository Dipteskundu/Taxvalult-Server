import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import { canEditCase, canManageCases } from '../../middleware/rbac.js';
import { canTransition, type CaseStatus } from '../../config/tax.js';
import type { AuthUser } from '../../middleware/auth.js';
import type { NewCase } from '../../db/schema.js';
import * as repo from './repository.js';
import type {
  CreateCaseInput,
  ListCasesQuery,
  UpdateCaseInput,
} from './schema.js';

/**
 * Case service: business rules only — status machine, assignee validation
 * and audit recording. Controllers stay thin; repositories stay SQL-only.
 */

export interface CaseView {
  id: string;
  title: string;
  caseNumber: string | null;
  taxType: string;
  taxYears: string[];
  authority: string | null;
  status: string;
  deadline: Date | null;
  closedAt: Date | null;
  reopenedCount: number;
  assigneeIds: string[];
  documentCount?: number;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toView(row: repo.CaseListRow): CaseView {
  const { assigneeIds, documentCount, ...rest } = row;
  return { ...rest, assigneeIds, documentCount };
}

export async function list(actor: AuthUser, query: ListCasesQuery) {
  const { items, total } = await repo.listCases(actor.tenantId, query);
  return {
    items: items.map(toView),
    total,
    limit: query.limit,
    offset: query.offset,
  };
}

export async function get(actor: AuthUser, caseId: string) {
  const row = await repo.getCaseById(actor.tenantId, caseId);
  if (!row) throw ApiError.notFound('Case not found in your organization.');

  const [assigneeIds, linkedDocuments] = await Promise.all([
    repo.getCaseAssignees(caseId),
    repo.listCaseDocuments(actor.tenantId, caseId),
  ]);

  return {
    case: { ...row, assigneeIds, documentCount: linkedDocuments.length },
    documents: linkedDocuments,
  };
}

export async function create(actor: AuthUser, input: CreateCaseInput, ip: string | null) {
  if (!canManageCases(actor.role)) {
    throw ApiError.forbidden('Only case leads can create cases.');
  }

  const assigneeIds = await repo.filterTenantUserIds(actor.tenantId, input.assigneeIds);
  if (assigneeIds.length !== input.assigneeIds.length) {
    throw ApiError.badRequest('One or more assignees are not members of your organization.');
  }

  const created = await repo.insertCase(actor.tenantId, {
    title: input.title,
    caseNumber: input.caseNumber,
    taxType: input.taxType,
    taxYears: input.taxYears.map(String),
    authority: input.authority,
    deadline: input.deadline,
    createdBy: actor.id,
  });

  await repo.setAssignees(created.id, assigneeIds);

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'case.created',
    entityType: 'case',
    entityId: created.id,
    ip,
    metadata: { title: created.title, taxType: created.taxType, status: created.status },
  });

  return { ...created, assigneeIds, documentCount: 0 };
}

/** Guard shared by update/status changes: who may edit this case (FR-ORG-03). */
async function assertCanEdit(actor: AuthUser, caseId: string): Promise<repo.CaseRow> {
  const row = await repo.getCaseById(actor.tenantId, caseId);
  if (!row) throw ApiError.notFound('Case not found in your organization.');

  const assigneeIds = await repo.getCaseAssignees(caseId);
  if (!canEditCase(actor.role, assigneeIds, actor.id)) {
    throw ApiError.forbidden(
      'You can only edit cases you are assigned to. Ask a case lead for access.',
    );
  }
  return row;
}

export async function update(
  actor: AuthUser,
  caseId: string,
  input: UpdateCaseInput,
  ip: string | null,
) {
  const before = await assertCanEdit(actor, caseId);
  const beforeStatus = before.status as CaseStatus;

  // --- Status machine (FR-CASE-02, FR-CASE-06) ---
  let statusChange: { from: CaseStatus; to: CaseStatus } | null = null;
  if (input.status && input.status !== beforeStatus) {
    if (!canManageCases(actor.role)) {
      throw ApiError.forbidden('Only case leads can change a case status.');
    }
    if (!canTransition(beforeStatus, input.status)) {
      throw ApiError.badRequest(
        `A case cannot move from "${beforeStatus}" to "${input.status}".`,
      );
    }
    statusChange = { from: beforeStatus, to: input.status };
  }

  // --- Field updates ---
  const updates: Partial<NewCase> = {
    updatedAt: new Date(),
  };
  if (input.title !== undefined) updates.title = input.title;
  if (input.caseNumber !== undefined) updates.caseNumber = input.caseNumber;
  if (input.taxType !== undefined) updates.taxType = input.taxType;
  if (input.taxYears !== undefined) updates.taxYears = input.taxYears.map(String);
  if (input.authority !== undefined) updates.authority = input.authority;
  if (input.clearDeadline) updates.deadline = null;
  else if (input.deadline !== undefined) updates.deadline = input.deadline;

  if (statusChange) {
    updates.status = statusChange.to;
    if (statusChange.to === 'closed') updates.closedAt = new Date();
    if (statusChange.from === 'closed' && statusChange.to === 'reopened') {
      updates.reopenedCount = before.reopenedCount + 1;
      updates.closedAt = null;
    }
  }

  const hasFieldUpdates = Object.keys(updates).some((k) => k !== 'updatedAt');
  if (!hasFieldUpdates && !statusChange && input.assigneeIds === undefined) {
    throw ApiError.badRequest('Nothing to update.');
  }

  if (input.assigneeIds !== undefined) {
    if (!canManageCases(actor.role)) {
      throw ApiError.forbidden('Only case leads can change assignees.');
    }
    const valid = await repo.filterTenantUserIds(actor.tenantId, input.assigneeIds);
    if (valid.length !== input.assigneeIds.length) {
      throw ApiError.badRequest('One or more assignees are not members of your organization.');
    }
    await repo.setAssignees(caseId, valid);
  }

  const updated =
    hasFieldUpdates || statusChange ? await repo.updateCaseRow(caseId, updates) : before;
  if (!updated) throw ApiError.notFound('Case not found');

  // --- Audit (FR-LOG-01) ---
  const changed: Record<string, unknown> = {};
  if (input.title !== undefined && input.title !== before.title) changed.title = input.title;
  if (input.taxType !== undefined && input.taxType !== before.taxType) {
    changed.taxType = { from: before.taxType, to: input.taxType };
  }
  if (input.status !== undefined && statusChange) {
    changed.status = statusChange;
  }
  if (input.deadline !== undefined || input.clearDeadline) {
    changed.deadline = input.clearDeadline ? null : input.deadline;
  }

  if (Object.keys(changed).length > 0 || input.assigneeIds !== undefined) {
    await recordAudit({
      tenantId: actor.tenantId,
      userId: actor.id,
      action: statusChange ? 'case.status_changed' : 'case.updated',
      entityType: 'case',
      entityId: caseId,
      ip,
      metadata: { ...changed, assigneeIds: input.assigneeIds },
    });
  }

  const assigneeIds =
    input.assigneeIds !== undefined
      ? await repo.getCaseAssignees(caseId)
      : await repo.getCaseAssignees(caseId);

  return { ...updated, assigneeIds };
}

export async function linkDocuments(
  actor: AuthUser,
  caseId: string,
  documentIds: string[],
  ip: string | null,
) {
  await assertCanEdit(actor, caseId);

  const valid = await repo.filterTenantDocumentIds(actor.tenantId, documentIds);
  if (valid.length !== documentIds.length) {
    throw ApiError.badRequest('One or more documents were not found in your organization.');
  }

  const linked: string[] = [];
  for (const documentId of valid) {
    if (await repo.linkDocument(caseId, documentId, actor.id)) linked.push(documentId);
  }

  if (linked.length > 0) {
    await recordAudit({
      tenantId: actor.tenantId,
      userId: actor.id,
      action: 'case.documents_linked',
      entityType: 'case',
      entityId: caseId,
      ip,
      metadata: { documentIds: linked },
    });
  }

  return { linked, alreadyLinked: valid.length - linked.length };
}

export async function unlinkDocument(
  actor: AuthUser,
  caseId: string,
  documentId: string,
  ip: string | null,
) {
  await assertCanEdit(actor, caseId);
  const removed = await repo.unlinkDocument(caseId, documentId);
  if (!removed) throw ApiError.notFound('That document is not linked to this case.');

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'case.document_unlinked',
    entityType: 'case',
    entityId: caseId,
    ip,
    metadata: { documentId },
  });

  return { unlinked: true };
}
