/**
 * Compatibility report: a reduced skeleton of a portal page that lets a
 * developer write selectors without ever seeing the user's data.
 *
 * Built by ALLOWLIST. Nothing is copied unless a rule below says so; there is
 * no "copy, then anonymise" step that could miss something.
 *
 * Any change to the allowlists below requires review by a security maintainer
 * (see CODEOWNERS).
 */

export const REPORT_FORMAT_VERSION = 1;

/** Elements whose structure is exported. Anything else is dropped with its subtree, except containers listed in TRANSPARENT. */
const ELEMENTS = new Set([
  'html', 'body', 'main', 'header', 'footer', 'nav', 'section', 'article', 'aside', 'div', 'span',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'button', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'label', 'img', 'svg', 'i', 'em', 'strong', 'small',
]);

/** Dropped entirely, subtree included: they hold data or code, never layout we need. */
const DROPPED = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'form', 'input', 'select', 'textarea', 'option', 'meta', 'link', 'head', 'title', 'canvas', 'video', 'audio']);

/** Attributes copied as-is (values are tokenised identifiers, not user data). */
const ATTRIBUTES_VERBATIM = new Set(['class', 'role', 'type']);

/** Attributes whose presence is kept but whose value is replaced. */
const ATTRIBUTES_PRESENCE = new Set(['id', 'href', 'download', 'aria-label', 'title', 'target', 'disabled', 'onclick']);

/** Interface labels that may appear verbatim: they identify buttons, they describe no one. */
const UI_VOCABULARY = new Set(
  [
    'scarica', 'scarica pdf', 'download', 'visualizza', 'apri', 'stampa', 'dettaglio', 'dettagli', 'documenti',
    'documenti sanitari', 'referti', 'referto', 'data', 'tipo', 'tipologia', 'descrizione', 'azioni', 'cerca', 'filtra',
    'avanti', 'indietro', 'successiva', 'precedente', 'pagina', 'esci', 'view', 'open', 'print', 'next', 'previous',
  ].map((s) => s.toLowerCase()),
);

const CLASS_TOKEN = /^[A-Za-z_-][A-Za-z0-9_-]{0,63}$/;
/**
 * Class tokens that look like they embed data are masked: three or more digits
 * anywhere (IDs, dates, fiscal codes), or a long all-caps segment (codes).
 */
function suspicious(token: string): boolean {
  if ((token.match(/\d/g)?.length ?? 0) >= 3) return true;
  return token.split(/[-_]/).some((seg) => seg.length >= 8 && /^[A-Z0-9]+$/.test(seg));
}

export interface ReportNode {
  tag: string;
  attrs?: Record<string, string>;
  /** Placeholder like `[text 18]`, or a UI label from the closed vocabulary. */
  text?: string;
  children?: ReportNode[];
}

export interface CompatibilityReport {
  format: typeof REPORT_FORMAT_VERSION;
  generatedAt: string;
  /** Host only; path, query and fragment are never included. */
  host: string;
  /** Optional: the connector the user thinks this portal belongs to. */
  region?: string;
  tree: ReportNode;
  stats: { elements: number; dropped: number; textNodes: number };
}

function sanitizeClass(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (CLASS_TOKEN.test(t) && !suspicious(t) ? t : '[masked]'))
    .slice(0, 12)
    .join(' ');
}

/** Keeps only the shape of a URL: same-origin vs external, and the path depth with segments masked. */
function sanitizeHref(value: string): string {
  const v = value.trim();
  if (v.startsWith('javascript:')) return 'javascript:[masked]';
  if (v.startsWith('#')) return '#[masked]';
  if (v.startsWith('mailto:') || v.startsWith('tel:')) return '[masked]';
  try {
    const url = new URL(v, 'https://same-origin.invalid');
    const origin = url.host === 'same-origin.invalid' ? '' : 'https://[external]';
    const segments = url.pathname.split('/').filter(Boolean);
    const last = segments.at(-1) ?? '';
    const ext = last.match(/\.(pdf|html?|jsp|aspx?|php|do)$/i)?.[0].toLowerCase() ?? '';
    return `${origin}/${segments.map(() => '[seg]').join('/')}${ext}`;
  } catch {
    return '[masked]';
  }
}

function textPlaceholder(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return UI_VOCABULARY.has(t.toLowerCase()) ? t : `[text ${t.length}]`;
}

export interface BuildReportOptions {
  /** Hard cap to keep reports reviewable by a person. */
  maxElements?: number;
  region?: string;
  now?: Date;
}

export function buildCompatibilityReport(root: Element, location: { host: string }, options: BuildReportOptions = {}): CompatibilityReport {
  const maxElements = options.maxElements ?? 2000;
  const stats = { elements: 0, dropped: 0, textNodes: 0 };

  const visit = (el: Element): ReportNode | null => {
    const tag = el.tagName.toLowerCase();
    if (DROPPED.has(tag) || !ELEMENTS.has(tag) || stats.elements >= maxElements) {
      stats.dropped++;
      return null;
    }
    stats.elements++;
    const node: ReportNode = { tag };

    const attrs: Record<string, string> = {};
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name === 'class') {
        const c = sanitizeClass(attr.value);
        if (c) attrs.class = c;
      } else if (ATTRIBUTES_VERBATIM.has(name)) {
        if (/^[a-z-]{1,32}$/.test(attr.value)) attrs[name] = attr.value;
      } else if (name === 'href') {
        attrs.href = sanitizeHref(attr.value);
      } else if (ATTRIBUTES_PRESENCE.has(name)) {
        attrs[name] = '[present]';
      } else if (name.startsWith('data-')) {
        attrs[name] = '[present]'; // name kept: it tells which attribute holds the document ID
      }
      // Everything else (src, value, style, other on* handlers, aria-* with text…) is not copied.
    }
    if (Object.keys(attrs).length) node.attrs = attrs;

    const children: ReportNode[] = [];
    const texts: string[] = [];
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 1) {
        const c = visit(child as Element);
        if (c) children.push(c);
      } else if (child.nodeType === 3) {
        const p = textPlaceholder(child.textContent ?? '');
        if (p) {
          texts.push(p);
          stats.textNodes++;
        }
      }
    }
    if (texts.length) node.text = texts.join(' ');
    if (children.length) node.children = children;
    return node;
  };

  const tree = visit(root) ?? { tag: root.tagName.toLowerCase() };
  return {
    format: REPORT_FORMAT_VERSION,
    generatedAt: (options.now ?? new Date()).toISOString(),
    host: location.host,
    ...(options.region ? { region: options.region } : {}),
    tree,
    stats,
  };
}
