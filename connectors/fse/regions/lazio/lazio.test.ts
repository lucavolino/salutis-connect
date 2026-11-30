// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { ConnectorManifest, createSelectorAdapter, type PortalConnectorManifest } from '@salutis-connect/sdk';
import manifestJson from './connector.json';
import { fixture } from '../../../../tests/synthetic-fixtures/index.js';

const manifest = ConnectorManifest.parse(manifestJson) as PortalConnectorManifest;
const adapter = createSelectorAdapter(manifest);

function load() {
  document.documentElement.innerHTML = fixture('fse/lazio/tutti-i-documenti.html').replace(/^[\s\S]*?<html[^>]*>/, '');
}

describe('FSE Lazio connector (synthetic page)', () => {
  it('runs on the whole site but expects documents only in the personal area', () => {
    expect(adapter.detect(new URL('https://salutelazio.it/it'))).toBe(true);
    expect(adapter.expectsDocuments(new URL('https://salutelazio.it/it'))).toBe(false);
    expect(adapter.expectsDocuments(new URL('https://salutelazio.it/it/my-area/tutti-i-documenti'))).toBe(true);
    expect(adapter.detect(new URL('https://salutelazio.it.evil.example/it/my-area/x'))).toBe(false);
  });

  it('finds every document card with title, ISO date and ID from the detail link', () => {
    load();
    const docs = adapter.listDocuments(document);
    expect(docs.map((d) => [d.sourceDocumentId, d.title, d.date])).toEqual([
      ['SYN-LZ-0001', 'Esami del sangue di routine', '2026-11-25'],
      ['SYN-LZ-0002', 'Visita cardiologica', '2026-11-18'],
      ['SYN-LZ-0003', 'Ricovero ordinario', '2026-10-02'],
    ]);
    expect(docs[0]!.download.classList.contains('ui-document-download-row')).toBe(true);
  });

  it('downloads by clicking the portal’s own button', () => {
    load();
    const [doc] = adapter.listDocuments(document);
    const spy = vi.fn();
    doc!.download.addEventListener('click', spy);
    adapter.triggerDownload(doc!);
    expect(spy).toHaveBeenCalledOnce();
    expect(manifest.downloadMode).toBe('click');
  });
});
