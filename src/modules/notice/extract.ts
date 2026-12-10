/**
 * Deterministic notice extraction (FR-NOTICE-02 fallback).
 *
 * The LLM path (service.ts) is tried first; when no provider is configured
 * or its output cannot be parsed, these rules extract periods, topics,
 * document requests and deadlines from the notice text. Pure functions so
 * the behaviour is unit-testable without a database or a model.
 */

export type NoticeItemType = 'period' | 'topic' | 'document_request' | 'deadline';

export interface ExtractedNoticeItem {
  type: NoticeItemType;
  text: string;
}

const MONTHS =
  'january|february|march|april|may|june|july|august|september|october|november|december';

const PERIOD_PATTERNS: RegExp[] = [
  /\bQ[1-4]\s?(?:of\s?|[-/])?\d{4}\b/gi,
  /\b(?:FY|F\.Y\.)\s?\d{2,4}(?:\s?[-/]\s?\d{2,4})?\b/gi,
  new RegExp(`\\b(?:${MONTHS})\\s+\\d{4}\\b`, 'gi'),
  /\b\d{4}[-/]\d{4}\b/g,
  /\b(?:calendar year|assessment year|tax year)\s+\d{4}\b/gi,
];

const DATE_PATTERNS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g,
  new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`, 'gi'),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS}),?\\s+\\d{4}\\b`, 'gi'),
];

const DEADLINE_CUES = /deadline|submit|respond|reply|by\s|before|due|within\s+\d+|no later than|furnish/i;
const REQUEST_CUES =
  /please\s+(?:provide|submit|furnish|send)|you\s+are\s+(?:requested|required)|documents?\s+(?:requested|required)|cop(?:y|ies)\s+of|submit\s+(?:the\s+)?(?:following|documents?)|produce\s+/i;

const TOPIC_KEYWORDS = [
  'VAT',
  'income tax',
  'withholding tax',
  'advance income tax',
  'turnover tax',
  'customs duty',
  'tax audit',
  'reconciliation',
  'financial statements',
  'bank statements',
  'invoices',
];

function dedupePush(out: ExtractedNoticeItem[], seen: Set<string>, item: ExtractedNoticeItem): void {
  const key = `${item.type}:${item.text.trim().toLowerCase()}`;
  if (seen.has(key)) return;
  seen.add(key);
  out.push(item);
}

function sentencesOf(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const MONTH_INDEX: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
};

/** Parse a matched date string to ISO (UTC midnight); null when unparseable. */
export function parseNoticeDate(raw: string): string | null {
  const value = raw.trim();
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T00:00:00.000Z`;
  const dmy = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const year = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}T00:00:00.000Z`;
  }
  // Long forms: "January 31, 2025" / "31 January 2025" / "31st of January 2025"
  const monthFirst = value.match(/^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  const dayFirst = value.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]+),?\s+(\d{4})$/);
  const parts = monthFirst
    ? { month: monthFirst[1]!, day: monthFirst[2]!, year: monthFirst[3]! }
    : dayFirst
      ? { month: dayFirst[2]!, day: dayFirst[1]!, year: dayFirst[3]! }
      : null;
  if (parts) {
    const month = MONTH_INDEX[parts.month.toLowerCase()];
    if (month === undefined) return null;
    const date = new Date(Date.UTC(Number(parts.year), month, Number(parts.day)));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

/**
 * Rule-based extraction. Order is stable: periods, topics, document
 * requests (in text order), deadlines. Capped so a rambling notice cannot
 * flood the review screen.
 */
export function extractItemsFromText(rawText: string): {
  items: ExtractedNoticeItem[];
  deadlineIso: string | null;
} {
  const text = rawText.replace(/\r\n/g, '\n');
  const items: ExtractedNoticeItem[] = [];
  const seen = new Set<string>();

  for (const pattern of PERIOD_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      dedupePush(items, seen, { type: 'period', text: match[0].trim() });
    }
  }

  const lower = text.toLowerCase();
  for (const keyword of TOPIC_KEYWORDS) {
    if (lower.includes(keyword.toLowerCase())) {
      dedupePush(items, seen, { type: 'topic', text: keyword });
    }
  }

  const sentences = sentencesOf(text);
  let requestCount = 0;
  for (const sentence of sentences) {
    if (requestCount >= 12) break;
    if (REQUEST_CUES.test(sentence)) {
      const cleaned = sentence.replace(/^(please\s+)/i, '').slice(0, 240);
      dedupePush(items, seen, { type: 'document_request', text: cleaned });
      requestCount += 1;
    }
  }

  let deadlineIso: string | null = null;
  for (const sentence of sentences) {
    if (!DEADLINE_CUES.test(sentence)) continue;
    for (const pattern of DATE_PATTERNS) {
      for (const match of sentence.matchAll(pattern)) {
        dedupePush(items, seen, { type: 'deadline', text: match[0].trim() });
        if (!deadlineIso) deadlineIso = parseNoticeDate(match[0]);
      }
    }
  }

  return { items: items.slice(0, 40), deadlineIso };
}
