import { PrismaClient } from '@prisma/client';

const prismaClientSingleton = () => {
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });
};

const globalForPrisma = globalThis as unknown as {
  prismaGlobal: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prismaGlobal ?? prismaClientSingleton();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prismaGlobal = prisma;

export async function setTenantContext(tenantId: string): Promise<void> {
  await prisma.$executeRaw`SELECT set_tenant_context(${tenantId}::uuid)`;
}

export async function clearTenantContext(): Promise<void> {
  await prisma.$executeRaw`SELECT clear_tenant_context()`;
}

export { PrismaClient } from '@prisma/client';