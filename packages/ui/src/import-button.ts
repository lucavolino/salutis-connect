import { cssVariables, dark, light } from './tokens.js';

export type ButtonState = 'idle' | 'working' | 'launching' | 'imported' | 'queued' | 'error' | 'unavailable';

const LABELS: Record<ButtonState, string> = {
  idle: 'Importa in Salutis',
  working: 'Importazione…',
  launching: 'Apertura di Salutis…',
  imported: 'Già importato',
  queued: 'In coda per Salutis',
  error: 'Riprova',
  unavailable: 'Apri Salutis per importare',
};

const CHECK = '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/*
 * Styles live in a shadow root so the portal's CSS cannot restyle the button and
 * ours cannot leak into the portal. Colors are Halo tokens; the primary action
 * passes WCAG AA (white on #1E7DA9, 4.60:1) on any portal background because the
 * button carries its own background.
 */
const STYLE = `
:host { all: initial; display: inline-block; margin-inline-start: 8px; vertical-align: middle; ${cssVariables(light)} }
@media (prefers-color-scheme: dark) { :host { ${cssVariables(dark)} } }
button {
  font: 600 13px/1 var(--halo-font-family-ui);
  display: inline-flex; align-items: center; gap: 6px;
  padding: 8px 12px; border-radius: 999px; border: 1px solid transparent;
  background: var(--halo-color-action-primary); color: var(--halo-color-text-on-action);
}
button:hover:not(:disabled) { background: var(--halo-color-action-primary-hover); }
button:focus-visible { outline: 2px solid var(--halo-color-focus-outline); outline-offset: 2px; }
button:disabled { opacity: 1; }
:host([data-state="working"]) button, :host([data-state="launching"]) button { opacity: .75; }
:host([data-state="queued"]) button {
  background: var(--halo-color-surface-default); color: var(--halo-color-text-primary);
  border-color: var(--halo-color-border-default);
}
:host([data-state="imported"]) button {
  background: var(--halo-color-feedback-success-bg); color: var(--halo-color-feedback-success-text);
}
:host([data-state="error"]) button, :host([data-state="unavailable"]) button {
  background: var(--halo-color-surface-default); color: var(--halo-color-text-danger);
  border-color: var(--halo-color-border-default);
}
`;

export interface ImportButton {
  readonly element: HTMLElement;
  setState(state: ButtonState, detail?: string): void;
  readonly state: ButtonState;
}

/** Marks elements we inserted, so re-scans after DOM changes never add a second button. */
export const BUTTON_TAG = 'salutis-import-button';

export function createImportButton(doc: Document, onClick: () => void): ImportButton {
  const host = doc.createElement(BUTTON_TAG);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = STYLE;
  const button = doc.createElement('button');
  button.type = 'button';
  shadow.append(style, button);

  let current: ButtonState = 'idle';
  const render = (detail?: string) => {
    host.dataset.state = current;
    button.disabled = current === 'working' || current === 'launching' || current === 'imported' || current === 'queued';
    button.innerHTML = current === 'imported' ? `${CHECK}<span></span>` : '<span></span>';
    button.querySelector('span')!.textContent = LABELS[current];
    if (current === 'queued' && !detail) detail = 'Salutis era chiuso: il documento è salvato su questo computer e arriverà in Salutis alla prossima apertura.';
    if (detail) button.title = detail;
    else button.removeAttribute('title');
    button.setAttribute('aria-live', 'polite');
  };
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation(); // the portal's row click handlers must not fire
    if (!button.disabled) onClick();
  });
  render();

  return {
    element: host,
    get state() {
      return current;
    },
    setState(state, detail) {
      current = state;
      render(detail);
    },
  };
}
