import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';
import { signAccessToken, verifyAccessToken } from '../../src/utils/jwt.js';
import { randomToken, sha256 } from '../../src/utils/tokens.js';
import { ApiError } from '../../src/utils/errors.js';

describe('password hashing (FR-AUTH-02)', () => {
  it('produces a bcrypt hash that verifies', async () => {
    const hash = await hashPassword('DemoPass123!');
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(await verifyPassword('DemoPass123!', hash)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('DemoPass123!');
    expect(await verifyPassword('WrongPass123!', hash)).toBe(false);
  });

  it('never throws on a malformed hash', async () => {
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
  });
});

describe('access tokens (FR-AUTH-03)', () => {
  const payload = { sub: 'user-1', tid: 'tenant-1', role: 'org_admin' as const };

  it('round-trips claims', () => {
    const token = signAccessToken(payload);
    const decoded = verifyAccessToken(token);
    expect(decoded).toEqual(payload);
  });

  it('rejects a token signed with a different secret', () => {
    const token = signAccessToken(payload);
    const tampered = `${token.slice(0, -4)}AAAA`;
    expect(() => verifyAccessToken(tampered)).toThrow();
  });

  it('rejects a garbage token', () => {
    expect(() => verifyAccessToken('not.a.jwt')).toThrow();
  });
});

describe('opaque tokens (SRS 7.2 - stored only as hashes)', () => {
  it('randomToken is url-safe and unique', () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('sha256 is deterministic', () => {
    expect(sha256('abc')).toBe(sha256('abc'));
    expect(sha256('abc')).not.toBe(sha256('abd'));
    expect(sha256('abc')).toHaveLength(64);
  });
});

describe('ApiError mapping', () => {
  it('carries status and code', () => {
    const err = ApiError.conflict('taken');
    expect(err.status).toBe(409);
    expect(err.code).toBe('conflict');
    expect(err.message).toBe('taken');
  });

  it('defaults to safe messages', () => {
    expect(ApiError.unauthorized().message).toBe('Authentication required');
    expect(ApiError.forbidden().status).toBe(403);
  });
});
