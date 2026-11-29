import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';

/** E2E builds (CONNECT_E2E=1) add the synthetic test portal; production builds never do. */
const e2e = process.env.CONNECT_E2E === '1';
const syntheticConnector = path.resolve(import.meta.dirname, '../../../tests/synthetic-fixtures/fse/connector.json');

/** host_permissions = exactly the match patterns of non-planned connectors. */
function portalHostPermissions(): string[] {
  const regions = path.resolve(import.meta.dirname, '../regions');
  const files = fs.readdirSync(regions).map((dir) => path.join(regions, dir, 'connector.json')).filter((f) => fs.existsSync(f));
  if (e2e) files.push(syntheticConnector);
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
        { find: '~connectors-extra', replacement: path.resolve(import.meta.dirname, e2e ? 'lib/extra-e2e.ts' : 'lib/extra-none.ts') },
      ],
    },
  }),
  outDir: e2e ? '.output-e2e' : '.output',
  manifest: {
    name: 'Salutis for FSE',
    description: 'Importa i documenti del Fascicolo Sanitario Elettronico in Salutis, sul tuo computer.',
    default_locale: 'it',
    permissions: ['nativeMessaging', 'scripting', 'storage', 'notifications', 'activeTab'],
    // Universal Import: requested only when the user turns it on.
    optional_permissions: ['downloads'],
    host_permissions: portalHostPermissions(),
    minimum_chrome_version: '116',
  },
});
