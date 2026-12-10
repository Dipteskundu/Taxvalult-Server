/**
 * Built-in gap-analysis checklists (FR-GAP-01). Tenant-customised templates
 * live in the database; these ship with the product per tax type. `terms`
 * are the vault search terms used to match documents to each requirement.
 */

export interface TemplateItemDef {
  label: string;
  terms: string[];
  required: boolean;
}

export interface BuiltinTemplate {
  taxType: string;
  name: string;
  items: TemplateItemDef[];
}

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    taxType: 'vat',
    name: 'VAT — standard checklist',
    items: [
      { label: 'Filed VAT returns', terms: ['vat return', 'filed return', 'VAT'], required: true },
      { label: 'VAT challans / payment receipts', terms: ['challan', 'vat payment', 'receipt'], required: true },
      { label: 'Input VAT invoices (purchase register)', terms: ['input vat', 'purchase register', 'supplier invoice'], required: true },
      { label: 'Output VAT invoices (sales register)', terms: ['sales register', 'output vat', 'sales invoice'], required: true },
      { label: 'VAT reconciliation working paper', terms: ['vat reconciliation', 'reconciliation'], required: false },
      { label: 'Bank statements', terms: ['bank statement'], required: false },
    ],
  },
  {
    taxType: 'corporate_income_tax',
    name: 'Corporate income tax — standard checklist',
    items: [
      { label: 'Filed income tax return + acknowledgement', terms: ['filed return', 'acknowledgement', 'income tax return'], required: true },
      { label: 'Audited financial statements', terms: ['financial statement', 'audited accounts'], required: true },
      { label: 'Tax payment challans', terms: ['challan', 'tax payment', 'advance tax'], required: true },
      { label: 'Withholding tax certificates (received)', terms: ['withholding certificate', 'TDS', 'tax deducted'], required: false },
      { label: 'Board resolution approving accounts', terms: ['board resolution'], required: false },
      { label: 'Transfer pricing documentation', terms: ['transfer pricing'], required: false },
    ],
  },
  {
    taxType: 'withholding_tax',
    name: 'Withholding tax — standard checklist',
    items: [
      { label: 'Withholding tax statements/returns', terms: ['withholding statement', 'withholding return'], required: true },
      { label: 'TDS certificates issued', terms: ['withholding certificate', 'TDS certificate'], required: true },
      { label: 'Challans for tax deducted', terms: ['challan', 'tax deducted at source'], required: true },
      { label: 'Payment vouchers / contracts', terms: ['contract', 'payment voucher'], required: false },
    ],
  },
  {
    taxType: 'other',
    name: 'General evidence checklist',
    items: [
      { label: 'Filed returns / assessments', terms: ['filed return', 'assessment'], required: true },
      { label: 'Payment challans', terms: ['challan', 'receipt payment'], required: true },
      { label: 'Financial statements', terms: ['financial statement'], required: false },
      { label: 'Bank statements', terms: ['bank statement'], required: false },
      { label: 'Contracts & agreements', terms: ['contract', 'agreement'], required: false },
      { label: 'Correspondence with authority', terms: ['correspondence', 'notice', 'letter'], required: false },
    ],
  },
];

export function builtinTemplateFor(taxType: string): BuiltinTemplate {
  return (
    BUILTIN_TEMPLATES.find((t) => t.taxType === taxType) ??
    BUILTIN_TEMPLATES.find((t) => t.taxType === 'other')!
  );
}

/** Stable override key for a built-in item (survives reordering of code lists by label). */
export function builtinItemKey(taxType: string, label: string): string {
  return `builtin:${taxType}:${label}`.toLowerCase();
}
