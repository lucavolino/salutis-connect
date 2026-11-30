import { sha256Hex, toBase64, type BytesPayload } from '@salutis-connect/core';
import { adapterFor } from '../lib/connectors';
import { attachToPortal } from '../lib/inject';
import type { FromBackground, ImportProgress, ToBackground } from '../lib/messages';

function send<T extends ToBackground>(msg: T): Promise<FromBackground<T['type']>> {
  return browser.runtime.sendMessage(msg);
}

const unavailableError = (message: string, unavailable: boolean) =>
  Object.assign(new Error(message), unavailable ? { name: 'BridgeUnavailableError' } : {});

const TAG = '__salutisConnect';
const CAPTURE_MS = 3000;

/**
 * Arms the page script (portal-main) to take the file the portal saves right after
 * our click. Resolves with the bytes, or null if the portal did not save it in a way
 * we can take (then the download path is used).
 */
function armCapture(): Promise<{ buffer: ArrayBuffer; name: string } | null> {
  const nonce = crypto.randomUUID();
  return new Promise((resolve) => {
    const done = (value: { buffer: ArrayBuffer; name: string } | null) => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(value);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.data?.nonce !== nonce) return;
      if (event.data[TAG] === 'captured' && event.data.buffer instanceof ArrayBuffer) done({ buffer: event.data.buffer, name: String(event.data.name || '') });
      else if (event.data[TAG] === 'capture-failed') done(null);
    };
    const timer = setTimeout(() => done(null), CAPTURE_MS);
    window.addEventListener('message', onMessage);
    window.postMessage({ [TAG]: 'arm', nonce, ms: CAPTURE_MS }, location.origin);
  });
}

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
        async importDocument(payload: BytesPayload, onLaunching?: () => void, reimport?: boolean) {
          if (onLaunching) launching.set(payload.sha256, onLaunching);
          const r = await send({ type: 'import', payload, ...(reimport ? { reimport: true } : {}) }).finally(() => launching.delete(payload.sha256));
          if (r.ok) return r.outcome;
          throw unavailableError(r.error, r.unavailable);
        },
        async importByClick(request, trigger, onLaunching) {
          // Fallback only: if the downloads permission is there, also watch for a download,
          // in case the portal saves the file in a way the page script cannot take.
          let token: string | null = null;
          if (await send({ type: 'has-downloads-permission' })) {
            const armed = await send({ type: 'arm-download', ...request });
            if (armed.ok) token = armed.token;
          }
          const captured = armCapture();
          trigger(); // the portal prepares and "saves" the file as it always does
          const file = await captured;

          if (file) {
            // Taken before it became a download: nothing lands in Downloads.
            if (token) void send({ type: 'disarm-download', token });
            const bytes = new Uint8Array(file.buffer);
            const payload: BytesPayload = {
              kind: 'bytes',
              source: request.source,
              fileName: (file.name || `${request.hints?.title || 'documento'}.pdf`).replace(/[\\/]/g, ' ').slice(0, 200),
              mimeType: 'application/pdf',
              sha256: await sha256Hex(bytes),
              dataBase64: toBase64(bytes),
              ...(request.sourceDocumentId ? { sourceDocumentId: request.sourceDocumentId } : {}),
              ...(request.hints ? { hints: request.hints } : {}),
            };
            if (onLaunching) launching.set(payload.sha256, onLaunching);
            const r = await send({ type: 'import', payload, ...(request.reimport ? { reimport: true } : {}) }).finally(() => launching.delete(payload.sha256));
            if (r.ok) return r.outcome;
            throw unavailableError(r.error, r.unavailable);
          }

          if (!token) {
            // The portal downloaded the file normally (it is in Downloads) and we had no way to
            // follow it: ask for the permission, so the next import works.
            void send({ type: 'arm-download', ...request }).then((r) => {
              if (r.ok) void send({ type: 'disarm-download', token: r.token });
            });
            throw new Error('Il portale ha scaricato il file nella cartella Download. Concedi il permesso sui download nella finestra che si apre, poi premi di nuovo.');
          }
          if (onLaunching) launching.set(token, onLaunching);
          const r = await send({ type: 'await-download', token }).finally(() => launching.delete(token!));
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
