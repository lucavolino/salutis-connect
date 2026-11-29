// The Inbox core must run in a mobile webview (Capacitor) as well as in Node:
// no Node built-ins in it or in what it imports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const portable = [
  path.join(here, 'index.ts'),
  path.join(here, 'inbox.ts'),
  ...fs.readdirSync(path.join(here, '../../core/src')).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => path.join(here, '../../core/src', f)),
];

it.each(portable.map((f) => [path.relative(path.join(here, '../..'), f), f]))('%s uses no Node built-ins', (_name, file) => {
  const source = fs.readFileSync(file, 'utf8');
  expect(source).not.toMatch(/from ['"](node:|fs|path|net|os|crypto|child_process)['"/]/);
  expect(source).not.toMatch(/\bprocess\./);
});
