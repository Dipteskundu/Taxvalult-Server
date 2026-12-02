import { z } from 'zod';

export const auditLogQuerySchema = z.object({
  action: z.string().trim().max(100).optional(),
  userId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type AuditLogQuery = z.output<typeof auditLogQuerySchema>;
