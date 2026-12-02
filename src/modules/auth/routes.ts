import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { authLimiter, registerLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import * as controller from './controller.js';
import {
  acceptInviteSchema,
  createInviteSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from './schema.js';

export const authRouter = Router();

// Public
authRouter.post('/register', registerLimiter, validateBody(registerSchema), controller.register);
authRouter.post('/login', authLimiter, validateBody(loginSchema), controller.login);
authRouter.post('/refresh', controller.refresh);
authRouter.post('/logout', controller.logout);
authRouter.post(
  '/forgot-password',
  authLimiter,
  validateBody(forgotPasswordSchema),
  controller.forgotPassword,
);
authRouter.post(
  '/reset-password',
  authLimiter,
  validateBody(resetPasswordSchema),
  controller.resetPassword,
);
authRouter.post('/verify-email', validateBody(verifyEmailSchema), controller.verifyEmail);
authRouter.post(
  '/accept-invite',
  registerLimiter,
  validateBody(acceptInviteSchema),
  controller.acceptInvite,
);

// Signed in
authRouter.get('/me', requireAuth, controller.me);
authRouter.post('/resend-verification', requireAuth, controller.resendVerification);

// Org admins (FR-ORG-02, FR-WEB-11)
authRouter.post('/invites', requireAuth, requireAdmin, validateBody(createInviteSchema), controller.createInvite);
