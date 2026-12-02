import { Router } from 'express';
import { contactLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import { submitContact } from './controller.js';
import { contactSchema } from './schema.js';

export const contactRouter = Router();
contactRouter.post('/', contactLimiter, validateBody(contactSchema), submitContact);
