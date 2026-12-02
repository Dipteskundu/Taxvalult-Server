import { describe, expect, it } from 'vitest';
import {
  acceptInviteSchema,
  loginSchema,
  registerSchema,
} from '../../src/modules/auth/schema.js';
import { contactSchema as contact } from '../../src/modules/contact/schema.js';

describe('register schema (FR-WEB-10)', () => {
  const valid = {
    name: 'Ayesha Rahman',
    email: 'Ayesha@Example.com ',
    organizationName: 'Nexus Apparel Ltd',
    password: 'DemoPass123!',
  };

  it('accepts a valid registration and normalises email', () => {
    const result = registerSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe('ayesha@example.com');
    }
  });

  it('rejects short passwords', () => {
    const result = registerSchema.safeParse({ ...valid, password: 'short1' });
    expect(result.success).toBe(false);
  });

  it('rejects passwords without a number', () => {
    const result = registerSchema.safeParse({ ...valid, password: 'OnlyLettersHere' });
    expect(result.success).toBe(false);
  });

  it('rejects an invalid email', () => {
    const result = registerSchema.safeParse({ ...valid, email: 'not-an-email' });
    expect(result.success).toBe(false);
  });

  it('rejects a missing organization name', () => {
    const result = registerSchema.safeParse({ ...valid, organizationName: '' });
    expect(result.success).toBe(false);
  });

  it('strips unknown fields', () => {
    const result = registerSchema.safeParse({ ...valid, isAdmin: true });
    expect(result.success).toBe(true);
    if (result.success) {
      expect('isAdmin' in result.data).toBe(false);
    }
  });
});

describe('login schema (FR-WEB-09)', () => {
  it('requires email and password', () => {
    expect(loginSchema.safeParse({}).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.co' }).success).toBe(false);
  });

  it('defaults rememberMe to false', () => {
    const result = loginSchema.safeParse({ email: 'a@b.co', password: 'x' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rememberMe).toBe(false);
  });
});

describe('invite acceptance (FR-WEB-11)', () => {
  it('requires token, name and password', () => {
    const result = acceptInviteSchema.safeParse({ token: 'abc', name: 'New User' });
    expect(result.success).toBe(false);
  });

  it('accepts a complete payload', () => {
    const result = acceptInviteSchema.safeParse({
      token: 'a-valid-token-value',
      name: 'New User',
      password: 'InvitePass123',
    });
    expect(result.success).toBe(true);
  });
});

describe('contact form (FR-WEB-08)', () => {
  const valid = {
    name: 'John Doe',
    email: 'john@company.com',
    subject: 'Question about pricing',
    message: 'Hello, we would like to know more about your enterprise plan.',
  };

  it('accepts a valid message', () => {
    expect(contact.safeParse(valid).success).toBe(true);
  });

  it('rejects messages under 10 characters', () => {
    expect(contact.safeParse({ ...valid, message: 'hi' }).success).toBe(false);
  });

  it('rejects when the honeypot field is filled', () => {
    const result = contact.safeParse({ ...valid, website: 'http://spam.example' });
    expect(result.success).toBe(false);
  });

  it('accepts an empty honeypot', () => {
    expect(contact.safeParse({ ...valid, website: '' }).success).toBe(true);
  });

  it('normalises an empty company to null', () => {
    const result = contact.safeParse({ ...valid, company: '   ' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.company).toBeNull();
  });
});

// The contact schema lives in its own module (imported above as `contact`)
