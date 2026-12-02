import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/errors.js';
import { REFRESH_COOKIE, type SessionResult } from './service.js';
import * as service from './service.js';
import type {
  AcceptInviteInput,
  CreateInviteInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from './schema.js';

/** Set the httpOnly refresh cookie on the response (DEP-05). */
function setRefreshCookie(res: Response, session: SessionResult): void {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.REFRESH_COOKIE_SAMESITE,
    path: '/api/v1/auth',
    maxAge: session.refreshMaxAgeMs,
  });
}

function sendSession(res: Response, status: number, session: SessionResult): void {
  setRefreshCookie(res, session);
  res.status(status).json({
    accessToken: session.accessToken,
    user: session.user,
  });
}

export async function register(req: Request, res: Response): Promise<void> {
  const input = req.body as RegisterInput;
  const session = await service.register(input);
  sendSession(res, 201, session);
}

export async function login(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginInput;
  const session = await service.login(input, req.ip ?? 'unknown');
  sendSession(res, 200, session);
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  const session = await service.refresh(raw ?? '');
  // Rotated token -> overwrite the cookie
  sendSession(res, 200, session);
}

export async function logout(req: Request, res: Response): Promise<void> {
  const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  await service.logout(raw, req.user?.id);
  res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  res.status(204).send();
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const { email } = req.body as ForgotPasswordInput;
  await service.forgotPassword(email);
  // Always the same response, whether or not the account exists (FR-WEB-09).
  res.status(202).json({
    message: 'If an account exists for that email, a reset link has been sent.',
  });
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const { token, password } = req.body as ResetPasswordInput;
  await service.resetPassword(token, password);
  res.status(200).json({ message: 'Password updated. You can sign in now.' });
}

export async function verifyEmail(req: Request, res: Response): Promise<void> {
  const { token } = req.body as VerifyEmailInput;
  await service.verifyEmail(token);
  res.status(200).json({ message: 'Email verified.' });
}

export async function resendVerification(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const me = await service.getMe(user.id);
  if (me.emailVerified) {
    res.status(200).json({ message: 'Email already verified.' });
    return;
  }
  // Re-load the full user row for the service
  const { findUserById } = await import('./repository.js');
  const fullUser = await findUserById(user.id);
  if (!fullUser) throw ApiError.unauthorized('Account no longer exists');
  await service.resendVerification(fullUser);
  res.status(202).json({ message: 'Verification email sent.' });
}

export async function createInvite(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateInviteInput;
  const inviter = req.user;
  if (!inviter) throw ApiError.unauthorized();
  const token = await service.createInvite(input, inviter.id);
  const origin = env.FRONTEND_ORIGIN;
  res.status(201).json({
    message: 'Invitation created.',
    inviteUrl: `${origin}/accept-invite?token=${token}`,
    expiresInSeconds: 7 * 24 * 60 * 60,
  });
}

export async function acceptInvite(req: Request, res: Response): Promise<void> {
  const input = req.body as AcceptInviteInput;
  const session = await service.acceptInvite(input.token, input.name, input.password);
  sendSession(res, 201, session);
}

export async function me(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const profile = await service.getMe(user.id);
  res.json({ user: profile });
}
