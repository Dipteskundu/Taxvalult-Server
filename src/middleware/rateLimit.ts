import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const message = {
  error: {
    code: 'rate_limited',
    message: 'Too many requests, please try again later.',
  },
};

/** General API ceiling. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message,
});

/**
 * Stricter limiter for sign-in and password recovery (NFR-S-06, FR-AUTH-07):
 * 10 attempts per 15 minutes per IP+email key.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : 'anonymous';
    return `${ipKeyGenerator(req.ip ?? 'unknown')}:${email}`;
  },
  message,
});

/** Contact form limiter (FR-WEB-08): 5 messages per hour per IP. */
export const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message,
});

/** Registration limiter: 3 per hour per IP. */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message,
});

/** Upload limiter (NFR-S-06): 60 files per hour per IP. */
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? 'unknown'),
  message,
});
