import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { listUsers, updateUser } from './controller.js';
import { listUsersQuerySchema, updateUserSchema } from './schema.js';

export const usersRouter = Router();
usersRouter.get('/', requireAuth, requireAdmin, validateQuery(listUsersQuerySchema), listUsers);
usersRouter.patch('/:id', requireAuth, requireAdmin, validateBody(updateUserSchema), updateUser);
