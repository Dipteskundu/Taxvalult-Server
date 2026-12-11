import { getDb } from '../db/client.js';
import { notifications } from '../modules/notification/schema.js';
import { eq, and } from 'drizzle-orm';
import { logger } from '../config/logger.js';
import { emailAdapter } from '../integrations/email/index.js';
import { getJobQueue } from './queue.js';

// Extend the job queue type to support deadline reminder
const queue = getJobQueue();

// Register the new job name - we need to temporarily cast since the interface is rigid
// In production, the queue interface would be extended or use a dynamic map
(queue as any).register('deadline.reminder', async () => {
  const db = getDb();
  if (!db) {
    logger.warn({ name: 'deadline.reminder' }, 'deadline reminder skipped: database not configured');
    return;
  }

  const deadlineTypes = ['deadline_14d', 'deadline_7d', 'deadline_1d'] as const;

  for (const type of deadlineTypes) {
    // Get sent notifications of this type, ordered by oldest first
    const dueNotifs = await db
      .select()
      .from(notifications)
      .where(and(
        eq(notifications.type, type),
        eq(notifications.status, 'sent'),
      ))
      .orderBy(notifications.sentAt);

    for (const notif of dueNotifs) {
      try {
        await emailAdapter.send({
          to: '', // TODO: resolve to user email from userId/tenantId
          subject: notif.title,
          text: notif.message,
        });
        // Mark as read/sent-after-reminder if needed
        await db
          .update(notifications)
          .set({ status: 'read' })
          .where(eq(notifications.id, notif.id));
        logger.info({ notificationId: notif.id, type }, 'deadline reminder email sent');
      } catch (err) {
        logger.error({ err, notificationId: notif.id }, 'deadline reminder email send failed');
        await db
          .update(notifications)
          .set({ status: 'failed' })
          .where(eq(notifications.id, notif.id));
      }
    }
  }
});
