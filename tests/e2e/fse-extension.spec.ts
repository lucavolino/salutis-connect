/**
 * Full path, nothing mocked inside Connect:
 *   synthetic portal page → content script → service worker → native host
 *   (real process started by Chromium) → local socket → Inbox.
 *
 * Needs `pnpm build:e2e` first. The portal is served by Playwright routing from
 * tests/synthetic-fixtures; no real portal is contacted.
 */
import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForPortalScript } from './helpers.js';
import { Inbox, MemoryInboxStore } from '../../packages/inbox/dist/index.js';
import { serveInbox } from '../../packages/inbox/dist/node/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const extensionDir = path.join(root, 'connectors/fse/extension/.output-e2e/chrome-mv3');
const hostBin = path.join(root, 'packages/native-bridge/dist/host/bin.js');
const portalHtml = fs.readFileSync(path.join(root, 'tests/synthetic-fixtures/fse/document-list.html'), 'utf8');
const pdf = (s: string) => Buffer.from(`%PDF-1.7\n% synthetic ${s}\n%%EOF\n`);

let context: BrowserContext;
let store: MemoryInboxStore;
let server: import('node:net').Server;
let tmp: string;

test.beforeAll(async () => {
  test.skip(!fs.existsSync(extensionDir) || !fs.existsSync(hostBin), 'run pnpm build:e2e first');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'connect-e2e-'));
  const socketPath = path.join(tmp, 'connect.sock');

  store = new MemoryInboxStore();
  server = await serveInbox(new Inbox({ store, sink: async () => {} }), { socketPath, receiver: { name: 'Salutis (e2e)', version: '0.0.0' } });

  // Chromium starts the host itself; a wrapper script points it at Node and at our socket.
  const wrapper = path.join(tmp, 'host.sh');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexport SALUTIS_CONNECT_SOCKET='${socketPath}'\nexec '${process.execPath}' '${hostBin}' "$@"\n`, { mode: 0o755 });

  const userDataDir = path.join(tmp, 'profile');
  context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium', // the new headless mode, which supports extensions
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  await waitForPortalScript(worker);

  // On Linux, Chromium reads per-user host manifests from <user-data-dir>/NativeMessagingHosts.
  const hostsDir = path.join(userDataDir, 'NativeMessagingHosts');
  fs.mkdirSync(hostsDir, { recursive: true });
  fs.writeFileSync(
    path.join(hostsDir, 'app.salutis.connect.json'),
    JSON.stringify({ name: 'app.salutis.connect', description: 'e2e', path: wrapper, type: 'stdio', allowed_origins: [`chrome-extension://${extensionId}/`] }),
  );

  await context.route('https://fse.example.it/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/documenti') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: portalHtml });
    const m = url.pathname.match(/^\/documenti\/(DOC-\d+)\.pdf$/);
    if (m) return route.fulfill({ contentType: 'application/pdf', body: pdf(m[1]!) });
    return route.fulfill({ status: 404, body: '' });
  });
});

test.afterAll(async () => {
  await context?.close();
  server?.close();
});

test('imports a document from the portal into the Inbox, then shows it as already imported', async () => {
  const page = await context.newPage();
  await page.goto('https://fse.example.it/documenti');

  const buttons = page.locator('salutis-import-button button');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.nth(0)).toHaveText('Importa in Salutis');

  await buttons.nth(0).click();
  await expect(buttons.nth(0)).toHaveText('Già importato');

  const imported = store.history.filter((h) => h.outcome === 'imported');
  expect(imported).toHaveLength(1);
  expect(imported[0]).toMatchObject({ source: 'fse-synthetic', sourceDocumentId: 'DOC-0001', fileName: '2026-11-25 Emocromo completo.pdf' });

  // After a reload the extension asks the Inbox (yes/no) and keeps no list itself.
  await page.reload();
  await expect(buttons).toHaveCount(3);
  await expect(buttons.nth(0)).toHaveText('Già importato');
  await expect(buttons.nth(1)).toHaveText('Importa in Salutis');
});

test('the javascript: download link cannot be imported directly and says so', async () => {
  const page = await context.newPage();
  await page.goto('https://fse.example.it/documenti');
  const third = page.locator('salutis-import-button button').nth(2);
  await third.click();
  await expect(third).toHaveText('Riprova');
  await expect(third).toHaveAttribute('title', /Universal Import/);
});
