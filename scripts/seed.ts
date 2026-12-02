import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { ensureSchema, getDb } from '../src/db/ensure-schema.js';
import { tenants, users } from '../src/db/schema.js';

/**
 * Seeds a demo workspace so the app is usable immediately after setup.
 * All data is synthetic (SRS 2.5: v1 uses fictional documents only).
 *
 * Usage: npm run db:seed
 */
async function main(): Promise<void> {
  const db = getDb();
  if (!db) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }

  console.log('Ensuring schema exists...');
  await ensureSchema();

  const demoEmail = 'admin@taxvault.test';
  const existing = await db.select().from(users).where(eq(users.email, demoEmail)).limit(1);
  if (existing.length > 0) {
    console.log('Demo data already present - nothing to do.');
    return;
  }

  console.log('Creating demo workspace "Nexus Apparel Ltd"...');
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Nexus Apparel Ltd', fiscalYearStart: 7 })
    .returning();
  if (!tenant) throw new Error('Failed to create demo tenant');

  const passwordHash = await bcrypt.hash('DemoPass123!', 12);

  const demoUsers = [
    {
      tenantId: tenant.id,
      name: 'Ayesha Rahman',
      email: demoEmail,
      passwordHash,
      role: 'org_admin' as const,
      status: 'active' as const,
      emailVerifiedAt: new Date(),
    },
    {
      tenantId: tenant.id,
      name: 'Tanvir Hossain',
      email: 'manager@taxvault.test',
      passwordHash,
      role: 'tax_manager' as const,
      status: 'active' as const,
      emailVerifiedAt: new Date(),
    },
    {
      tenantId: tenant.id,
      name: 'Farah Karim',
      email: 'analyst@taxvault.test',
      passwordHash,
      role: 'tax_analyst' as const,
      status: 'active' as const,
      emailVerifiedAt: new Date(),
    },
  ];

  await db.insert(users).values(demoUsers);

  console.log('\nDemo workspace ready. Sign in with any of these:');
  console.log('  Org Admin   admin@taxvault.test    / DemoPass123!');
  console.log('  Tax Manager manager@taxvault.test  / DemoPass123!');
  console.log('  Analyst     analyst@taxvault.test  / DemoPass123!');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
