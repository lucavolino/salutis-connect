// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixture } from '../../../tests/synthetic-fixtures/index.js';
import { createSelectorAdapter, defineConnector, matchesPattern, parseDate, type PortalConnectorManifest } from './index.js';

const manifest = defineConnector({
  id: 'fse-test',
  name: 'FSE di test',
  version: '0.1.0',
  kind: 'portal',
  status: 'experimental',
  lastVerified: null,
  match: ['https://fse.example.it/documenti*'],
  selectors: {
    documentRow: 'tr.doc-row',
    downloadButton: 'a.btn-download',
    title: '.doc-title',
    date: '.doc-date',
    documentIdAttribute: 'data-doc-id',
  },
}) as PortalConnectorManifest;

const page = new URL('https://fse.example.it/documenti');

function loadPage() {
  document.documentElement.innerHTML = fixture('fse/document-list.html').replace(/^[\s\S]*?<html[^>]*>/, '');
  return document;
}

afterEach(() => vi.restoreAllMocks());

describe('defineConnector', () => {
  it('rejects wildcard hosts', () => {
    expect(() => defineConnector({ ...manifest, match: ['https://*.example.it/*'] })).toThrow();
  });
  it('rejects http', () => {
    expect(() => defineConnector({ ...manifest, match: ['http://fse.example.it/*'] })).toThrow();
  });
  it('allows a planned connector without match or selectors', () => {
    expect(() => defineConnector({ ...manifest, status: 'planned', match: [], selectors: null })).not.toThrow();
  });
  it('requires match patterns once experimental', () => {
    expect(() => defineConnector({ ...manifest, match: [] })).toThrow(/match pattern/);
  });
  it('requires a verification date to be stable', () => {
    expect(() => defineConnector({ ...manifest, status: 'stable' })).toThrow(/verified/);
  });
});

describe('matchesPattern', () => {
  it('matches the exact host and path', () => {
    expect(matchesPattern('https://fse.example.it/documenti*', page)).toBe(true);
  });
  it('matches any port when the pattern has none, like Chrome', () => {
    expect(matchesPattern('https://fse-test.localhost/*', new URL('https://fse-test.localhost:4319/documenti'))).toBe(true);
  });
  it('does not match a look-alike host', () => {
    expect(matchesPattern('https://fse.example.it/*', new URL('https://fse.example.it.evil.com/'))).toBe(false);
  });
});

describe('parseDate', () => {
  it('converts dd/mm/yyyy to ISO', () => expect(parseDate(' 5/1/2026 ', 'dd/mm/yyyy')).toBe('2026-01-05'));
  it('rejects impossible dates', () => expect(parseDate('31/02/2026', 'dd/mm/yyyy')).toBeNull());
});

describe('createSelectorAdapter', () => {
  const adapter = createSelectorAdapter(manifest);

  it('detects the portal', () => {
    expect(adapter.detect(page)).toBe(true);
    expect(adapter.detect(new URL('https://example.org/'))).toBe(false);
  });

  it('lists the rows that have a download element', () => {
    const docs = adapter.listDocuments(loadPage());
    expect(docs.map((d) => [d.sourceDocumentId, d.title, d.date])).toEqual([
      ['DOC-0001', 'Emocromo completo', '2026-11-25'],
      ['DOC-0002', 'Referto cardiologico', '2026-11-18'],
      ['DOC-0003', 'Analisi di laboratorio', null],
    ]);
    expect(docs[2]!.url).toBeNull(); // javascript: links are not followed
  });

  it('returns nothing when the portal changed its structure', () => {
    document.body.innerHTML = '<div class="new-layout"></div>';
    expect(adapter.listDocuments(document)).toEqual([]);
  });

  it('fetches same-origin documents with the browser session', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    const [doc] = adapter.listDocuments(loadPage());
    expect(await adapter.fetchDocument(doc!, page)).toEqual(new Uint8Array([1, 2, 3]));
    expect(spy.mock.calls[0]![1]).toEqual({ credentials: 'include' });
  });

  it('refuses cross-origin document URLs', async () => {
    const ref = { ...adapter.listDocuments(loadPage())[0]!, url: 'https://evil.example.com/x.pdf' };
    await expect(adapter.fetchDocument(ref, page)).rejects.toThrow(/cross-origin/);
  });
});
