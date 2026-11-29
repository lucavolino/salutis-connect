import type { BytesPayload } from '@salutis-connect/core';
import { adapterFor } from '../lib/connectors';
import { attachToPortal } from '../lib/inject';
import type { FromBackground, ImportProgress, ToBackground } from '../lib/messages';

function send<T extends ToBackground>(msg: T): Promise<FromBackground<T['type']>> {
  return browser.runtime.sendMessage(msg);
}

export default defineContentScript({
  // Registered at runtime by the background, only on the portals declared by connectors.
  registration: 'runtime',
  main() {
    const adapter = adapterFor(window.location);
    if (!adapter) return;
    const launching = new Map<string, () => void>();
    browser.runtime.onMessage.addListener((msg: ImportProgress) => {
      if (msg?.type === 'import-progress') launching.get(msg.sha256)?.();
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
          throw Object.assign(new Error(r.error), r.unavailable ? { name: 'BridgeUnavailableError' } : {});
        },
        async status(source, ids) {
          return (await send({ type: 'status', source, ids })).imported;
        },
      },
      onNoDocuments: () => void send({ type: 'connector-needs-update', source: adapter.manifest.id }),
    });
  },
});
