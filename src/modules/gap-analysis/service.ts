import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import type { AuthUser } from '../../middleware/auth.js';
import { isReadOnly } from '../../middleware/rbac.js';
import * as searchRepo from '../search/repository.js';
import * as repo from './repository.js';
import { BUILTIN_TEMPLATES, builtinItemKey, builtinTemplateFor } from './templates.js';
import type { ApplyGapInput, CreateTemplateInput, SetOverrideInput } from './schema.js';

/**
 * Gap analysis service (FR-GAP-01..06): compare a case's uploaded evidence
 * against a checklist template. Each template item is matched with vault
 * search scoped to the case; a page-level hit means Present, a title-only
 * hit Needs review, no hit Missing. Humans can override any item (e.g.
 * mark Not applicable) — overrides are stored per case.
 */

export interface ResolvedItem {
  key: string;
  label: string;
  terms: string[];
  required: boolean;
}

export interface ResolvedTemplate {
  id: string | null;
  name: string;
  taxType: string;
  builtin: boolean;
  items: ResolvedItem[];
}

export async function listTemplates(actor: AuthUser) {
  const custom = await repo.listCustomTemplates(actor.tenantId);
  const builtins: ResolvedTemplate[] = BUILTIN_TEMPLATES.map((t) => ({
    id: null,
    name: t.name,
    taxType: t.taxType,
    builtin: true,
    items: t.items.map((i) => ({
      key: builtinItemKey(t.taxType, i.label),
      label: i.label,
      terms: i.terms,
      required: i.required,
    })),
  }));
  const customs: ResolvedTemplate[] = custom.map((t) => ({
    id: t.id,
    name: t.name,
    taxType: t.taxType,
    builtin: false,
    items: t.items.map((i) => ({ key: i.id, label: i.label, terms: i.terms, required: i.required })),
  }));
  return { templates: [...builtins, ...customs] };
}

export async function createTemplate(actor: AuthUser, input: CreateTemplateInput, ip: string | null) {
  if (isReadOnly(actor.role)) throw ApiError.forbidden('Your role is read-only.');
  const created = await repo.insertTemplate(actor.tenantId, actor.id, {
    name: input.name,
    taxType: input.taxType,
    items: input.items.map((i) => ({ label: i.label, terms: i.terms ?? [], required: i.required })),
  });
  if (!created) throw new ApiError(500, 'internal_error', 'Could not create the template.');
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'gap.template_created',
    entityType: 'gap_template',
    entityId: created.id,
    ip,
    metadata: { name: created.name, taxType: created.taxType, itemCount: created.items.length },
  });
  return { template: created };
}

async function resolveTemplate(actor: AuthUser, caseTaxType: string, templateId?: string): Promise<ResolvedTemplate> {
  if (templateId) {
    const custom = await repo.getCustomTemplate(actor.tenantId, templateId);
    if (!custom) throw ApiError.notFound('Template not found.');
    return {
      id: custom.id,
      name: custom.name,
      taxType: custom.taxType,
      builtin: false,
      items: custom.items.map((i) => ({ key: i.id, label: i.label, terms: i.terms, required: i.required })),
    };
  }
  const builtin = builtinTemplateFor(caseTaxType);
  return {
    id: null,
    name: builtin.name,
    taxType: builtin.taxType,
    builtin: true,
    items: builtin.items.map((i) => ({
      key: builtinItemKey(builtin.taxType, i.label),
      label: i.label,
      terms: i.terms,
      required: i.required,
    })),
  };
}

export type GapStatus = 'present' | 'missing' | 'needs_review' | 'not_applicable';

export interface GapItemResult {
  key: string;
  label: string;
  terms: string[];
  required: boolean;
  status: GapStatus;
  overridden: boolean;
  matchedDocumentId: string | null;
  matchedDocumentTitle: string | null;
  matchedPage: number | null;
}

export async function applyGap(actor: AuthUser, input: ApplyGapInput) {
  const caseRow = await repo.getCase(actor.tenantId, input.caseId);
  if (!caseRow) throw ApiError.notFound('Case not found in your organization.');

  const template = await resolveTemplate(actor, caseRow.taxType, input.templateId);
  const overrides = await repo.listOverrides(actor.tenantId, input.caseId);

  const items: GapItemResult[] = [];
  for (const item of template.items) {
    const override = overrides.get(item.key);
    const { items: hits } = await searchRepo.search(actor.tenantId, {
      q: item.terms.join(' '),
      caseId: input.caseId,
      year: input.year,
      limit: 3,
      offset: 0,
    });
    const top = hits[0];
    const computed: GapStatus = !top ? 'missing' : top.page !== null ? 'present' : 'needs_review';
    items.push({
      key: item.key,
      label: item.label,
      terms: item.terms,
      required: item.required,
      status: override ?? computed,
      overridden: Boolean(override),
      matchedDocumentId: top?.documentId ?? null,
      matchedDocumentTitle: top?.title ?? null,
      matchedPage: top?.page ?? null,
    });
  }

  const applicable = items.filter((i) => i.status !== 'not_applicable');
  const presentCount = items.filter((i) => i.status === 'present').length;
  return {
    caseId: input.caseId,
    caseTitle: caseRow.title,
    year: input.year ?? null,
    template: { id: template.id, name: template.name, taxType: template.taxType, builtin: template.builtin },
    items,
    completenessScore: applicable.length === 0 ? 100 : Math.round((presentCount / applicable.length) * 100),
    presentCount,
    missingCount: items.filter((i) => i.status === 'missing').length,
    needsReviewCount: items.filter((i) => i.status === 'needs_review').length,
    notApplicableCount: items.filter((i) => i.status === 'not_applicable').length,
  };
}

export async function setOverride(actor: AuthUser, input: SetOverrideInput, ip: string | null) {
  if (isReadOnly(actor.role)) throw ApiError.forbidden('Your role is read-only.');
  const caseRow = await repo.getCase(actor.tenantId, input.caseId);
  if (!caseRow) throw ApiError.notFound('Case not found in your organization.');
  const row = await repo.upsertOverride(actor.tenantId, input.caseId, input.itemKey, input.status, actor.id);
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'gap.override_set',
    entityType: 'case',
    entityId: input.caseId,
    ip,
    metadata: { itemKey: input.itemKey, status: input.status },
  });
  return { override: row };
}

function csvCell(value: string | number | null): string {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Missing-items list for export (FR-GAP-05 style CSV). */
export async function exportMissingCsv(actor: AuthUser, input: ApplyGapInput): Promise<string> {
  const result = await applyGap(actor, input);
  const missing = result.items.filter((i) => i.status === 'missing' || i.status === 'needs_review');
  const lines = [
    'Item,Status,Required,Matched document,Page',
    ...missing.map((i) =>
      [i.label, i.status, i.required ? 'yes' : 'no', i.matchedDocumentTitle ?? '', i.matchedPage ?? '']
        .map(csvCell)
        .join(','),
    ),
  ];
  return lines.join('\n') + '\n';
}
