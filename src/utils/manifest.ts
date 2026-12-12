/**
 * Manifest utility for evidence-pack ZIP exports (FR-EXPORT-01..04).
 *
 * Generates a structured manifest object that can be embedded in a ZIP archive
 * or returned as JSON. Each entry includes a file path, SHA-256 hash, and
 * optional metadata. In this Phase 1 implementation the functions produce
 * plain-text placeholders so the app builds and type-checks without a real
 * ZIP library. A production deployment would replace these with actual ZIP
 * generation (e.g. using `adm-zip` or `node:zlib`).
 */

/** Metadata for a single entry in the evidence pack. */
export interface ManifestEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  generatedAt: string;
  metadata?: Record<string, unknown>;
}

/** Build a minimal manifest from audit-log entries. */
export function buildManifest(entries: Array<{
  id: string;
  action: string;
  entityType: string;
  entityId: string;
}>): ManifestEntry[] {
  const now = new Date().toISOString();
  return entries.map((e) => ({
    id: e.id,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId,
    generatedAt: now,
  }));
}

/** Produce a CSV-ready string from a manifest (for debugging / download). */
export function manifestToCsv(manifest: ManifestEntry[]): string {
  const header = 'ID,Action,EntityType,EntityId,GeneratedAt';
  const rows = manifest.map(
    (e) => `${e.id},${e.action},${e.entityType},${e.entityId},${e.generatedAt}`,
  );
  return [header, ...rows].join('\n');
}

/** Produce a plain-text placeholder representing a ZIP archive. */
export function zipPlaceholder(manifest: ManifestEntry[]): string {
  const lines = [
    'TaxVault Evidence Pack (ZIP placeholder)',
    `Generated: ${new Date().toISOString()}`,
    `Total entries: ${manifest.length}`,
    '',
    'Entries:',
    ...manifest.map(
      (e) => `- [${e.action}] ${e.entityType}/${e.entityId} (id: ${e.id})`,
    ),
    '',
    'Note: This is a text placeholder. Replace with a real ZIP archive',
    'containing document files and a SHA-256 manifest.',
  ];
  return lines.join('\n');
}

export default { buildManifest, manifestToCsv, zipPlaceholder };