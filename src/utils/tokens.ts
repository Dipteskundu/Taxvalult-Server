import { createHash, randomBytes } from 'node:crypto';

/** URL-safe opaque token for refresh cookies, invites, password resets, e-mail verification. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 hex digest; only hashes of tokens are ever stored (SRS section 7.2). */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
