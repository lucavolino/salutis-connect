import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConnectorManifest } from '@salutis-connect/sdk';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every connector.json shipped in the repository (synthetic test fixtures excluded). */
export function connectorFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name === 'connector.json') out.push(full);
    }
  };
  walk(path.join(repoRoot, 'connectors'));
  return out.sort();
}

export function loadConnectors() {
  return connectorFiles().map((file) => ({
    file: path.relative(repoRoot, file),
    manifest: ConnectorManifest.parse(JSON.parse(fs.readFileSync(file, 'utf8'))),
  }));
}

const STATUS_LABEL = { planned: 'Planned', experimental: 'Experimental', beta: 'Beta', stable: 'Stable', broken: 'Needs update' } as const;

/** Markdown table for the README and the website, generated from the manifests: one source of truth. */
export function compatibilityTable(): string {
  const rows = loadConnectors().map(({ manifest: m }) => `| ${m.name} | ${m.kind === 'portal' ? 'Portal' : 'Folder'} | ${STATUS_LABEL[m.status]} | ${m.lastVerified ?? '—'} |`);
  return ['| Connector | Type | Status | Last verified |', '|---|---|---|---|', ...rows].join('\n');
}

export const TABLE_START = '<!-- compat-table:start -->';
export const TABLE_END = '<!-- compat-table:end -->';

export function updateReadme(readme: string): string {
  const start = readme.indexOf(TABLE_START);
  const end = readme.indexOf(TABLE_END);
  if (start < 0 || end < 0) throw new Error('README is missing the compat-table markers');
  return `${readme.slice(0, start + TABLE_START.length)}\n${compatibilityTable()}\n${readme.slice(end)}`;
}
