import { sha256Hex, toBase64, type BytesPayload } from '@salutis-connect/core';
import type { DocumentRef, PortalAdapter } from '@salutis-connect/sdk';
import { BUTTON_TAG, createImportButton, type ImportButton } from '@salutis-connect/ui';

/** What the content script needs from the background (which owns the native bridge). */
export interface BackgroundApi {
  /** onLaunching is called if Salutis was closed and is being started. */
  importDocument(payload: BytesPayload, onLaunching?: () => void): Promise<'imported' | 'duplicate' | 'pending-confirmation' | 'queued'>;
  /** Subset of IDs already imported; null if Salutis is not reachable. */
  status(source: string, ids: string[]): Promise<string[] | null>;
  /**
   * Click mode: arm the extension, run `trigger` (which clicks the portal's own download button),
   * then resolve when the downloaded file has been imported.
   */
  importByClick?(
    request: { source: string; sourceDocumentId?: string; hints?: { title?: string; date?: string } },
    trigger: () => void,
    onLaunching?: () => void,
  ): Promise<'imported' | 'duplicate' | 'pending-confirmation' | 'queued'>;
}

export interface InjectOptions {
  adapter: PortalAdapter;
  api: BackgroundApi;
  doc: Document;
  location: Location | URL;
  /** Called when the portal is recognised but no document rows are found after the page settles. */
  onNoDocuments?(): void;
  debounceMs?: number;
}

const ROW_MARK = 'data-salutis-connect';

function fileNameFor(ref: DocumentRef): string {
  const base = (ref.title ?? 'documento').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'documento';
  return `${ref.date ? `${ref.date} ` : ''}${base}.pdf`;
}

export function attachToPortal(options: InjectOptions): { scan(): Promise<number>; stop(): void } {
  const { adapter, api, doc, location } = options;
  const source = adapter.manifest.id;
  const buttons = new Map<Element, { button: ImportButton; ref: DocumentRef }>();

  const hintsFor = (ref: DocumentRef) =>
    ref.title || ref.date ? { ...(ref.title ? { title: ref.title.slice(0, 300) } : {}), ...(ref.date ? { date: ref.date } : {}) } : undefined;

  const onClick = async (ref: DocumentRef, button: ImportButton) => {
    button.setState('working');
    try {
      if (adapter.manifest.downloadMode === 'click' && api.importByClick) {
        const hints = hintsFor(ref);
        const outcome = await api.importByClick(
          { source, ...(ref.sourceDocumentId ? { sourceDocumentId: ref.sourceDocumentId } : {}), ...(hints ? { hints } : {}) },
          () => adapter.triggerDownload(ref),
          () => button.setState('launching'),
        );
        button.setState(outcome === 'queued' ? 'queued' : 'imported');
        return;
      }
      const bytes = await adapter.fetchDocument(ref, location);
      const payload: BytesPayload = {
        kind: 'bytes',
        source,
        fileName: fileNameFor(ref),
        mimeType: 'application/pdf',
        sha256: await sha256Hex(bytes),
        dataBase64: toBase64(bytes),
        ...(ref.sourceDocumentId ? { sourceDocumentId: ref.sourceDocumentId } : {}),
        ...(ref.title || ref.date ? { hints: { ...(ref.title ? { title: ref.title.slice(0, 300) } : {}), ...(ref.date ? { date: ref.date } : {}) } } : {}),
      };
      const outcome = await api.importDocument(payload, () => button.setState('launching'));
      button.setState(outcome === 'queued' ? 'queued' : 'imported');
    } catch (error) {
      const unavailable = error instanceof Error && error.name === 'BridgeUnavailableError';
      button.setState(unavailable ? 'unavailable' : 'error', error instanceof Error ? error.message : undefined);
    }
  };

  const scanOnce = async (): Promise<number> => {
    const refs = adapter.listDocuments(doc);
    const fresh: DocumentRef[] = [];
    for (const ref of refs) {
      // Skip only if our button is really there: a framework (React on the FSE Lazio) may redraw a
      // card and drop it, and then it must come back.
      if (ref.row.querySelector(BUTTON_TAG)) continue;
      ref.row.setAttribute(ROW_MARK, '');
      const button = createImportButton(doc, () => void onClick(ref, button));
      const selectors = adapter.manifest.selectors;
      const before = selectors?.insertBefore ? ref.row.querySelector(selectors.insertBefore) : null;
      if (before) {
        button.element.dataset.placement = 'before';
        // Inline, so the portal's own rules on its layout (e.g. margin resets on the footer's
        // children, space-between) cannot push the button away from the element it belongs next to.
        button.element.style.setProperty('margin-inline-start', 'auto', 'important');
        before.insertAdjacentElement('beforebegin', button.element);
        // 12 px from the element it sits next to, counting the container's own gap.
        const parent = before.parentElement;
        const gap = parent ? parseFloat(getComputedStyle(parent).columnGap) || 0 : 0;
        button.element.style.setProperty('margin-inline-end', `${Math.max(0, 12 - gap)}px`, 'important');
      } else {
        ref.download.insertAdjacentElement('afterend', button.element);
      }
      const model = selectors?.styleLike ? ref.row.querySelector(selectors.styleLike) : null;
      if (model) button.styleLike(model);
      buttons.set(ref.row, { button, ref });
      fresh.push(ref);
    }
    const ids = fresh.map((r) => r.sourceDocumentId).filter((id): id is string => Boolean(id));
    if (ids.length) {
      const imported = await api.status(source, ids).catch(() => null);
      if (imported) {
        const set = new Set(imported);
        for (const ref of fresh) if (ref.sourceDocumentId && set.has(ref.sourceDocumentId)) buttons.get(ref.row)?.button.setState('imported');
      }
    }
    return refs.length;
  };

  // Scans run one at a time, so a mutation-triggered scan never races the status query of the previous one.
  let queue: Promise<number> = Promise.resolve(0);
  const scan = (): Promise<number> => (queue = queue.then(scanOnce, scanOnce));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let everFound = false;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const found = await scan();
      if (found > 0) everFound = true;
    }, options.debounceMs ?? 250);
  };

  // Portals load lists dynamically: watch for changes, but ignore our own insertions.
  const observer = new MutationObserver((mutations) => {
    const ours = mutations.every((m) => [...m.addedNodes].every((n) => (n as Element).tagName?.toLowerCase() === BUTTON_TAG));
    if (!ours) schedule();
  });
  observer.observe(doc.body, { childList: true, subtree: true });

  void scan().then((found) => {
    if (found > 0) everFound = true;
  });
  // Graceful degradation: if nothing shows up after the page settles, the connector likely needs updating.
  // Only where documents are expected: on a whole-site connector, the home page has none and that's fine.
  const settle = setTimeout(() => {
    if (!everFound && adapter.expectsDocuments(location)) options.onNoDocuments?.();
  }, 8000);

  return {
    scan,
    stop() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(settle);
    },
  };
}
