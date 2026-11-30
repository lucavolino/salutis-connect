import { cssVariables, dark, light } from './tokens.js';

/**
 * The "Importa tutti in Salutis" bar shown above a portal's document list.
 * It only displays and reports clicks; the import loop lives in the extension.
 */
export type BulkState =
  | { mode: 'idle'; remaining: number }
  | { mode: 'running'; done: number; total: number }
  | { mode: 'finished'; imported: number; failed: number; remaining: number };

export const BULK_TAG = 'salutis-bulk-bar';

const SYMBOL =
  '<svg aria-hidden="true" viewBox="34 30 192 192" width="22" height="22"><path fill="currentColor" fill-rule="evenodd" transform="rotate(-36 128 128)" d="M103.42 100.94C118.52 119.59 134.37 117.07 149.47 98.42A47 47 0 1 1 149.47 157.58C134.37 138.93 118.52 136.41 103.42 155.06A43 43 0 1 1 103.42 100.94ZM166 128a20 20 0 1 0 40 0a20 20 0 1 0 -40 0Z"/></svg>';

const STYLE = `
:host { all: initial; display: block; margin: 0 0 16px; ${cssVariables(light)} }
@media (prefers-color-scheme: dark) { :host { ${cssVariables(dark)} } }
.bar {
  display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
  padding: 12px 16px; border-radius: 8px;
  background: var(--halo-color-surface-default); border: 1px solid var(--halo-color-border-default);
  font-family: var(--halo-font-family-ui); color: var(--halo-color-text-primary);
}
.symbol { color: var(--halo-color-action-primary); display: inline-flex; }
.text { flex: 1; min-width: 200px; font-size: 14px; line-height: 1.4; }
.text small { display: block; color: var(--halo-color-text-secondary); font-size: 12.5px; }
progress { width: 160px; height: 6px; accent-color: var(--halo-color-action-primary); }
button {
  font: 600 14px/1 var(--halo-font-family-ui); padding: 10px 16px; border-radius: var(--sc-radius, 999px);
  border: 1px solid transparent; background: var(--sc-fill, var(--halo-color-action-primary));
  color: var(--halo-color-text-on-action); white-space: nowrap; cursor: pointer;
}
button.secondary { background: var(--halo-color-surface-default); color: var(--halo-color-text-primary); border-color: var(--halo-color-border-default); }
button:hover { filter: brightness(0.94); }
button:focus-visible { outline: 2px solid var(--halo-color-focus-outline); outline-offset: 2px; }
[hidden] { display: none !important; }
`;

export interface BulkBar {
  readonly element: HTMLElement;
  setState(state: BulkState): void;
  /** Same fill and corner radius as the row buttons, when they copy a portal button. */
  matchButton(fill: string | null, radius: string | null): void;
}

export function createBulkBar(doc: Document, handlers: { onStart: () => void; onStop: () => void }): BulkBar {
  const host = doc.createElement(BULK_TAG);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${STYLE}</style>
    <div class="bar" role="region" aria-label="Salutis Connect">
      <span class="symbol">${SYMBOL}</span>
      <div class="text" aria-live="polite"><span class="main"></span><small class="sub"></small></div>
      <progress max="1" value="0" hidden></progress>
      <button type="button" class="start"></button>
      <button type="button" class="stop secondary" hidden>Interrompi</button>
    </div>`;
  const $ = <T extends Element>(s: string) => shadow.querySelector(s) as unknown as T;
  const main = $<HTMLElement>('.main');
  const sub = $<HTMLElement>('.sub');
  const progress = $<HTMLProgressElement>('progress');
  const start = $<HTMLButtonElement>('.start');
  const stop = $<HTMLButtonElement>('.stop');
  start.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handlers.onStart();
  });
  stop.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handlers.onStop();
  });

  const docs = (n: number) => (n === 1 ? '1 documento' : `${n} documenti`);

  function setState(state: BulkState) {
    host.dataset.mode = state.mode;
    progress.hidden = state.mode !== 'running';
    stop.hidden = state.mode !== 'running';
    if (state.mode === 'running') {
      main.textContent = `Importazione in Salutis: ${state.done} di ${state.total}`;
      sub.textContent = 'Puoi continuare a usare il portale. I documenti arrivano nella coda di Salutis.';
      progress.max = state.total;
      progress.value = state.done;
      start.hidden = true;
      return;
    }
    const remaining = state.remaining;
    if (state.mode === 'finished') {
      main.textContent = `Importati ${docs(state.imported)}${state.failed ? `, ${state.failed} non importati` : ''}.`;
      sub.textContent = remaining > 0 ? `${docs(remaining)} di questa pagina non ${remaining === 1 ? 'è' : 'sono'} ancora in Salutis.` : 'Li trovi in Salutis, nella coda delle importazioni e in Documenti.';
    } else {
      main.textContent = remaining > 0 ? `${docs(remaining)} di questa pagina non ${remaining === 1 ? 'è' : 'sono'} ancora in Salutis.` : 'Tutti i documenti di questa pagina sono in Salutis.';
      sub.textContent = remaining > 0 ? 'Vale per i documenti che vedi: se hai filtrato, solo quelli filtrati.' : '';
    }
    start.hidden = remaining === 0;
    start.textContent = remaining === 1 ? 'Importa in Salutis' : `Importa tutti in Salutis (${remaining})`;
  }

  setState({ mode: 'idle', remaining: 0 });
  return {
    element: host,
    setState,
    matchButton(fill, radius) {
      if (fill) host.style.setProperty('--sc-fill', fill);
      if (radius) host.style.setProperty('--sc-radius', radius);
    },
  };
}
