import { describe, expect, it } from 'vitest';
import { chunkPages } from '../../src/jobs/chunking.js';

/**
 * Chunking unit tests (SRS 3.2 step 4): sizes, overlap, word boundaries,
 * page numbers and index continuity — the properties the search snippet
 * renderer and the unique (document_id, chunk_index) constraint rely on.
 */

const filler =
  'The National Board of Revenue issued a synthetic assessment notice covering input tax credit reconciliation for the fiscal period under review. ';

describe('chunkPages', () => {
  it('returns a single chunk for short text', () => {
    const chunks = chunkPages([{ page: 1, text: 'Short invoice text.' }]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toEqual({ page: 1, index: 0, text: 'Short invoice text.' });
  });

  it('splits long text into pieces within the target size', () => {
    const text = filler.repeat(30); // ~4000 chars
    const chunks = chunkPages([{ page: 1, text }]);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(800);
      expect(chunk.text.length).toBeGreaterThan(0);
    }
  });

  it('never cuts words in half', () => {
    const text = filler.repeat(30);
    const chunks = chunkPages([{ page: 1, text }]);
    for (const chunk of chunks) {
      // Pieces start and end at word boundaries: no dangling half-word.
      expect(chunk.text).toMatch(/^[A-Za-z0-9]/);
      expect(chunk.text).toMatch(/[A-Za-z0-9.,]$/);
    }
  });

  it('overlaps neighbouring chunks so matches straddling a boundary survive', () => {
    const text = filler.repeat(30);
    const chunks = chunkPages([{ page: 1, text }]);
    for (let i = 1; i < chunks.length; i++) {
      const previousTail = chunks[i - 1].text.slice(-60);
      const current = chunks[i].text;
      // The tail of chunk N must reappear inside chunk N+1 (the overlap).
      const tailWords = previousTail.split(' ').filter(Boolean).slice(-3).join(' ');
      expect(current).toContain(tailWords);
    }
  });

  it('keeps page numbers across pages and numbers chunks continuously', () => {
    const chunks = chunkPages([
      { page: 1, text: 'Page one content.' },
      { page: 2, text: filler.repeat(20) },
      { page: 3, text: 'Page three content.' },
    ]);
    expect(chunks[0].page).toBe(1);
    expect(chunks.at(-1)?.page).toBe(3);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
    expect(new Set(chunks.map((c) => c.index)).size).toBe(chunks.length);
  });

  it('skips empty and whitespace-only pages', () => {
    const chunks = chunkPages([
      { page: 1, text: '   ' },
      { page: 2, text: '' },
      { page: 3, text: 'Kept.' },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].page).toBe(3);
  });

  it('collapses runs of whitespace so snippets read as prose', () => {
    const chunks = chunkPages([{ page: 1, text: 'a\n\n\nb\t\tc   d' }]);
    expect(chunks[0].text).toBe('a b c d');
  });

  it('returns nothing for an empty document', () => {
    expect(chunkPages([])).toEqual([]);
    expect(chunkPages([{ page: 1, text: '\n  \n' }])).toEqual([]);
  });
});
