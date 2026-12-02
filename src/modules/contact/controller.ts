import type { Request, Response } from 'express';
import { requireDb } from '../../db/client.js';
import { contactMessages } from '../../db/schema.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { recordAudit } from '../../utils/audit.js';
import type { ContactInput } from './schema.js';

/**
 * POST /api/v1/contact (FR-WEB-08).
 * Saves the message and "emails" the admin via the console adapter in dev.
 * The honeypot field is validated by the schema (must be empty) and the
 * route is rate limited separately.
 */
export async function submitContact(req: Request, res: Response): Promise<void> {
  const input = req.body as ContactInput;

  const db = requireDb();
  const [row] = await db
    .insert(contactMessages)
    .values({
      name: input.name,
      email: input.email,
      company: input.company ?? null,
      subject: input.subject,
      message: input.message,
      ip: req.ip ?? null,
    })
    .returning({ id: contactMessages.id });

  await recordAudit({
    action: 'contact.message_received',
    entityType: 'contact_message',
    entityId: row?.id,
    ip: req.ip ?? null,
    metadata: { subject: input.subject },
  });

  // Notify the inbox owner (console adapter in development).
  logger.info(
    { to: env.CONTACT_INBOX_EMAIL, from: input.email },
    `contact message: ${input.subject}`,
  );

  res.status(201).json({
    message: 'Thanks for reaching out. We will get back to you within two business days.',
  });
}
