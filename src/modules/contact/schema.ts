import { z } from 'zod';

export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  company: z
    .string()
    .trim()
    .max(160)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  subject: z.string().trim().min(2, 'Subject is required').max(200),
  message: z
    .string()
    .trim()
    .min(10, 'Message must be at least 10 characters')
    .max(5000, 'Message must be at most 5000 characters'),
  // Honeypot (FR-WEB-08): must be empty when a real human submits.
  website: z.string().max(0).optional().or(z.literal('')),
});

export type ContactInput = z.output<typeof contactSchema>;
