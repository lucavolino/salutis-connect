import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';

/**
 * Build modes. Production builds never contain a synthetic portal.
 *  CONNECT_E2E=1  synthetic portal at https://fse.example.it (served by Playwright routing)
 *  CONNECT_DEV=1  synthetic portal at https://fse-test.localhost (served by `pnpm dev:portal`)
 *  CONNECT_STORE=1  Chrome Web Store build: no fixed key (the store assigns the ID)
 */
const e2e = process.env.CONNECT_E2E === '1';
const dev = process.env.CONNECT_DEV === '1';
const storeBuild = process.env.CONNECT_STORE === '1';
const fixtures = path.resolve(import.meta.dirname, '../../../tests/synthetic-fixtures/fse');
const syntheticConnector = e2e ? path.join(fixtures, 'connector.json') : dev ? path.join(fixtures, 'connector.dev.json') : null;
const devKey = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'dev-key.json'), 'utf8')).key as string;

/** host_permissions = exactly the match patterns of non-planned connectors. */
function portalHostPermissions(): string[] {
  const regions = path.resolve(import.meta.dirname, '../regions');
  const files = fs.readdirSync(regions).map((dir) => path.join(regions, dir, 'connector.json')).filter((f) => fs.existsSync(f));
  if (syntheticConnector) files.push(syntheticConnector);
  const patterns = new Set<string>();
  for (const file of files) {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (m.status !== 'planned') for (const p of m.match ?? []) patterns.add(p);
  }
  return [...patterns].sort();
}

const repo = path.resolve(import.meta.dirname, '../../..');

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  // Bundle workspace packages from source: no separate build step needed.
  vite: () => ({
    resolve: {
      alias: [
        { find: /^@salutis-connect\/native-bridge\/extension$/, replacement: path.join(repo, 'packages/native-bridge/src/extension/index.ts') },
        { find: /^@salutis-connect\/(core|sdk|security|ui|native-bridge)$/, replacement: path.join(repo, 'packages/$1/src/index.ts') },
        { find: '@salutis-connect/fse-universal', replacement: path.join(repo, 'connectors/fse/universal/src/index.ts') },
        { find: '~connectors-extra', replacement: path.resolve(import.meta.dirname, e2e ? 'lib/extra-e2e.ts' : dev ? 'lib/extra-dev.ts' : 'lib/extra-none.ts') },
      ],
    },
  }),
  outDir: e2e ? '.output-e2e' : dev ? '.output-dev' : '.output',
  manifest: {
    // Fixed ID for unpacked builds, so Salutis Desktop's native host accepts them.
    ...(storeBuild ? {} : { key: devKey }),
    name: 'Salutis for FSE',
    description: 'Importa i documenti del Fascicolo Sanitario Elettronico in Salutis, sul tuo computer.',
    default_locale: 'it',
    permissions: ['nativeMessaging', 'scripting', 'storage', 'notifications', 'activeTab', ...(e2e ? ['downloads'] : [])],
    // Downloads: requested when the user turns on Universal Import or first imports from a
    // click-mode portal. E2E builds grant it up front, since a test cannot click "Allow".
    ...(e2e ? {} : { optional_permissions: ['downloads'] }),
    host_permissions: portalHostPermissions(),
    minimum_chrome_version: '116',
  },
});
