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
/** The Salutis Connect symbol, so the button is recognisable whatever shape it copies. */
const SYMBOL = '<svg aria-hidden="true" viewBox="34 30 192 192" width="16" height="16"><path fill="currentColor" fill-rule="evenodd" transform="rotate(-36 128 128)" d="M103.42 100.94C118.52 119.59 134.37 117.07 149.47 98.42A47 47 0 1 1 149.47 157.58C134.37 138.93 118.52 136.41 103.42 155.06A43 43 0 1 1 103.42 100.94ZM166 128a20 20 0 1 0 40 0a20 20 0 1 0 -40 0Z"/></svg>';

/*
 * Styles live in a shadow root so the portal's CSS cannot restyle the button and
 * ours cannot leak into the portal. Colors are Halo tokens; the primary action
 * passes WCAG AA (white on #1E7DA9, 4.60:1) on any portal background because the
 * button carries its own background.
 */
const STYLE = `
:host { all: initial; display: inline-block; margin-inline-start: 8px; vertical-align: middle; ${cssVariables(light)} }
:host([data-placement="before"]) { margin-inline: auto 12px; }
@media (prefers-color-scheme: dark) { :host { ${cssVariables(dark)} } }
button {
  font-family: var(--sc-font, var(--halo-font-family-ui));
  font-size: var(--sc-size, 13px);
  font-weight: var(--sc-weight, 600);
  letter-spacing: var(--sc-tracking, normal);
  line-height: 1;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  box-sizing: border-box;
  min-height: var(--sc-height, auto);
  padding: var(--sc-padding, 8px 12px);
  border-radius: var(--sc-radius, 999px);
  border: var(--sc-border-width, 1px) solid var(--sc-fill, var(--halo-color-action-primary));
  background: var(--sc-fill, var(--halo-color-action-primary)); color: var(--halo-color-text-on-action);
  white-space: nowrap;
}
button:not(:disabled) { cursor: pointer; }
button:hover:not(:disabled) { filter: brightness(0.92); }
button:focus-visible { outline: 2px solid var(--halo-color-focus-outline); outline-offset: 2px; }
button:disabled { opacity: 1; }
:host([data-state="working"]) button, :host([data-state="launching"]) button { opacity: .75; }
:host([data-state="queued"]) button {
  background: var(--halo-color-surface-default); color: var(--halo-color-text-primary);
  border-color: var(--halo-color-border-default);
}
:host([data-state="imported"]) button {
  background: var(--halo-color-feedback-success-bg); color: var(--halo-color-feedback-success-text);
  border-color: var(--halo-color-feedback-success-bg);
}
/* Already imported, still clickable: on hover or keyboard focus it offers to import again. */
.alt { display: none; }
.alt::after { content: attr(data-label); }
:host([data-state="imported"]) button:hover .main-label,
:host([data-state="imported"]) button:focus-visible .main-label { display: none; }
:host([data-state="imported"]) button:hover .alt,
:host([data-state="imported"]) button:focus-visible .alt { display: inline; }
:host([data-state="imported"]) button:hover { filter: none; background: var(--sc-fill, var(--halo-color-action-primary)); color: var(--halo-color-text-on-action); border-color: var(--sc-fill, var(--halo-color-action-primary)); }
:host([data-state="error"]) button, :host([data-state="unavailable"]) button {
  background: var(--halo-color-surface-default); color: var(--halo-color-text-danger);
  border-color: var(--halo-color-border-default);
}
`;

export interface ImportButton {
  readonly element: HTMLElement;
  setState(state: ButtonState, detail?: string): void;
  readonly state: ButtonState;
  /** Copies the shape of a portal element (height, radius, padding, font), filled with its colour. */
  styleLike(element: Element): void;
}

function luminance(rgb: string): number | null {
  const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
  const c = [m[1], m[2], m[3]].map((v) => {
    const x = Number(v) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** The portal's accent colour, if white text on it is readable (WCAG AA); otherwise null and Halo blue is used. */
export function readableFill(color: string): string | null {
  const l = luminance(color);
  return l !== null && 1.05 / (l + 0.05) >= 4.5 ? color : null;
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
    button.disabled = current === 'working' || current === 'launching' || current === 'queued';
    button.innerHTML = current === 'imported' ? `${CHECK}<span class="main-label"></span><span class="alt"></span>` : `${SYMBOL}<span class="main-label"></span>`;
    button.querySelector('.main-label')!.textContent = LABELS[current];
    if (current === 'imported') {
      (button.querySelector('.alt') as HTMLElement).dataset.label = 'Importa di nuovo';
      button.setAttribute('aria-label', 'Già importato. Premi per importarlo di nuovo');
    } else {
      button.removeAttribute('aria-label');
    }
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
    styleLike(element) {
      const view = element.ownerDocument.defaultView;
      if (!view) return;
      const cs = view.getComputedStyle(element);
      const vars: Record<string, string> = {
        '--sc-font': cs.fontFamily,
        '--sc-size': cs.fontSize,
        '--sc-weight': cs.fontWeight,
        '--sc-tracking': cs.letterSpacing,
        '--sc-radius': cs.borderRadius,
        '--sc-border-width': cs.borderTopWidth,
        '--sc-padding': `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
      };
      const height = (element as HTMLElement).getBoundingClientRect?.().height;
      if (height) vars['--sc-height'] = `${Math.round(height)}px`;
      const fill = readableFill(cs.borderTopColor) ?? readableFill(cs.color);
      if (fill) vars['--sc-fill'] = fill;
      for (const [k, v] of Object.entries(vars)) if (v) host.style.setProperty(k, v);
    },
  };
}
