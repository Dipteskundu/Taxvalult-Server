import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

interface SyntheticTenant {
  id: string;
  name: string;
  fiscalYearStart: number;
  settings: Record<string, unknown>;
}

interface SyntheticUser {
  id: string;
  tenantId: string;
  email: string;
  password: string;
  fullName: string;
  role: 'ORG_ADMIN' | 'TAX_MANAGER' | 'TAX_ANALYST' | 'EXTERNAL_AUDITOR';
  isActive: boolean;
}

interface SyntheticCase {
  id: string;
  tenantId: string;
  title: string;
  caseNumber: string;
  taxType: string;
  taxYears: number[];
  authority: string;
  deadline: Date;
  status: 'OPEN' | 'IN_REVIEW' | 'RESPONSE_SUBMITTED' | 'CLOSED' | 'REOPENED';
  assigneeIds: string[];
  createdById: string;
}

interface SyntheticDocument {
  id: string;
  tenantId: string;
  caseId: string;
  title: string;
  docType: 'INVOICE' | 'CONTRACT' | 'RETURN' | 'AGREEMENT' | 'WORKING_PAPER' | 'CORRESPONDENCE' | 'OTHER';
  taxYear: number;
  taxType: string;
  counterparty: string;
  tags: string[];
  confidentiality: 'PUBLIC' | 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';
  size: number;
  mimeType: string;
  sha256: string;
  storageKey: string;
  status: 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';
  uploaderId: string;
  ocrConfidence: number;
}

const SYNTHETIC_TENANT: SyntheticTenant = {
  id: 'synthetic-tenant-id',
  name: 'Acme Corporation',
  fiscalYearStart: 4,
  settings: {
    defaultTaxTypes: ['Corporate Income Tax', 'VAT', 'Withholding Tax', 'Transfer Pricing'],
    defaultDocumentTypes: ['INVOICE', 'CONTRACT', 'RETURN', 'AGREEMENT', 'WORKING_PAPER', 'CORRESPONDENCE', 'OTHER'],
  },
};

const SYNTHETIC_USERS: SyntheticUser[] = [
  {
    id: 'synthetic-admin-id',
    tenantId: SYNTHETIC_TENANT.id,
    email: 'admin@acme.example',
    password: 'SyntheticPass123!',
    fullName: 'Alex Morgan',
    role: 'ORG_ADMIN',
    isActive: true,
  },
  {
    id: 'synthetic-manager-id',
    tenantId: SYNTHETIC_TENANT.id,
    email: 'manager@acme.example',
    password: 'SyntheticPass123!',
    fullName: 'Jordan Lee',
    role: 'TAX_MANAGER',
    isActive: true,
  },
  {
    id: 'synthetic-analyst-id',
    tenantId: SYNTHETIC_TENANT.id,
    email: 'analyst@acme.example',
    password: 'SyntheticPass123!',
    fullName: 'Taylor Kim',
    role: 'TAX_ANALYST',
    isActive: true,
  },
];

const SYNTHETIC_CASES: SyntheticCase[] = [
  {
    id: 'synthetic-case-1',
    tenantId: SYNTHETIC_TENANT.id,
    title: 'FY2024 Corporate Income Tax Audit',
    caseNumber: 'CIT-2024-001',
    taxType: 'Corporate Income Tax',
    taxYears: [2024],
    authority: 'National Board of Revenue (NBR)',
    deadline: new Date('2025-03-31'),
    status: 'IN_REVIEW',
    assigneeIds: ['synthetic-manager-id', 'synthetic-analyst-id'],
    createdById: 'synthetic-admin-id',
  },
  {
    id: 'synthetic-case-2',
    tenantId: SYNTHETIC_TENANT.id,
    title: 'FY2023 Transfer Pricing Review',
    caseNumber: 'TP-2023-002',
    taxType: 'Transfer Pricing',
    taxYears: [2023],
    authority: 'NBR Transfer Pricing Unit',
    deadline: new Date('2024-12-31'),
    status: 'OPEN',
    assigneeIds: ['synthetic-analyst-id'],
    createdById: 'synthetic-admin-id',
  },
  {
    id: 'synthetic-case-3',
    tenantId: SYNTHETIC_TENANT.id,
    title: 'FY2022 VAT Compliance Check',
    caseNumber: 'VAT-2022-003',
    taxType: 'VAT',
    taxYears: [2022],
    authority: 'NBR VAT Division',
    deadline: new Date('2024-06-30'),
    status: 'CLOSED',
    assigneeIds: ['synthetic-manager-id'],
    createdById: 'synthetic-admin-id',
  },
];

