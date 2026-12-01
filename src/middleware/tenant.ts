import type { Request, Response, NextFunction } from 'express';
import { setTenantContext, clearTenantContext } from '../db/client.js';

export function tenantContextMiddleware(req: Request, res: Response, next: NextFunction) {
  const tenantId = (req as any).user?.tenantId;

  if (tenantId) {
    setTenantContext(tenantId).catch((err) => {
      req.log?.error('Failed to set tenant context', { err });
    });
  }

  res.on('finish', () => {
    clearTenantContext().catch((err) => {
      req.log?.error('Failed to clear tenant context', { err });
    });
  });

  next();
}