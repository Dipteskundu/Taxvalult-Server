import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { createNotification, listNotifications, markRead } from './service.js';
import { createNotificationSchema } from './schema.js';
import { z } from 'zod';

export const notificationRouter = Router();

// GET /api/v1/notifications - list notifications for a user (FR-NOTIF-01)
notificationRouter.get(
  '/',
  requireAuth,
  validateQuery(z.object({
    action: z.string().optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })),
  async (req, res) => {
    const { tenantId } = req.user as { tenantId: string };
    const data = await listNotifications(tenantId);
    res.json(data);
  },
);

// POST /api/v1/notifications - create a notification (admin only, FR-NOTIF-01)
notificationRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  validateBody(createNotificationSchema),
  async (req, res) => {
    const { tenantId } = req.user as { tenantId: string };
    const data = await createNotification({
      tenantId,
      type: req.body.type,
      title: req.body.title,
      message: req.body.message,
      entityType: req.body.entityType,
      entityId: req.body.entityId,
    });
    res.status(201).json(data);
  },
);

// POST /api/v1/notifications/:id/read - mark as read (FR-NOTIF)
notificationRouter.post(
  '/:id/read',
  requireAuth,
  async (req, res) => {
    const { tenantId } = req.user as { tenantId: string };
    const noticeId = req.params.id as string;
    await markRead(noticeId, tenantId);
    res.json({ success: true });
  },
);