const DOCUMENT_TYPES = [
  'INVOICE',
  'CONTRACT',
  'RETURN',
  'AGREEMENT',
  'WORKING_PAPER',
  'CORRESPONDENCE',
  'OTHER',
] as const;

const TAX_TYPES = [
  'Corporate Income Tax',
  'VAT',
  'Withholding Tax',
  'Transfer Pricing',
];

const SYNTHETIC_DOCUMENTS: Omit<SyntheticDocument, 'id'>[] = [
  {
    tenantId: SYNTHETIC_TENANT.id,
    caseId: 'synthetic-case-1',
    title: 'Transfer Pricing Study - US Entity FY2024',
    docType: 'WORKING_PAPER',
    taxYear: 2024,
    taxType: 'Transfer Pricing',
    counterparty: 'Acme US Inc.',
    tags: ['transfer-pricing', 'benchmarking', 'fy2024'],
    confidentiality: 'CONFIDENTIAL',
    size: 2_457_600,
    mimeType: 'application/pdf',
    sha256: 'a1b2c3d4e5f6789012345678901234567890abcdef1234567890abcdef123456',
    storageKey: `${SYNTHETIC_TENANT.id}/synthetic-case-1/synthetic-doc-1.pdf`,
    status: 'READY',
    uploaderId: 'synthetic-analyst-id',
    ocrConfidence: 0.98,
  },
  {
    tenantId: SYNTHETIC_TENANT.id,
    caseId: 'synthetic-case-1',
    title: 'Intercompany Services Agreement - Global FY2024',
    docType: 'CONTRACT',
    taxYear: 2024,
    taxType: 'Transfer Pricing',
    counterparty: 'Acme Global Services Ltd.',
    tags: ['intercompany', 'services', 'fy2024'],
    confidentiality: 'CONFIDENTIAL',
    size: 1_048_576,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    sha256: 'b2c3d4e5f6789012345678901234567890abcdef1234567890abcdef1234567a',
    storageKey: `${SYNTHETIC_TENANT.id}/synthetic-case-1/synthetic-doc-2.docx`,
    status: 'READY',
    uploaderId: 'synthetic-analyst-id',
    ocrConfidence: 0.95,
  },
  {
    tenantId: SYNTHETIC_TENANT.id,
    caseId: 'synthetic-case-2',
    title: 'Audit Response Draft - UK Entity FY2023',
    docType: 'CORRESPONDENCE',
    taxYear: 2023,
    taxType: 'Transfer Pricing',
    counterparty: 'NBR Transfer Pricing Unit',
    tags: ['audit-response', 'fy2023', 'uk-entity'],
    confidentiality: 'RESTRICTED',
    size: 524_288,
    mimeType: 'application/pdf',
    sha256: 'c3d4e5f6789012345678901234567890abcdef1234567890abcdef1234567890ab',
    storageKey: `${SYNTHETIC_TENANT.id}/synthetic-case-2/synthetic-doc-3.pdf`,
    status: 'READY',
    uploaderId: 'synthetic-manager-id',
    ocrConfidence: 0.92,
  },
  {
    tenantId: SYNTHETIC_TENANT.id,
    caseId: 'synthetic-case-3',
    title: 'VAT Return Filing - FY2022',
    docType: 'RETURN',
    taxYear: 2022,
    taxType: 'VAT',
    counterparty: 'NBR VAT Division',
    tags: ['vat-return', 'fy2022', 'filing'],
    confidentiality: 'INTERNAL',
    size: 3_145_728,
    mimeType: 'application/pdf',
    sha256: 'd4e5f6789012345678901234567890abcdef1234567890abcdef1234567890abc',
    storageKey: `${SYNTHETIC_TENANT.id}/synthetic-case-3/synthetic-doc-4.pdf`,
    status: 'READY',
    uploaderId: 'synthetic-analyst-id',
    ocrConfidence: 0.99,
  },
  {
    tenantId: SYNTHETIC_TENANT.id,
    caseId: 'synthetic-case-3',
    title: 'Invoice - Office Supplies Q4 FY2022',
    docType: 'INVOICE',
    taxYear: 2022,
    taxType: 'VAT',
    counterparty: 'OfficeMax Bangladesh',
    tags: ['invoice', 'office-supplies', 'q4-fy2022'],
    confidentiality: 'INTERNAL',
    size: 204_800,
    mimeType: 'application/pdf',
    sha256: 'e5f6789012345678901234567890abcdef1234567890abcdef1234567890abcd',
    storageKey: `${SYNTHETIC_TENANT.id}/synthetic-case-3/synthetic-doc-5.pdf`,
    status: 'READY',
    uploaderId: 'synthetic-analyst-id',
    ocrConfidence: 0.97,
  },
];

