/**
 * Search chunking (SRS 3.2 step 4, FR-SEARCH-01/04).
 *
 * Splits extracted text into ~800-character slices with a small overlap so
 * every result carries enough context to read as a snippet, while keeping the
 * source page number from the extractor. PDFs arrive page-split; every other
 * format is a single page.
 */

/** Target slice size in characters (~200 words of evidence). */
const TARGET_CHARS = 800;
/** Characters repeated between neighbouring slices so matches straddling a
 *  boundary still produce a complete snippet. */
const OVERLAP_CHARS = 120;

export interface PageText {
  page: number;
  text: string;
}

export interface TextChunk {
  page: number;
  /** 0-based sequence across the whole document. */
  index: number;
  text: string;
}

/**
 * Chunk every page into ordered pieces. Whitespace is collapsed first so a
 * PDF that extracts as one long run still yields readable snippets.
 * Returns [] when there is no text at all (the caller keeps the document in
 * `ready` state — an empty chunk set simply never matches a query).
 */
export function chunkPages(
  pages: PageText[],
  options: { target?: number; overlap?: number } = {},
): TextChunk[] {
  const target = options.target ?? TARGET_CHARS;
  const overlap = options.overlap ?? OVERLAP_CHARS;
  const chunks: TextChunk[] = [];
  let index = 0;

  for (const { page, text } of pages) {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean.length === 0) continue;

    if (clean.length <= target) {
      chunks.push({ page, index: index++, text: clean });
      continue;
    }

    let start = 0;
    while (start < clean.length) {
      let end = Math.min(start + target, clean.length);
      if (end < clean.length) {
        // Back off to the last word boundary so slices never cut words.
        const lastSpace = clean.lastIndexOf(' ', end);
        if (lastSpace > start + target * 0.5) end = lastSpace;
      }

      const piece = clean.slice(start, end).trim();
      if (piece.length > 0) chunks.push({ page, index: index++, text: piece });
      if (end >= clean.length) break;

      // Resume `overlap` characters early, aligned to the next word start.
      let next = Math.max(end - overlap, start + 1);
      const firstSpace = clean.indexOf(' ', next);
      if (firstSpace >= 0 && firstSpace < end) next = firstSpace + 1;
      start = next;
    }
  }

  return chunks;
}
