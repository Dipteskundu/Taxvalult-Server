import { pgTable, uuid, text, timestamp, index } from 'drizzle-orm/pg-core';
import { users } from '../../db/schema.js';
import { z } from 'zod';

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  type: text('type').notNull(), // 'deadline_14d', 'deadline_7d', 'deadline_1d', 'system'
  title: text('title').notNull(),
  message: text('message').notNull(),
  entityType: text('entity_type'),
  entityId: uuid('entity_id'),
  status: text('status').notNull().default('sent'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('notifications_tenant_idx').on(table.tenantId),
  index('notifications_user_status_idx').on(table.tenantId, table.userId, table.status),
]);

export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;

export const createNotificationSchema = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid().optional(),
  type: z.enum(['deadline_14d', 'deadline_7d', 'deadline_1d', 'system']),
  title: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1),
  entityType: z.string().optional(),
  entityId: z.string().uuid().optional(),
});