async function seedSyntheticData() {
  console.log('🌱 Starting synthetic data seed...');

  const passwordHash = await bcrypt.hash('SyntheticPass123!', 12);

  const tenant = await prisma.tenant.upsert({
    where: { id: SYNTHETIC_TENANT.id },
    update: {},
    create: SYNTHETIC_TENANT,
  });
  console.log(`✅ Tenant: ${tenant.name} (${tenant.id})`);

  for (const user of SYNTHETIC_USERS) {
    await prisma.user.upsert({
      where: { id: user.id },
      update: {},
      create: { ...user, passwordHash },
    });
  }
  console.log(`✅ ${SYNTHETIC_USERS.length} users created`);

  for (const c of SYNTHETIC_CASES) {
    await prisma.case.upsert({
      where: { id: c.id },
      update: {},
      create: c,
    });
  }
  console.log(`✅ ${SYNTHETIC_CASES.length} cases created`);

  const createdDocs: SyntheticDocument[] = [];
  for (let i = 0; i < SYNTHETIC_DOCUMENTS.length; i++) {
    const doc = SYNTHETIC_DOCUMENTS[i];
    const docId = `synthetic-doc-${i + 1}`;
    const created = await prisma.document.upsert({
      where: { id: docId },
      update: {},
      create: { ...doc, id: docId },
    });
    createdDocs.push({ ...doc, id: docId });
  }
  console.log(`✅ ${createdDocs.length} documents created`);

  for (let i = 0; i < createdDocs.length; i++) {
    const doc = createdDocs[i];
    await prisma.caseDocument.upsert({
      where: { id: `synthetic-case-doc-${i + 1}` },
      update: {},
      create: {
        id: `synthetic-case-doc-${i + 1}`,
        caseId: doc.caseId,
        documentId: doc.id,
      },
    });
  }
  console.log('✅ Case-document links created');

  const auditLogs = [
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'TENANT_CREATED', entityType: 'Tenant', entityId: tenant.id, metadata: { name: tenant.name } },
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'USER_CREATED', entityType: 'User', entityId: 'synthetic-admin-id', metadata: { email: 'admin@acme.example', role: 'ORG_ADMIN' } },
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'USER_CREATED', entityType: 'User', entityId: 'synthetic-manager-id', metadata: { email: 'manager@acme.example', role: 'TAX_MANAGER' } },
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'USER_CREATED', entityType: 'User', entityId: 'synthetic-analyst-id', metadata: { email: 'analyst@acme.example', role: 'TAX_ANALYST' } },
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'CASE_CREATED', entityType: 'Case', entityId: 'synthetic-case-1', metadata: { caseNumber: 'CIT-2024-001' } },
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'CASE_CREATED', entityType: 'Case', entityId: 'synthetic-case-2', metadata: { caseNumber: 'TP-2023-002' } },
    { tenantId: tenant.id, userId: 'synthetic-admin-id', action: 'CASE_CREATED', entityType: 'Case', entityId: 'synthetic-case-3', metadata: { caseNumber: 'VAT-2022-003' } },
    ...createdDocs.map((doc, idx) => ({
      tenantId: tenant.id,
      userId: doc.uploaderId,
      action: 'DOCUMENT_UPLOADED',
      entityType: 'Document',
      entityId: doc.id,
      metadata: { title: doc.title },
    })),
  ];

  await prisma.auditLog.createMany({ data: auditLogs, skipDuplicates: true });
  console.log(`✅ ${auditLogs.length} audit logs created`);

  console.log('🎉 Synthetic seed completed successfully!');
}

async function cleanupSyntheticData() {
  console.log('🧹 Cleaning up synthetic data...');

  const tables = [
    'audit_logs',
    'document_chunks',
    'case_documents',
    'documents',
    'cases',
    'users',
    'tenants',
  ];

  for (const table of tables) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "tenantId" = ${SYNTHETIC_TENANT.id} OR "id" = ${SYNTHETIC_TENANT.id}`);
  }

  console.log('✅ Synthetic data cleaned up');
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  try {
    if (command === 'cleanup') {
      await cleanupSyntheticData();
    } else {
      await seedSyntheticData();
    }
  } catch (e) {
    console.error('❌ Operation failed:', e);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();