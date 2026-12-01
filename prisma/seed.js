"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma = new client_1.PrismaClient();
async function main() {
    console.log('🌱 Starting database seed...');
    const passwordHash = await bcryptjs_1.default.hash('SyntheticPass123!', 12);
    const tenant = await prisma.tenant.upsert({
        where: { id: 'synthetic-tenant-id' },
        update: {},
        create: {
            id: 'synthetic-tenant-id',
            name: 'Acme Corporation',
            fiscalYearStart: 4,
            settings: {
                defaultTaxTypes: ['Corporate Income Tax', 'VAT', 'Withholding Tax', 'Transfer Pricing'],
                defaultDocumentTypes: ['INVOICE', 'CONTRACT', 'RETURN', 'AGREEMENT', 'WORKING_PAPER', 'CORRESPONDENCE'],
            },
        },
    });
    console.log(`✅ Tenant created: ${tenant.name} (${tenant.id})`);
    const admin = await prisma.user.upsert({
        where: { id: 'synthetic-admin-id' },
        update: {},
        create: {
            id: 'synthetic-admin-id',
            tenantId: tenant.id,
            email: 'admin@acme.example',
            passwordHash,
            fullName: 'Alex Morgan',
            role: 'ORG_ADMIN',
            isActive: true,
        },
    });
    console.log(`✅ Admin user created: ${admin.email} (${admin.id})`);
    const manager = await prisma.user.upsert({
        where: { id: 'synthetic-manager-id' },
        update: {},
        create: {
            id: 'synthetic-manager-id',
            tenantId: tenant.id,
            email: 'manager@acme.example',
            passwordHash,
            fullName: 'Jordan Lee',
            role: 'TAX_MANAGER',
            isActive: true,
        },
    });
    const analyst = await prisma.user.upsert({
        where: { id: 'synthetic-analyst-id' },
        update: {},
        create: {
            id: 'synthetic-analyst-id',
            tenantId: tenant.id,
            email: 'analyst@acme.example',
            passwordHash,
            fullName: 'Taylor Kim',
            role: 'TAX_ANALYST',
            isActive: true,
        },
    });
    console.log(`✅ Additional users created: ${manager.email}, ${analyst.email}`);
    const cases = await Promise.all([
        prisma.case.upsert({
            where: { id: 'synthetic-case-1' },
            update: {},
            create: {
                id: 'synthetic-case-1',
                tenantId: tenant.id,
                title: 'FY2024 Corporate Income Tax Audit',
                caseNumber: 'CIT-2024-001',
                taxType: 'Corporate Income Tax',
                taxYears: [2024],
                authority: 'National Board of Revenue (NBR)',
                deadline: new Date('2025-03-31'),
                status: 'IN_REVIEW',
                assigneeIds: [manager.id, analyst.id],
                createdById: admin.id,
            },
        }),
        prisma.case.upsert({
            where: { id: 'synthetic-case-2' },
            update: {},
            create: {
                id: 'synthetic-case-2',
                tenantId: tenant.id,
                title: 'FY2023 Transfer Pricing Review',
                caseNumber: 'TP-2023-002',
                taxType: 'Transfer Pricing',
                taxYears: [2023],
                authority: 'NBR Transfer Pricing Unit',
                deadline: new Date('2024-12-31'),
                status: 'OPEN',
                assigneeIds: [analyst.id],
                createdById: admin.id,
            },
        }),
        prisma.case.upsert({
            where: { id: 'synthetic-case-3' },
            update: {},
            create: {
                id: 'synthetic-case-3',
                tenantId: tenant.id,
                title: 'FY2022 VAT Compliance Check',
                caseNumber: 'VAT-2022-003',
                taxType: 'VAT',
                taxYears: [2022],
                authority: 'NBR VAT Division',
                deadline: new Date('2024-06-30'),
                status: 'CLOSED',
                assigneeIds: [manager.id],
                createdById: admin.id,
            },
        }),
    ]);
    console.log(`✅ ${cases.length} cases created`);
    const documents = await Promise.all([
        prisma.document.upsert({
            where: { id: 'synthetic-doc-1' },
            update: {},
            create: {
                id: 'synthetic-doc-1',
                tenantId: tenant.id,
                caseId: cases[0].id,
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
                storageKey: `${tenant.id}/${cases[0].id}/synthetic-doc-1.pdf`,
                status: 'READY',
                uploaderId: analyst.id,
                ocrConfidence: 0.98,
            },
        }),
        prisma.document.upsert({
            where: { id: 'synthetic-doc-2' },
            update: {},
            create: {
                id: 'synthetic-doc-2',
                tenantId: tenant.id,
                caseId: cases[0].id,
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
                storageKey: `${tenant.id}/${cases[0].id}/synthetic-doc-2.docx`,
                status: 'READY',
                uploaderId: analyst.id,
                ocrConfidence: 0.95,
            },
        }),
        prisma.document.upsert({
            where: { id: 'synthetic-doc-3' },
            update: {},
            create: {
                id: 'synthetic-doc-3',
                tenantId: tenant.id,
                caseId: cases[1].id,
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
                storageKey: `${tenant.id}/${cases[1].id}/synthetic-doc-3.pdf`,
                status: 'READY',
                uploaderId: manager.id,
                ocrConfidence: 0.92,
            },
        }),
        prisma.document.upsert({
            where: { id: 'synthetic-doc-4' },
            update: {},
            create: {
                id: 'synthetic-doc-4',
                tenantId: tenant.id,
                caseId: cases[2].id,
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
                storageKey: `${tenant.id}/${cases[2].id}/synthetic-doc-4.pdf`,
                status: 'READY',
                uploaderId: analyst.id,
                ocrConfidence: 0.99,
            },
        }),
        prisma.document.upsert({
            where: { id: 'synthetic-doc-5' },
            update: {},
            create: {
                id: 'synthetic-doc-5',
                tenantId: tenant.id,
                caseId: cases[2].id,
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
                storageKey: `${tenant.id}/${cases[2].id}/synthetic-doc-5.pdf`,
                status: 'READY',
                uploaderId: analyst.id,
                ocrConfidence: 0.97,
            },
        }),
    ]);
    console.log(`✅ ${documents.length} documents created`);
    await Promise.all(documents.map((doc, idx) => prisma.caseDocument.upsert({
        where: { id: `synthetic-case-doc-${idx + 1}` },
        update: {},
        create: {
            id: `synthetic-case-doc-${idx + 1}`,
            caseId: doc.caseId,
            documentId: doc.id,
        },
    })));
    console.log('✅ Case-document links created');
    await prisma.auditLog.createMany({
        data: [
            { tenantId: tenant.id, userId: admin.id, action: 'TENANT_CREATED', entityType: 'Tenant', entityId: tenant.id, metadata: { name: tenant.name } },
            { tenantId: tenant.id, userId: admin.id, action: 'USER_CREATED', entityType: 'User', entityId: admin.id, metadata: { email: admin.email, role: admin.role } },
            { tenantId: tenant.id, userId: admin.id, action: 'USER_CREATED', entityType: 'User', entityId: manager.id, metadata: { email: manager.email, role: manager.role } },
            { tenantId: tenant.id, userId: admin.id, action: 'USER_CREATED', entityType: 'User', entityId: analyst.id, metadata: { email: analyst.email, role: analyst.role } },
            { tenantId: tenant.id, userId: admin.id, action: 'CASE_CREATED', entityType: 'Case', entityId: cases[0].id, metadata: { caseNumber: cases[0].caseNumber } },
            { tenantId: tenant.id, userId: admin.id, action: 'CASE_CREATED', entityType: 'Case', entityId: cases[1].id, metadata: { caseNumber: cases[1].caseNumber } },
            { tenantId: tenant.id, userId: admin.id, action: 'CASE_CREATED', entityType: 'Case', entityId: cases[2].id, metadata: { caseNumber: cases[2].caseNumber } },
            { tenantId: tenant.id, userId: analyst.id, action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: documents[0].id, metadata: { title: documents[0].title } },
            { tenantId: tenant.id, userId: analyst.id, action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: documents[1].id, metadata: { title: documents[1].title } },
            { tenantId: tenant.id, userId: manager.id, action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: documents[2].id, metadata: { title: documents[2].title } },
            { tenantId: tenant.id, userId: analyst.id, action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: documents[3].id, metadata: { title: documents[3].title } },
            { tenantId: tenant.id, userId: analyst.id, action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: documents[4].id, metadata: { title: documents[4].title } },
        ],
        skipDuplicates: true,
    });
    console.log('✅ Audit logs created');
    console.log('🎉 Seed completed successfully!');
}
main()
    .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
//# sourceMappingURL=seed.js.map