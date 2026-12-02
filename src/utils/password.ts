import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

/** Hash a plaintext password with bcrypt using the configured cost factor. */
export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, env.BCRYPT_ROUNDS);
}

/** Constant-time password comparison; never throws on malformed hashes. */
export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plaintext, hash);
  } catch {
    return false;
  }
}
