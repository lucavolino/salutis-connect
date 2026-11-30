import { sha256Hex, toBase64, type BytesPayload } from '@salutis-connect/core';
import type { DocumentRef, PortalAdapter } from '@salutis-connect/sdk';
import { BULK_TAG, BUTTON_TAG, createBulkBar, createImportButton, readableFill, type BulkBar, type ImportButton } from '@salutis-connect/ui';

/** What the content script needs from the background (which owns the native bridge). */
export interface BackgroundApi {
  /** onLaunching is called if Salutis was closed and is being started. */
  importDocument(payload: BytesPayload, onLaunching?: () => void, reimport?: boolean): Promise<'imported' | 'duplicate' | 'pending-confirmation' | 'queued'>;
  /** Subset of IDs already imported; null if Salutis is not reachable. */
  status(source: string, ids: string[]): Promise<string[] | null>;
  /**
   * Click mode: arm the extension, run `trigger` (which clicks the portal's own download button),
   * then resolve when the downloaded file has been imported.
   */
  importByClick?(
    request: { source: string; sourceDocumentId?: string; hints?: { title?: string; date?: string }; reimport?: boolean },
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
  /** Pause between documents in "Importa tutti", to go easy on the portal. */
  bulkPauseMs?: number;
}

const ROW_MARK = 'data-salutis-connect';

function fileNameFor(ref: DocumentRef): string {
  const base = (ref.title ?? 'documento').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'documento';
  return `${ref.date ? `${ref.date} ` : ''}${base}.pdf`;
}

export function attachToPortal(options: InjectOptions): { scan(): Promise<number>; stop(): void; importAll(): Promise<void> } {
  const { adapter, api, doc, location } = options;
  const source = adapter.manifest.id;
  const buttons = new Map<Element, { button: ImportButton; ref: DocumentRef }>();

  const hintsFor = (ref: DocumentRef) =>
    ref.title || ref.date ? { ...(ref.title ? { title: ref.title.slice(0, 300) } : {}), ...(ref.date ? { date: ref.date } : {}) } : undefined;

  const onClick = async (ref: DocumentRef, button: ImportButton): Promise<boolean> => {
    // Pressing "Già importato" means "import it again": only identical content is skipped then.
    const ok = await importOne(ref, button, button.state === 'imported');
    refreshBar();
    return ok;
  };

  const importOne = async (ref: DocumentRef, button: ImportButton, reimport = false): Promise<boolean> => {
    button.setState('working');
    const finished = (outcome: string) =>
      outcome === 'queued'
        ? button.setState('queued')
        : reimport && outcome === 'duplicate'
          ? button.setState('imported', 'È identico al documento che hai già in Salutis: nessuna copia in più.')
          : button.setState('imported');
    try {
      if (adapter.manifest.downloadMode === 'click' && api.importByClick) {
        const hints = hintsFor(ref);
        const outcome = await api.importByClick(
          { source, ...(ref.sourceDocumentId ? { sourceDocumentId: ref.sourceDocumentId } : {}), ...(hints ? { hints } : {}), ...(reimport ? { reimport: true } : {}) },
          () => adapter.triggerDownload(ref),
          () => button.setState('launching'),
        );
        finished(outcome);
        return true;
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
      const outcome = await api.importDocument(payload, () => button.setState('launching'), reimport);
      finished(outcome);
      return true;
    } catch (error) {
      const unavailable = error instanceof Error && error.name === 'BridgeUnavailableError';
      button.setState(unavailable ? 'unavailable' : 'error', error instanceof Error ? error.message : undefined);
      return false;
    }
  };

  // ── "Importa tutti": the documents currently on the page (after the portal's filters) ──
  let bar: BulkBar | null = null;
  let running = false;
  let stopRequested = false;
  const DONE_STATES = new Set(['imported', 'queued', 'working', 'launching']);
  const onPage = () => [...buttons.entries()].filter(([row]) => row.isConnected).map(([, v]) => v);
  const toImport = () => onPage().filter(({ button }) => !DONE_STATES.has(button.state));

  /** The summary of the last run stays until the page changes (e.g. another filter). */
  let lastRun: { mode: 'finished'; imported: number; failed: number; remaining: number } | null = null;

  function refreshBar() {
    if (!bar || running) return;
    const remaining = toImport().length;
    if (lastRun && lastRun.remaining === remaining) return bar.setState(lastRun);
    lastRun = null;
    bar.setState({ mode: 'idle', remaining });
  }

  function ensureBar(refs: DocumentRef[]) {
    const first = refs[0];
    if (!first) return;
    const list = first.row.parentElement;
    if (!list) return;
    if (bar?.element.isConnected && bar.element.nextElementSibling === list) return;
    bar?.element.remove();
    lastRun = null;
    bar = createBulkBar(doc, { onStart: () => void importAll(), onStop: () => (stopRequested = true) });
    const selectors = adapter.manifest.selectors;
    const model = selectors?.styleLike ? first.row.querySelector(selectors.styleLike) : null;
    if (model && doc.defaultView) {
      const cs = doc.defaultView.getComputedStyle(model);
      bar.matchButton(readableFill(cs.borderTopColor) ?? readableFill(cs.color), cs.borderRadius || null);
    }
    list.insertAdjacentElement('beforebegin', bar.element);
  }

  async function importAll() {
    if (running) return;
    const items = toImport();
    if (items.length === 0) return refreshBar();
    running = true;
    stopRequested = false;
    let imported = 0;
    let failed = 0;
    for (const [i, { ref, button }] of items.entries()) {
      if (stopRequested) break;
      bar?.setState({ mode: 'running', done: i, total: items.length });
      if (DONE_STATES.has(button.state)) continue; // imported by hand meanwhile
      if (await importOne(ref, button)) imported++;
      else failed++;
      // A failed bridge stops the run: the next ones would fail the same way.
      if (button.state === 'unavailable') break;
      if (i < items.length - 1 && !stopRequested) await new Promise((r) => setTimeout(r, options.bulkPauseMs ?? 800));
    }
    running = false;
    lastRun = { mode: 'finished', imported, failed, remaining: toImport().length };
    bar?.setState(lastRun);
  }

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
    ensureBar(refs);
    const ids = fresh.map((r) => r.sourceDocumentId).filter((id): id is string => Boolean(id));
    if (ids.length) {
      const imported = await api.status(source, ids).catch(() => null);
      if (imported) {
        const set = new Set(imported);
        for (const ref of fresh) if (ref.sourceDocumentId && set.has(ref.sourceDocumentId)) buttons.get(ref.row)?.button.setState('imported');
      }
    }
    refreshBar();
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
    const ours = mutations.every((m) => [...m.addedNodes, ...m.removedNodes].every((n) => [BUTTON_TAG, BULK_TAG].includes((n as Element).tagName?.toLowerCase())));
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
    importAll,
    stop() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(settle);
    },
  };
}
