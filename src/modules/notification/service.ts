import { eq, and, desc } from 'drizzle-orm';
import { requireDb } from './../../db/client.js';
import { notifications } from './schema.js';
import { emailAdapter } from './../../integrations/email/index.js';
import { logger } from './../../config/logger.js';

export interface CreateNotificationInput {
  tenantId: string;
  userId?: string;
  type: 'deadline_14d' | 'deadline_7d' | 'deadline_1d' | 'system';
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
}

export async function createNotification(input: CreateNotificationInput) {
  const db = requireDb();
  const [row] = await db
    .insert(notifications)
    .values({
      tenantId: input.tenantId,
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId,
      status: 'sent',
      sentAt: new Date(),
    })
    .returning();

  // Attempt to send via email adapter
  try {
    await emailAdapter.send({
      to: '',
      subject: input.title,
      text: input.message,
    });
  } catch (err) {
    logger.error({ err }, 'email send failed; marking notification as failed');
    await db
      .update(notifications)
      .set({ status: 'failed', readAt: new Date() })
      .where(eq(notifications.id, row.id));
  }

  return row;
}

export async function listNotifications(tenantId: string, userId?: string) {
  const db = requireDb();
  const conditions = [eq(notifications.tenantId, tenantId)];
  if (userId) conditions.push(eq(notifications.userId, userId));

  return db.select().from(notifications).where(and(...conditions)).orderBy(desc(notifications.createdAt));
}

export async function markRead(noticeId: string, tenantId: string) {
  const db = requireDb();
  await db
    .update(notifications)
    .set({ status: 'read', readAt: new Date() })
    .where(and(eq(notifications.id, noticeId), eq(notifications.tenantId, tenantId)));
}
