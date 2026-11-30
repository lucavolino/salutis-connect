import type { BytesPayload } from '@salutis-connect/core';
import { adapterFor } from '../lib/connectors';
import { attachToPortal } from '../lib/inject';
import type { FromBackground, ImportProgress, ToBackground } from '../lib/messages';

function send<T extends ToBackground>(msg: T): Promise<FromBackground<T['type']>> {
  return browser.runtime.sendMessage(msg);
}

const unavailableError = (message: string, unavailable: boolean) =>
  Object.assign(new Error(message), unavailable ? { name: 'BridgeUnavailableError' } : {});

export default defineContentScript({
  // Registered at runtime by the background, only on the portals declared by connectors.
  registration: 'runtime',
  main() {
    const adapter = adapterFor(window.location);
    if (!adapter) return;

    // "Salutis is opening…" notices from the background, keyed by hash (fetch mode) or token (click mode).
    const launching = new Map<string, () => void>();
    browser.runtime.onMessage.addListener((msg: ImportProgress) => {
      if (msg?.type === 'import-progress') launching.get(msg.key)?.();
    });

    attachToPortal({
      adapter,
      doc: document,
      location: window.location,
      api: {
        async importDocument(payload: BytesPayload, onLaunching?: () => void) {
          if (onLaunching) launching.set(payload.sha256, onLaunching);
          const r = await send({ type: 'import', payload }).finally(() => launching.delete(payload.sha256));
          if (r.ok) return r.outcome;
          throw unavailableError(r.error, r.unavailable);
        },
        async importByClick(request, trigger, onLaunching) {
          const armed = await send({ type: 'arm-download', ...request });
          if (!armed.ok) {
            throw new Error('Consenti a Salutis di vedere i download nella scheda che si è appena aperta, poi premi di nuovo «Importa in Salutis».');
          }
          if (onLaunching) launching.set(armed.token, onLaunching);
          trigger(); // the portal downloads the file as it always does
          const r = await send({ type: 'await-download', token: armed.token }).finally(() => launching.delete(armed.token));
          if (r.ok) return r.outcome;
          throw unavailableError(r.error, r.unavailable);
        },
        async status(source, ids) {
          return (await send({ type: 'status', source, ids })).imported;
        },
      },
      onNoDocuments: () => void send({ type: 'connector-needs-update', source: adapter.manifest.id }),
    });
  },
});
