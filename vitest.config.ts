import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against sources, so no build is needed first.
    alias: [
      { find: '@salutis-connect/inbox/node', replacement: src('packages/inbox/src/node/index.ts') },
      { find: /^@salutis-connect\/native-bridge\/(host|extension)$/, replacement: src('packages/native-bridge/src/$1/index.ts') },
      { find: /^@salutis-connect\/(core|sdk|native-bridge|inbox|security|ui)$/, replacement: src('packages/$1/src/index.ts') },
      { find: '@salutis-connect/fse-universal', replacement: src('connectors/fse/universal/src/index.ts') },
      { find: '@salutis-connect/local-folders', replacement: src('connectors/local-folders/src/index.ts') },
    ],
  },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'connectors/**/src/**/*.test.ts', 'connectors/**/lib/**/*.test.ts', 'connectors/fse/regions/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.output/**'],
  },
});
