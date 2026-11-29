import { BytesPayload } from '@salutis-connect/core';
import { BridgeClient, BridgeUnavailableError, type PortLike } from '@salutis-connect/native-bridge/extension';
import { shouldOffer, toPathPayload } from '@salutis-connect/fse-universal';
import { activePortals } from '../lib/connectors';
import type { ToBackground } from '../lib/messages';

export default defineBackground(() => {
  const bridge = new BridgeClient((name) => browser.runtime.connectNative(name) as unknown as PortLike, {
    lastError: () => browser.runtime.lastError?.message,
  });

  // Say hello when the extension starts, so Salutis can show it as connected.
  // A hello never opens Salutis: only an import does.
  const greet = () => void bridge.hello().catch(() => {});
  browser.runtime.onStartup.addListener(greet);
  greet();

  // ── Smart Import: content scripts only on the portals declared by connectors ──
  async function registerPortalScripts() {
    await browser.scripting.unregisterContentScripts().catch(() => {});
    const matches = activePortals.flatMap((m) => m.match);
    if (matches.length === 0) return;
    await browser.scripting.registerContentScripts([
      { id: 'portal', matches, js: ['content-scripts/content.js'], runAt: 'document_idle', persistAcrossSessions: true },
    ]);
  }
  browser.runtime.onInstalled.addListener(() => {
    void registerPortalScripts();
    greet();
  });

  // ── Messages from content scripts and popup ──
  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    // Only our own pages and content scripts.
    if (sender.id !== browser.runtime.id) return false;
    const msg = raw as ToBackground;
    void (async () => {
      switch (msg?.type) {
        case 'hello': {
          try {
            const r = await bridge.hello();
            sendResponse(r.type === 'hello' ? { reachable: true, receiver: r.receiver } : { reachable: false, hostMissing: false });
          } catch (e) {
            sendResponse({ reachable: false, hostMissing: e instanceof BridgeUnavailableError && e.reason === 'host-missing' });
          }
          return;
        }
        case 'status': {
          try {
            const r = await bridge.request({ type: 'status', source: msg.source, sourceDocumentIds: msg.ids.slice(0, 500) });
            sendResponse({ imported: r.type === 'status' ? r.imported : null });
          } catch {
            sendResponse({ imported: null });
          }
          return;
        }
        case 'import': {
          const payload = BytesPayload.safeParse(msg.payload);
          if (!payload.success) return sendResponse({ ok: false, error: 'Documento non valido', unavailable: false });
          try {
            const tabId = sender.tab?.id;
            const r = await bridge.request(
              { type: 'import', payload: payload.data },
              {
                onProgress: (stage) => {
                  if (tabId !== undefined) void browser.tabs.sendMessage(tabId, { type: 'import-progress', sha256: payload.data.sha256, stage }).catch(() => {});
                },
              },
            );
            if (r.type === 'import') sendResponse({ ok: true, outcome: r.outcome });
            else sendResponse({ ok: false, error: r.type === 'error' ? r.message : 'Risposta inattesa', unavailable: r.type === 'error' && r.code === 'receiver-unavailable' });
          } catch (e) {
            sendResponse({ ok: false, error: e instanceof Error ? e.message : 'Errore', unavailable: e instanceof BridgeUnavailableError });
          }
          return;
        }
        case 'connector-needs-update': {
          if (sender.tab?.id !== undefined) {
            await browser.action.setBadgeText({ tabId: sender.tab.id, text: '!' });
            await browser.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#A93F30' });
          }
          sendResponse(undefined);
          return;
        }
        default:
          sendResponse(undefined);
      }
    })();
    return true; // async response
  });

  // ── Universal Import: only if the user granted the optional `downloads` permission ──
  const offered = new Map<string, number>(); // notification id → download id

  async function onDownloadChanged(delta: { id: number; state?: { current?: string } }) {
    if (delta.state?.current !== 'complete') return;
    const [item] = await browser.downloads.search({ id: delta.id });
    if (!item || !shouldOffer(item as never, browser.runtime.id)) return;
    const name = item.filename.split(/[\\/]/).pop();
    const id = await browser.notifications.create({
      type: 'basic',
      iconUrl: browser.runtime.getURL('/icon/128.png'),
      title: 'Importare in Salutis?',
      message: name ?? 'Documento PDF',
      buttons: [{ title: 'Importa' }, { title: 'Ignora' }],
      requireInteraction: true,
    });
    offered.set(id, item.id);
  }

  async function enableUniversal() {
    if (!(await browser.permissions.contains({ permissions: ['downloads'] }))) return;
    if (!browser.downloads.onChanged.hasListener(onDownloadChanged)) browser.downloads.onChanged.addListener(onDownloadChanged);
  }
  void enableUniversal();
  browser.permissions.onAdded.addListener(() => void enableUniversal());

  browser.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
    const downloadId = offered.get(notificationId);
    offered.delete(notificationId);
    await browser.notifications.clear(notificationId);
    if (downloadId === undefined || buttonIndex !== 0) return;
    const [item] = await browser.downloads.search({ id: downloadId });
    if (!item) return;
    let message = 'Documento importato in Salutis.';
    try {
      const r = await bridge.request({ type: 'import', payload: toPathPayload(item as never) });
      if (r.type === 'import' && r.outcome === 'duplicate') message = 'Il documento era già in Salutis.';
      else if (r.type === 'import' && r.outcome === 'queued') message = 'Salutis era chiuso: il documento arriverà alla prossima apertura.';
      else if (r.type === 'error') message = r.code === 'receiver-unavailable' ? 'Apri Salutis e riprova.' : `Non importato: ${r.message}`;
    } catch {
      message = 'Apri Salutis e riprova.';
    }
    await browser.notifications.create({ type: 'basic', iconUrl: browser.runtime.getURL('/icon/128.png'), title: 'Salutis', message });
  });
  browser.notifications.onClosed.addListener((id) => offered.delete(id));
});
