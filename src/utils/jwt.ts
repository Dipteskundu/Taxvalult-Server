import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { UserRole } from '../types/roles.js';

/** Claims carried by the short-lived access token (held in memory on the client). */
export interface AccessPayload {
  sub: string; // user id
  tid: string; // tenant id
  role: UserRole;
}

export function signAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Verify an access token signature and expiry.
 * Throws jsonwebtoken errors on invalid/expired tokens.
 */
export function verifyAccessToken(token: string): AccessPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (typeof decoded === 'string' || !decoded.sub || !decoded.tid || !decoded.role) {
    throw new Error('Malformed access token');
  }
  return {
    sub: decoded.sub,
    tid: decoded.tid,
    role: decoded.role as UserRole,
  };
}
