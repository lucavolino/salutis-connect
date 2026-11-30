import { BytesPayload } from '@salutis-connect/core';
import { BridgeClient, BridgeUnavailableError, type PortLike } from '@salutis-connect/native-bridge/extension';
import { shouldOffer, toPathPayload } from '@salutis-connect/fse-universal';
import { activePortals } from '../lib/connectors';
import { UNIVERSAL_FLAG, type ToBackground } from '../lib/messages';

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
    const clickMatches = activePortals.filter((m) => m.downloadMode === 'click').flatMap((m) => m.match);
    await browser.scripting.registerContentScripts([
      { id: 'portal', matches, js: ['content-scripts/content.js'], runAt: 'document_idle', persistAcrossSessions: true },
      // Takes the file the portal saves right after our click, so it never becomes a download.
      ...(clickMatches.length
        ? [{ id: 'portal-main', matches: clickMatches, js: ['portal-main.js'], runAt: 'document_start' as const, world: 'MAIN' as const, persistAcrossSessions: true }]
        : []),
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
              { type: 'import', payload: payload.data, ...(msg.reimport ? { reimport: true } : {}) },
              {
                onProgress: (stage) => {
                  if (tabId !== undefined) void browser.tabs.sendMessage(tabId, { type: 'import-progress', key: payload.data.sha256, stage }).catch(() => {});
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
        case 'has-downloads-permission': {
          sendResponse(await hasDownloadsPermission());
          return;
        }
        case 'disarm-download': {
          const entry = armed.get(msg.token);
          if (entry && !entry.result) finish(entry, { ok: false, error: 'superseded', unavailable: false });
          sendResponse(undefined);
          return;
        }
        case 'arm-download': {
          if (!(await hasDownloadsPermission()) && !(await askDownloadsPermission(sender.tab?.windowId))) {
            sendResponse({ ok: false, reason: 'permission' });
            return;
          }
          enableDownloadListeners();
          const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
          armed.set(token, {
            token,
            at: Date.now(),
            source: msg.source,
            ...(msg.sourceDocumentId ? { sourceDocumentId: msg.sourceDocumentId } : {}),
            ...(msg.hints ? { hints: msg.hints } : {}),
            ...(msg.reimport ? { reimport: true } : {}),
            ...(sender.tab?.id !== undefined ? { tabId: sender.tab.id } : {}),
            waiters: [],
          });
          sendResponse({ ok: true, token });
          return;
        }
        case 'await-download': {
          sendResponse(await waitForArmed(msg.token));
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

  // ── Downloads ──
  // The optional `downloads` permission serves two features, each turned on separately:
  //  - click-mode connectors (e.g. FSE Lazio): the extension presses the portal's own
  //    "Scarica" and imports exactly that download, with the document's title, date and ID;
  //  - Universal Import (flag in storage): ask "Importare in Salutis?" for every downloaded PDF.

  type ImportResult =
    | { ok: true; outcome: 'imported' | 'duplicate' | 'pending-confirmation' | 'queued' }
    | { ok: false; error: string; unavailable: boolean };
  type Armed = {
    token: string;
    at: number;
    source: string;
    sourceDocumentId?: string;
    hints?: { title?: string; date?: string };
    reimport?: boolean;
    tabId?: number;
    downloadId?: number;
    result?: ImportResult;
    waiters: ((r: ImportResult) => void)[];
  };
  const ARM_WINDOW_MS = 30_000;
  const armed = new Map<string, Armed>();
  const claimed = new Map<number, string>(); // download id → token

  const hasDownloadsPermission = () => browser.permissions.contains({ permissions: ['downloads'] });

  /**
   * Permissions can only be granted from an extension page, after a click there. A small
   * window over the portal keeps the context: it closes itself once the permission is
   * granted, and the import that asked for it carries on.
   * Resolves true when granted, false if the window is closed without granting.
   */
  async function askDownloadsPermission(windowId?: number): Promise<boolean> {
    const width = 460;
    const height = 330;
    let position = {};
    try {
      if (windowId !== undefined) {
        const parent = await browser.windows.get(windowId);
        position = {
          left: Math.round((parent.left ?? 0) + ((parent.width ?? width) - width) / 2),
          top: Math.round((parent.top ?? 0) + 120),
        };
      }
    } catch {}
    const win = await browser.windows.create({ url: browser.runtime.getURL('/permission.html'), type: 'popup', width, height, focused: true, ...position });
    const winId = win?.id;
    return new Promise((resolve) => {
      const done = (granted: boolean) => {
        browser.permissions.onAdded.removeListener(onAdded);
        browser.windows.onRemoved.removeListener(onRemoved);
        clearTimeout(timer);
        resolve(granted);
      };
      const onAdded = async () => {
        if (!(await hasDownloadsPermission())) return;
        enableDownloadListeners();
        done(true);
        // Let the page say "Fatto" for a moment, then close it.
        setTimeout(() => winId !== undefined && browser.windows.remove(winId).catch(() => {}), 1200);
      };
      const onRemoved = (id: number) => id === winId && done(false);
      const timer = setTimeout(() => done(false), 5 * 60_000);
      browser.permissions.onAdded.addListener(onAdded);
      browser.windows.onRemoved.addListener(onRemoved);
    });
  }

  function finish(entry: Armed, result: ImportResult) {
    entry.result = result;
    for (const w of entry.waiters.splice(0)) w(result);
    setTimeout(() => armed.delete(entry.token), 60_000);
  }

  function waitForArmed(token: string): Promise<ImportResult> {
    const entry = armed.get(token);
    if (!entry) return Promise.resolve({ ok: false, error: 'Richiesta scaduta: riprova.', unavailable: false });
    if (entry.result) return Promise.resolve(entry.result);
    return new Promise((resolve) => {
      entry.waiters.push(resolve);
      // No download started: the portal may have opened the document in a tab instead.
      setTimeout(() => {
        if (!entry.result && entry.downloadId === undefined) {
          finish(entry, { ok: false, error: 'Il portale non ha scaricato il file. Se l’ha aperto in una scheda, scaricalo da lì: lo puoi importare con l’importazione dai download.', unavailable: false });
        }
      }, ARM_WINDOW_MS);
    });
  }

  /** The first download that starts after arming belongs to the armed document. */
  function onDownloadCreated(item: { id: number; incognito?: boolean; startTime?: string }) {
    if (item.incognito) return;
    const now = Date.now();
    const entry = [...armed.values()].find((e) => e.downloadId === undefined && !e.result && now - e.at < ARM_WINDOW_MS);
    if (!entry) return;
    entry.downloadId = item.id;
    claimed.set(item.id, entry.token);
  }

  async function importClaimed(entry: Armed, item: { filename: string; mime?: string }) {
    const payload = {
      ...toPathPayload(item as never),
      source: entry.source,
      ...(entry.sourceDocumentId ? { sourceDocumentId: entry.sourceDocumentId } : {}),
      ...(entry.hints ? { hints: entry.hints } : {}),
    };
    try {
      const r = await bridge.request(
        { type: 'import', payload, ...(entry.reimport ? { reimport: true } : {}) },
        {
          onProgress: (stage) => {
            if (entry.tabId !== undefined) void browser.tabs.sendMessage(entry.tabId, { type: 'import-progress', key: entry.token, stage }).catch(() => {});
          },
        },
      );
      if (r.type === 'import') {
        // The user asked to import, not to download: once Salutis has its own copy, the file
        // the portal put in Downloads is a duplicate. Kept if the document is only queued
        // (Salutis will read it from there later) or if anything failed.
        if ((r.outcome === 'imported' || r.outcome === 'duplicate') && entry.downloadId !== undefined) await removeDownload(entry.downloadId);
        finish(entry, { ok: true, outcome: r.outcome });
      }
      else finish(entry, { ok: false, error: r.type === 'error' ? r.message : 'Risposta inattesa', unavailable: r.type === 'error' && r.code === 'receiver-unavailable' });
    } catch (e) {
      finish(entry, { ok: false, error: e instanceof Error ? e.message : 'Errore', unavailable: e instanceof BridgeUnavailableError });
    }
  }

  /** Deletes a download made on the user's behalf, and removes it from Chrome's download list. */
  async function removeDownload(id: number) {
    try {
      await browser.downloads.removeFile(id);
    } catch {}
    try {
      await browser.downloads.erase({ id });
    } catch {}
  }

  const offered = new Map<string, number>(); // notification id → download id

  async function onDownloadChanged(delta: { id: number; state?: { current?: string } }) {
    const token = claimed.get(delta.id);
    if (token) {
      const entry = armed.get(token);
      if (delta.state?.current === 'interrupted' && entry) {
        claimed.delete(delta.id);
        finish(entry, { ok: false, error: 'Il download dal portale non è andato a buon fine.', unavailable: false });
        return;
      }
      if (delta.state?.current !== 'complete' || !entry) return;
      claimed.delete(delta.id);
      const [item] = await browser.downloads.search({ id: delta.id });
      if (!item) return finish(entry, { ok: false, error: 'File scaricato non trovato.', unavailable: false });
      await importClaimed(entry, item);
      return; // never offered again by Universal Import
    }

    if (delta.state?.current !== 'complete') return;
    if (!(await browser.storage.local.get(UNIVERSAL_FLAG))[UNIVERSAL_FLAG]) return;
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

  /** chrome.downloads exists only once the permission is granted. */
  function enableDownloadListeners() {
    if (!browser.downloads) return;
    if (!browser.downloads.onCreated.hasListener(onDownloadCreated)) browser.downloads.onCreated.addListener(onDownloadCreated);
    if (!browser.downloads.onChanged.hasListener(onDownloadChanged)) browser.downloads.onChanged.addListener(onDownloadChanged);
  }
  void hasDownloadsPermission().then((ok) => ok && enableDownloadListeners());
  browser.permissions.onAdded.addListener(() => enableDownloadListeners());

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
