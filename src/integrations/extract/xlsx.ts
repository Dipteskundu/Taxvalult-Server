/**
 * XLSX and CSV text extraction (FR-DOC-07) via SheetJS.
 *
 * Every cell of every sheet is flattened into newline-separated rows so the
 * text is searchable. Numeric cells keep their displayed value.
 */
import * as XLSX from 'xlsx';
import { normalize } from './pdf.js';

export function extractXlsxText(data: Buffer): string {
  const workbook = XLSX.read(data, { type: 'buffer', cellDates: true });
  const sections: string[] = [];

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    // header:1 gives us raw row arrays instead of objects keyed by header.
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    if (rows.length === 0) continue;
    sections.push(`# ${name}`);
    for (const row of rows) {
      const line = (row ?? [])
        .map((cell) => (cell == null ? '' : String(cell).trim()))
        .filter((cell) => cell.length > 0)
        .join(' | ');
      if (line.length > 0) sections.push(line);
    }
  }

  return normalize(sections.join('\n'));
}

export function extractCsvText(data: Buffer): string {
  const workbook = XLSX.read(data, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ''];
  if (!sheet) return '';
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });
  const lines = rows.map((row) =>
    (row ?? [])
      .map((cell) => (cell == null ? '' : String(cell).trim()))
      .join(' | '),
  );
  return normalize(lines.join('\n'));
}
