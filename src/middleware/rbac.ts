import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors.js';
import {
  ADMIN_ROLES,
  CASE_LEAD_ROLES,
  UPLOADER_ROLES,
  type UserRole,
} from '../types/roles.js';

/**
 * Role gate (FR-AUTH-04). Must run after requireAuth.
 * `system_admin` bypasses every org-level role check by convention.
 */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      next(ApiError.unauthorized());
      return;
    }
    if (user.role === 'system_admin' || roles.includes(user.role)) {
      next();
      return;
    }
    next(ApiError.forbidden());
  };
}

/** Convenience gate for user management and audit-log access (FR-ORG-02, FR-LOG-03). */
export const requireAdmin = requireRole(...ADMIN_ROLES);

// ---------------------------------------------------------------------------
// Domain permission helpers (SRS 2.3). `system_admin` bypasses by convention.
// Exported for unit tests and reused by the case/document services.
// ---------------------------------------------------------------------------

/** Roles that lead cases: create, edit, close, reopen (FR-CASE-01/02/06). */
export function canManageCases(role: UserRole): boolean {
  return role === 'system_admin' || CASE_LEAD_ROLES.includes(role);
}

/** Roles that may upload, tag and edit document metadata (FR-DOC-01/05). */
export function canUpload(role: UserRole): boolean {
  return role === 'system_admin' || UPLOADER_ROLES.includes(role);
}

/** Roles that may permanently purge documents (FR-DOC-10). */
export function canPurgeDocuments(role: UserRole): boolean {
  return role === 'system_admin' || role === 'org_admin';
}

/**
 * Whether the actor may edit a specific case (FR-CASE-01, FR-ORG-03).
 * Case leads may edit any case in their tenant; tax analysts may edit a
 * case they are assigned to. External auditors are always read-only.
 */
export function canEditCase(
  role: UserRole,
  assigneeIds: readonly string[],
  actorId: string,
): boolean {
  if (role === 'external_auditor') return false;
  if (canManageCases(role)) return true;
  return role === 'tax_analyst' && assigneeIds.includes(actorId);
}

/** Read-only role: no uploads, no edits, no exports (SRS 2.3). */
export function isReadOnly(role: UserRole): boolean {
  return role === 'external_auditor';
}
