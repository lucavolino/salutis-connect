/**
 * Salutis is closed when the user clicks "Importa in Salutis".
 *  - With a launch command configured, the native host starts the app (a real
 *    child process here) and the document arrives.
 *  - With automatic launch off, the document is queued and imported as soon
 *    as the app starts.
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
const fakeReceiver = path.join(root, 'tests/e2e/fixtures/fake-receiver.mjs');
const portalHtml = fs.readFileSync(path.join(root, 'tests/synthetic-fixtures/fse/document-list.html'), 'utf8');
const pdf = (s: string) => Buffer.from(`%PDF-1.7\n% synthetic ${s}\n%%EOF\n`);

test.skip(!fs.existsSync(extensionDir) || !fs.existsSync(hostBin), 'run pnpm build:e2e first');

async function setup(hostConfig: object) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'connect-closed-'));
  const env = {
    SALUTIS_CONNECT_SOCKET: path.join(tmp, 'connect.sock'),
    SALUTIS_CONNECT_QUEUE: path.join(tmp, 'queue'),
    SALUTIS_CONNECT_HOST_CONFIG: path.join(tmp, 'connect-host.json'),
    FAKE_RECEIVER_LOG: path.join(tmp, 'received.jsonl'),
  };
  fs.writeFileSync(env.SALUTIS_CONNECT_HOST_CONFIG, JSON.stringify(hostConfig));
  const wrapper = path.join(tmp, 'host.sh');
  const exports = Object.entries(env).map(([k, v]) => `export ${k}='${v}'`).join('\n');
  fs.writeFileSync(wrapper, `#!/bin/sh\n${exports}\nexec '${process.execPath}' '${hostBin}' "$@"\n`, { mode: 0o755 });

  const userDataDir = path.join(tmp, 'profile');
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  await waitForPortalScript(worker);
  fs.mkdirSync(path.join(userDataDir, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(
    path.join(userDataDir, 'NativeMessagingHosts', 'app.salutis.connect.json'),
    JSON.stringify({ name: 'app.salutis.connect', description: 'e2e', path: wrapper, type: 'stdio', allowed_origins: [`chrome-extension://${extensionId}/`] }),
  );
  await context.route('https://fse.example.it/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/documenti') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: portalHtml });
    const m = url.pathname.match(/^\/documenti\/(DOC-\d+)\.pdf$/);
    return m ? route.fulfill({ contentType: 'application/pdf', body: pdf(m[1]!) }) : route.fulfill({ status: 404, body: '' });
  });
  return { context, env };
}

let context: BrowserContext | undefined;
test.afterEach(async () => context?.close());

test('the native host opens Salutis and the document arrives', async () => {
  const s = await setup({ launch: { command: process.execPath, args: [fakeReceiver], timeoutMs: 15_000 } });
  context = s.context;
  const page = await context.newPage();
  await page.goto('https://fse.example.it/documenti');
  const first = page.locator('salutis-import-button button').first();
  await expect(first).toHaveText('Importa in Salutis'); // visiting the portal did not start the app
  expect(fs.existsSync(s.env.FAKE_RECEIVER_LOG)).toBe(false);

  await first.click();
  await expect(first).toHaveText('Apertura di Salutis…');
  await expect(first).toHaveText('Già importato', { timeout: 20_000 });
  const received = fs.readFileSync(s.env.FAKE_RECEIVER_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  expect(received).toEqual([{ fileName: '2026-11-25 Emocromo completo.pdf', source: 'fse-synthetic', id: 'DOC-0001' }]);
});

test('if Salutis cannot be opened, the document waits in the queue and arrives when Salutis starts', async () => {
  const s = await setup({ autoLaunch: false });
  context = s.context;
  const page = await context.newPage();
  await page.goto('https://fse.example.it/documenti');
  const second = page.locator('salutis-import-button button').nth(1);
  await second.click();
  await expect(second).toHaveText('In coda per Salutis');
  expect(fs.readdirSync(s.env.SALUTIS_CONNECT_QUEUE).filter((f) => f.endsWith('.json'))).toHaveLength(1);

  // The user opens Salutis later.
  const store = new MemoryInboxStore();
  const server = await serveInbox(new Inbox({ store, sink: async () => {} }), {
    socketPath: s.env.SALUTIS_CONNECT_SOCKET,
    queueDir: s.env.SALUTIS_CONNECT_QUEUE,
    receiver: { name: 'Salutis (e2e)', version: '0.0.0' },
  });
  expect(store.history).toMatchObject([{ outcome: 'imported', sourceDocumentId: 'DOC-0002' }]);
  expect(fs.readdirSync(s.env.SALUTIS_CONNECT_QUEUE).filter((f) => f.endsWith('.json'))).toEqual([]);

  // And the portal now shows it as imported.
  await page.reload();
  await expect(page.locator('salutis-import-button button').nth(1)).toHaveText('Già importato');
  server.close();
});
