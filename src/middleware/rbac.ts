import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors.js';
import { ADMIN_ROLES, type UserRole } from '../types/roles.js';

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
