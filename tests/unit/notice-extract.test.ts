import { describe, expect, it } from 'vitest';
import { extractItemsFromText, parseNoticeDate } from '../../src/modules/notice/extract.js';

/**
 * Rule-based notice extraction (FR-NOTICE-02 fallback): periods, topics,
 * document requests and deadlines from realistic notice prose.
 */
describe('extractItemsFromText (FR-NOTICE-02)', () => {
  const notice = [
    'We are writing regarding your VAT position for Q3 2024.',
    'Please provide copies of the input VAT invoices and the sales register for the period.',
    'Please submit your bank statements and a VAT reconciliation.',
    'You are requested to furnish the audited financial statements.',
    'Respond no later than 31 January 2025.',
    'Income tax withholding records for FY 2023-24 should also be produced.',
  ].join(' ');

  it('extracts periods', () => {
    const { items } = extractItemsFromText(notice);
    const periods = items.filter((i) => i.type === 'period').map((i) => i.text);
    expect(periods).toContain('Q3 2024');
    expect(periods.some((p) => p.includes('2023'))).toBe(true);
  });

  it('extracts document requests from request sentences', () => {
    const { items } = extractItemsFromText(notice);
    const requests = items.filter((i) => i.type === 'document_request');
    expect(requests.length).toBeGreaterThanOrEqual(3);
    expect(requests.map((r) => r.text).join(' ')).toMatch(/input VAT invoices/i);
  });

  it('extracts topics mentioned anywhere in the text', () => {
    const { items } = extractItemsFromText(notice);
    const topics = items.filter((i) => i.type === 'topic').map((i) => i.text);
    expect(topics).toContain('VAT');
    expect(topics).toContain('reconciliation');
  });

  it('extracts the deadline and parses it to ISO', () => {
    const { items, deadlineIso } = extractItemsFromText(notice);
    expect(items.some((i) => i.type === 'deadline')).toBe(true);
    expect(deadlineIso).toBe('2025-01-31T00:00:00.000Z');
  });

  it('deduplicates repeated mentions', () => {
    const { items } = extractItemsFromText('VAT VAT VAT. Please provide VAT invoices. Please provide VAT invoices.');
    const vatTopics = items.filter((i) => i.type === 'topic' && i.text === 'VAT');
    expect(vatTopics).toHaveLength(1);
  });

  it('returns nothing for empty text', () => {
    expect(extractItemsFromText('').items).toEqual([]);
    expect(extractItemsFromText('   ').deadlineIso).toBeNull();
  });
});

describe('parseNoticeDate', () => {
  it('parses ISO dates', () => {
    expect(parseNoticeDate('2025-01-31')).toBe('2025-01-31T00:00:00.000Z');
  });
  it('parses d/m/yyyy dates', () => {
    expect(parseNoticeDate('31/01/2025')).toBe('2025-01-31T00:00:00.000Z');
  });
  it('parses long-form dates', () => {
    expect(parseNoticeDate('January 31, 2025')).toBe('2025-01-31T00:00:00.000Z');
  });
  it('returns null for non-dates', () => {
    expect(parseNoticeDate('next week')).toBeNull();
  });
});
