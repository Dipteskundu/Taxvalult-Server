import { and, asc, eq } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { cases, gapOverrides, gapTemplateItems, gapTemplates } from '../../db/schema.js';

/** Gap-analysis repository: templates, items and human status overrides. */

export async function getCase(tenantId: string, caseId: string) {
  const db = requireDb();
  const [row] = await db
    .select({ id: cases.id, title: cases.title, taxType: cases.taxType, taxYears: cases.taxYears })
    .from(cases)
    .where(and(eq(cases.id, caseId), eq(cases.tenantId, tenantId)))
    .limit(1);
  return row;
}

export async function listCustomTemplates(tenantId: string) {
  const db = requireDb();
  const rows = await db
    .select()
    .from(gapTemplates)
    .where(eq(gapTemplates.tenantId, tenantId))
    .orderBy(asc(gapTemplates.createdAt));
  if (rows.length === 0) return [];
  const allItems = await db
    .select()
    .from(gapTemplateItems)
    .innerJoin(gapTemplates, eq(gapTemplateItems.templateId, gapTemplates.id))
    .where(eq(gapTemplates.tenantId, tenantId))
    .orderBy(asc(gapTemplateItems.sortOrder));
  const byTemplate = new Map<string, typeof allItems>();
  for (const row of allItems) {
    const list = byTemplate.get(row.gap_template_items.templateId) ?? [];
    list.push(row);
    byTemplate.set(row.gap_template_items.templateId, list);
  }
  return rows.map((t) => ({ ...t, items: (byTemplate.get(t.id) ?? []).map((r) => r.gap_template_items) }));
}

export async function getCustomTemplate(tenantId: string, templateId: string) {
  const db = requireDb();
  const [template] = await db
    .select()
    .from(gapTemplates)
    .where(and(eq(gapTemplates.id, templateId), eq(gapTemplates.tenantId, tenantId)))
    .limit(1);
  if (!template) return null;
  const items = await db
    .select()
    .from(gapTemplateItems)
    .where(eq(gapTemplateItems.templateId, templateId))
    .orderBy(asc(gapTemplateItems.sortOrder));
  return { ...template, items };
}

export async function insertTemplate(
  tenantId: string,
  createdBy: string,
  input: { name: string; taxType: string; items: { label: string; terms: string[]; required: boolean }[] },
) {
  const db = requireDb();
  const [template] = await db
    .insert(gapTemplates)
    .values({ tenantId, name: input.name, taxType: input.taxType, createdBy })
    .returning();
  if (!template) throw new Error('failed to insert gap template');
  for (const [idx, item] of input.items.entries()) {
    await db.insert(gapTemplateItems).values({
      templateId: template.id,
      label: item.label,
      terms: item.terms,
      required: item.required,
      sortOrder: idx,
    });
  }
  return getCustomTemplate(tenantId, template.id);
}

export async function listOverrides(tenantId: string, caseId: string) {
  const db = requireDb();
  const rows = await db
    .select()
    .from(gapOverrides)
    .where(and(eq(gapOverrides.tenantId, tenantId), eq(gapOverrides.caseId, caseId)));
  return new Map(rows.map((r) => [r.itemKey, r.status]));
}

export async function upsertOverride(
  tenantId: string,
  caseId: string,
  itemKey: string,
  status: 'present' | 'missing' | 'needs_review' | 'not_applicable',
  updatedBy: string,
) {
  const db = requireDb();
  const [row] = await db
    .insert(gapOverrides)
    .values({ tenantId, caseId, itemKey, status, updatedBy })
    .onConflictDoUpdate({
      target: [gapOverrides.tenantId, gapOverrides.caseId, gapOverrides.itemKey],
      set: { status, updatedBy, updatedAt: new Date() },
    })
    .returning();
  return row;
}
