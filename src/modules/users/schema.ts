import { z } from 'zod';
import { USER_ROLES, USER_STATUSES } from '../../types/roles.js';

export const listUsersQuerySchema = z.object({
  status: z.enum(USER_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const updateUserSchema = z
  .object({
    role: z
      .enum(USER_ROLES)
      .refine((r) => r !== 'system_admin', {
        message: 'system_admin cannot be granted by an organization',
      })
      .optional(),
    status: z.enum(USER_STATUSES).optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, {
    message: 'Provide at least one of role or status',
  });

export type ListUsersQuery = z.output<typeof listUsersQuerySchema>;
export type UpdateUserInput = z.output<typeof updateUserSchema>;
