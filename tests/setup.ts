import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

beforeAll(async () => {
  await prisma.$connect();
});

afterAll(async () => {
  await prisma.$disconnect();
});

afterEach(async () => {
  const tables = [
    'password_reset_tokens',
    'refresh_tokens',
    'contact_messages',
    'invitations',
    'audit_logs',
    'document_chunks',
    'case_documents',
    'documents',
    'cases',
    'users',
    'tenants',
  ];

  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" RESTART IDENTITY CASCADE`);
  }
});