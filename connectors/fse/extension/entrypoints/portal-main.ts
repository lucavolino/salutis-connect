/**
 * Runs in the portal's own page context (MAIN world), only on portals whose
 * connector downloads through the portal's JavaScript (downloadMode 'click').
 *
 * When the user presses "Importa in Salutis", the extension presses the portal's
 * "Scarica". The portal prepares the file and saves it the usual way: a temporary
 * link (blob: or same-origin) that it clicks, or window.open. For a few seconds
 * after our click only, this script takes that file instead of letting it become
 * a download, and hands the bytes to the extension. No download, no copy in the
 * Downloads folder, no "multiple downloads" prompt.
 *
 * It reads nothing else: no cookies, no tokens, no portal API. Outside the armed
 * window, and for any other link, everything behaves exactly as before.
 */
export default defineUnlistedScript(() => {
  const TAG = '__salutisConnect';
  let armed: { nonce: string; until: number } | null = null;

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.[TAG] !== 'arm') return;
    armed = { nonce: String(event.data.nonce), until: Date.now() + Math.min(Number(event.data.ms) || 0, 10_000) };
  });

  // Files the portal builds in the page (URL.createObjectURL) while we are armed. They are read
  // straight from the Blob: portals often forbid connecting to blob: in their security policy
  // (FSE Lazio: connect-src 'self' https:), so fetch() would be refused.
  const blobs = new Map<string, Blob>();
  const originalCreate = URL.createObjectURL;
  URL.createObjectURL = function (obj: Blob | MediaSource) {
    const url = originalCreate.call(URL, obj);
    if (obj instanceof Blob && armed && Date.now() <= armed.until) {
      blobs.set(url, obj);
      setTimeout(() => blobs.delete(url), 30_000);
    }
    return url;
  };

  /** Bytes of a data: URL, decoded here (the policy usually forbids fetching data: too). */
  function dataUrlBlob(href: string): Blob | null {
    const m = href.match(/^data:([^,]*?)(;base64)?,(.*)$/s);
    if (!m) return null;
    const body = m[3] ?? '';
    const text = m[2] ? atob(body) : decodeURIComponent(body);
    return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))]);
  }

  /**
   * Takes the file at `href` if we are armed and we can surely read it: a Blob the portal made,
   * a data: URL, or a same-origin address (allowed by any policy). Anything else is left to the
   * portal, so it becomes a normal download and the extension follows it from there.
   * `fallback` lets the original save happen if reading fails after all.
   */
  function capture(href: string, name: string, fallback: () => void): boolean {
    if (!armed || Date.now() > armed.until) return false;
    let url: URL;
    try {
      url = new URL(href, location.href);
    } catch {
      return false;
    }
    let read: Promise<ArrayBuffer>;
    if (url.protocol === 'blob:') {
      const blob = blobs.get(url.href);
      if (!blob) return false;
      read = blob.arrayBuffer();
    } else if (url.protocol === 'data:') {
      const blob = dataUrlBlob(url.href);
      if (!blob) return false;
      read = blob.arrayBuffer();
    } else if (url.origin === location.origin) {
      read = fetch(url.href, { credentials: 'include' }).then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.arrayBuffer();
      });
    } else {
      return false;
    }
    const { nonce } = armed;
    armed = null;
    read
      .then((buffer) => window.postMessage({ [TAG]: 'captured', nonce, name, buffer }, location.origin, [buffer]))
      .catch(() => {
        // Let the portal save it as it would have: the extension follows the download instead.
        window.postMessage({ [TAG]: 'capture-failed', nonce }, location.origin);
        try {
          fallback();
        } catch {}
      });
    return true;
  }

  const isSaveLink = (a: HTMLAnchorElement) => a.hasAttribute('download') || a.href.startsWith('blob:') || a.href.startsWith('data:');

  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (isSaveLink(this) && capture(this.href, this.download, () => originalClick.call(this))) return;
    return originalClick.call(this);
  };

  // Libraries such as FileSaver dispatch a synthetic click instead of calling click().
  const originalDispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (this: EventTarget, event: Event) {
    if (event.type === 'click' && this instanceof HTMLAnchorElement && isSaveLink(this) && capture(this.href, this.download, () => originalDispatch.call(this, event))) return false;
    return originalDispatch.call(this, event);
  };

  const originalOpen = window.open;
  window.open = function (this: Window, ...args: Parameters<typeof window.open>) {
    const [target] = args;
    if (target && capture(String(target), '', () => originalOpen.apply(this, args))) return null;
    return originalOpen.apply(this, args);
  } as typeof window.open;
});
