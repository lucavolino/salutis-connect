import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { connectorFiles, loadConnectors, repoRoot, updateReadme } from './connectors.js';

describe('connector manifests', () => {
  it('are all valid', () => {
    expect(connectorFiles().length).toBeGreaterThan(0);
    expect(() => loadConnectors()).not.toThrow();
  });

  it('have unique ids', () => {
    const ids = loadConnectors().map((c) => c.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never point at example or test domains', () => {
    for (const { file, manifest } of loadConnectors()) {
      if (manifest.kind !== 'portal') continue;
      for (const m of manifest.match) expect(m, file).not.toMatch(/example\.|\.test\/|localhost/);
    }
  });

  it('README compatibility table is up to date (run pnpm compat:table)', () => {
    const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
    expect(updateReadme(readme)).toBe(readme);
  });
});
