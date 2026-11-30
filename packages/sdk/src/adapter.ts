import type { PortalConnectorManifest } from './manifest.js';

export interface DocumentRef {
  /** The row element in the portal page. */
  row: Element;
  /** The portal's own download element; the import button is placed next to it. */
  download: Element;
  /** Same-origin URL of the PDF, when the download element exposes one. */
  url: string | null;
  sourceDocumentId: string | null;
  title: string | null;
  /** ISO date (YYYY-MM-DD), or null if missing or unparseable. */
  date: string | null;
}

export interface PortalAdapter {
  readonly manifest: PortalConnectorManifest;
  /** True if this page belongs to the portal. */
  detect(location: Location | URL): boolean;
  /** True if this page should show documents (see manifest.documentsPage). */
  expectsDocuments(location: Location | URL): boolean;
  /** downloadMode 'click': press the portal's own download button, so the portal downloads the file. */
  triggerDownload(ref: DocumentRef): void;
  /** Document rows currently in the page. Empty if selectors find nothing. */
  listDocuments(root: ParentNode): DocumentRef[];
  /** Downloads the PDF with the browser's existing session (same-origin only). */
  fetchDocument(ref: DocumentRef, location: Location | URL): Promise<Uint8Array>;
}

/** Turns a Chrome match pattern into a test on a URL (https only, exact host). */
export function matchesPattern(pattern: string, url: URL): boolean {
  const m = pattern.match(/^https:\/\/([^/]+)(\/.*)$/);
  if (!m || url.protocol !== 'https:') return false;
  const [, host, path] = m as unknown as [string, string, string];
  // As in Chrome, a pattern without a port matches every port of that host.
  if ((host.includes(':') ? url.host : url.hostname) !== host) return false;
  const re = new RegExp(`^${path.split('*').map(escapeRegExp).join('.*')}$`);
  return re.test(url.pathname + url.search);
}

const escapeRegExp = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export function parseDate(text: string | null | undefined, format: PortalConnectorManifest['dateFormat']): string | null {
  if (!text) return null;
  const t = text.trim();
  const m = format === 'dd/mm/yyyy' ? t.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/) : t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const [y, mo, d] = format === 'dd/mm/yyyy' ? [m[3], m[2], m[1]] : [m[1], m[2], m[3]];
  const iso = `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
  const check = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== iso ? null : iso;
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() || null;

/**
 * Builds an adapter entirely from the manifest's selectors. Most portals need
 * nothing more; a connector can wrap it when a portal is unusual.
 */
export function createSelectorAdapter(manifest: PortalConnectorManifest): PortalAdapter {
  const selectors = manifest.selectors;
  return {
    manifest,
    detect(location) {
      const url = new URL(location.href);
      return manifest.match.some((p) => matchesPattern(p, url));
    },
    expectsDocuments(location) {
      const url = new URL(location.href);
      return (manifest.documentsPage ?? manifest.match).some((p) => matchesPattern(p, url));
    },
    triggerDownload(ref) {
      (ref.download as HTMLElement).click();
    },
    listDocuments(root) {
      if (!selectors) return [];
      const refs: DocumentRef[] = [];
      for (const row of Array.from(root.querySelectorAll(selectors.documentRow))) {
        const download = row.querySelector(selectors.downloadButton);
        if (!download) continue;
        const idAttr = selectors.documentIdAttribute;
        let id = idAttr ? (download.getAttribute(idAttr) ?? row.getAttribute(idAttr)) : null;
        if (!id && selectors.documentId) {
          const raw = row.querySelector(selectors.documentId.selector)?.getAttribute(selectors.documentId.attribute) ?? null;
          id = raw && selectors.documentId.pattern ? (new RegExp(selectors.documentId.pattern).exec(raw)?.[1] ?? null) : raw;
          if (id) id = id.slice(0, 200);
        }
        const href = download.getAttribute('href');
        refs.push({
          row,
          download,
          url: href && !href.startsWith('javascript:') ? href : null,
          sourceDocumentId: id,
          title: selectors.title ? text(row.querySelector(selectors.title)) : null,
          date: selectors.date ? parseDate(text(row.querySelector(selectors.date)), manifest.dateFormat) : null,
        });
      }
      return refs;
    },
    async fetchDocument(ref, location) {
      if (!ref.url) throw new Error('This document has no direct link; use Universal Import for it.');
      const base = new URL(location.href);
      const target = new URL(ref.url, base);
      if (target.origin !== base.origin) throw new Error('Refusing a cross-origin document URL.');
      const response = await fetch(target, { credentials: 'include' });
      if (!response.ok) throw new Error(`Portal answered ${response.status}.`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
