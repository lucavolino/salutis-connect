// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSelectorAdapter, defineConnector, type PortalConnectorManifest } from '@salutis-connect/sdk';
import { fixture } from '../../../../tests/synthetic-fixtures/index.js';
import { attachToPortal, type BackgroundApi } from './inject.js';

const manifest = defineConnector({
  id: 'fse-test',
  name: 'Test',
  version: '0.1.0',
  kind: 'portal',
  status: 'experimental',
  lastVerified: null,
  match: ['https://fse.example.it/*'],
  selectors: { documentRow: 'tr.doc-row', downloadButton: 'a.btn-download', title: '.doc-title', date: '.doc-date', documentIdAttribute: 'data-doc-id' },
}) as PortalConnectorManifest;
const location = new URL('https://fse.example.it/documenti');
const adapter = createSelectorAdapter(manifest);

function load() {
  document.documentElement.innerHTML = fixture('fse/document-list.html').replace(/^[\s\S]*?<html[^>]*>/, '');
}
const shadowText = (el: Element) => el.shadowRoot!.querySelector('button')!.textContent;

let handle: ReturnType<typeof attachToPortal> | undefined;
afterEach(() => {
  handle?.stop();
  vi.restoreAllMocks();
});

describe('attachToPortal', () => {
  it('adds one button per document and marks imported ones', async () => {
    load();
    const api: BackgroundApi = { importDocument: vi.fn(), status: vi.fn().mockResolvedValue(['DOC-0002']) };
    handle = attachToPortal({ adapter, api, doc: document, location });
    await handle.scan();
    const buttons = [...document.querySelectorAll('salutis-import-button')];
    expect(buttons.map(shadowText)).toEqual(['Importa in Salutis', 'Già importato', 'Importa in Salutis']);
    await handle.scan(); // re-scan must not duplicate
    expect(document.querySelectorAll('salutis-import-button')).toHaveLength(3);
  });

  it('imports a document with hints and a stable file name', async () => {
    load();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new TextEncoder().encode('%PDF-1.7\n')));
    const importDocument = vi.fn().mockResolvedValue('imported');
    handle = attachToPortal({ adapter, api: { importDocument, status: async () => [] }, doc: document, location });
    await handle.scan();
    const first = document.querySelector('salutis-import-button')!;
    first.shadowRoot!.querySelector('button')!.click();
    await vi.waitFor(() => expect(shadowText(first)).toBe('Già importato'));
    expect(importDocument.mock.calls[0]![0]).toMatchObject({
      kind: 'bytes',
      source: 'fse-test',
      sourceDocumentId: 'DOC-0001',
      fileName: '2026-11-25 Emocromo completo.pdf',
      hints: { title: 'Emocromo completo', date: '2026-11-25' },
    });
  });

  it('tells the user to open Salutis when the bridge is down', async () => {
    load();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new TextEncoder().encode('%PDF-1.7\n')));
    const down = Object.assign(new Error('Salutis Desktop is not reachable'), { name: 'BridgeUnavailableError' });
    handle = attachToPortal({ adapter, api: { importDocument: vi.fn().mockRejectedValue(down), status: async () => null }, doc: document, location });
    await handle.scan();
    const first = document.querySelector('salutis-import-button')!;
    first.shadowRoot!.querySelector('button')!.click();
    await vi.waitFor(() => expect(shadowText(first)).toBe('Apri Salutis per importare'));
  });

  it('reports a changed portal instead of guessing', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="new-layout"></div>';
    const onNoDocuments = vi.fn();
    handle = attachToPortal({ adapter, api: { importDocument: vi.fn(), status: async () => [] }, doc: document, location, onNoDocuments });
    await vi.advanceTimersByTimeAsync(9000);
    expect(onNoDocuments).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('shows that Salutis is opening, then that the document is queued', async () => {
    load();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new TextEncoder().encode('%PDF-1.7\n')));
    let release: (v: 'queued') => void = () => {};
    const importDocument = vi.fn((_p, onLaunching?: () => void) => {
      onLaunching?.();
      return new Promise<'queued'>((r) => (release = r));
    });
    handle = attachToPortal({ adapter, api: { importDocument, status: async () => [] }, doc: document, location });
    await handle.scan();
    const first = document.querySelector('salutis-import-button')!;
    first.shadowRoot!.querySelector('button')!.click();
    await vi.waitFor(() => expect(shadowText(first)).toBe('Apertura di Salutis…'));
    release('queued');
    await vi.waitFor(() => expect(shadowText(first)).toBe('In coda per Salutis'));
  });

  it('puts the button back if the page redraws a card without it', async () => {
    load();
    handle = attachToPortal({ adapter, api: { importDocument: vi.fn(), status: async () => [] }, doc: document, location });
    await handle.scan();
    document.querySelector('salutis-import-button')!.remove(); // what a re-render can do
    await handle.scan();
    expect(document.querySelectorAll('salutis-import-button')).toHaveLength(3);
  });
});
