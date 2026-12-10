import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived signed URLs for file preview and download (NFR-S-04).
 *
 * The browser cannot attach an `Authorization: Bearer` header to `<img>` or
 * `<iframe>` requests, so file reads use an HMAC token instead:
 *
 *   GET /api/v1/documents/:id/file?exp=<unix-seconds>&sig=<hex>
 *
 * The signature covers the document id, its **tenant id**, the expiry and a
 * purpose tag, so a token minted for one tenant's document can never be
 * replayed against another tenant's document (NFR-S-02) or after expiry.
 * Default lifetime is 5 minutes (SRS 3.4.2).
 */

const DEFAULT_TTL_SECONDS = 5 * 60;
const PURPOSE = 'doc-file';
const SIG_HEX_LENGTH = 64; // sha256 -> 32 bytes

function secret(): string {
  // Reuse the JWT refresh secret: already 32+ chars, already in the
  // environment, already treated as sensitive.
  return (
    process.env.JWT_REFRESH_SECRET ?? 'development-only-refresh-secret-0123456789abcdef'
  );
}

export interface SignedFileUrl {
  /** Path relative to the API root, ready for the client to call. */
  path: string;
  expiresAt: string;
  maxAgeSeconds: number;
}

export function signDocumentFile(
  documentId: string,
  tenantId: string,
  ttlSeconds: number = DEFAULT_TTL_SECONDS,
): SignedFileUrl {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = hmac(`${documentId}:${tenantId}:${exp}:${PURPOSE}`);
  return {
    path: `/documents/${documentId}/file?exp=${exp}&sig=${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    maxAgeSeconds: ttlSeconds,
  };
}

export function verifyDocumentFile(
  documentId: string,
  tenantId: string,
  exp: number,
  sig: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!Number.isFinite(exp) || exp < nowSeconds) return false;
  if (typeof sig !== 'string' || sig.length !== SIG_HEX_LENGTH) return false;
  if (!/^[0-9a-f]+$/i.test(sig)) return false;

  const expected = hmac(`${documentId}:${tenantId}:${exp}:${PURPOSE}`);
  try {
    return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

function hmac(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('hex');
}
