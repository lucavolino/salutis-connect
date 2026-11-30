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

  /** Takes the file at `href` if we are armed and it is the portal's own (blob: or same origin). */
  function capture(href: string, name: string): boolean {
    if (!armed || Date.now() > armed.until) return false;
    let url: URL;
    try {
      url = new URL(href, location.href);
    } catch {
      return false;
    }
    if (url.protocol !== 'blob:' && url.origin !== location.origin) return false;
    const { nonce } = armed;
    armed = null;
    fetch(url.href, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const buffer = await response.arrayBuffer();
        window.postMessage({ [TAG]: 'captured', nonce, name, buffer }, location.origin, [buffer]);
      })
      .catch(() => window.postMessage({ [TAG]: 'capture-failed', nonce }, location.origin));
    return true;
  }

  const isSaveLink = (a: HTMLAnchorElement) => a.hasAttribute('download') || a.href.startsWith('blob:');

  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (isSaveLink(this) && capture(this.href, this.download)) return;
    return originalClick.call(this);
  };

  // Libraries such as FileSaver dispatch a synthetic click instead of calling click().
  const originalDispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (this: EventTarget, event: Event) {
    if (event.type === 'click' && this instanceof HTMLAnchorElement && isSaveLink(this) && capture(this.href, this.download)) return false;
    return originalDispatch.call(this, event);
  };

  const originalOpen = window.open;
  window.open = function (this: Window, ...args: Parameters<typeof window.open>) {
    const [target] = args;
    if (target && capture(String(target), '')) return null;
    return originalOpen.apply(this, args);
  } as typeof window.open;
});
