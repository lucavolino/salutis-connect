/**
 * FSE Lazio connector, end to end, on a synthetic copy of the "Tutti i documenti"
 * page served at the real address by Playwright routing (salutelazio.it is never
 * contacted). The portal downloads through JavaScript: the extension presses the
 * portal's own "Scarica" and imports exactly that download.
 */
import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForPortalScript } from './helpers.js';
import { Inbox, MemoryInboxStore } from '../../packages/inbox/dist/index.js';
import { nodeFileReader, serveInbox } from '../../packages/inbox/dist/node/index.js';
import { makePdf } from '../../tools/dev-portal/server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const extensionDir = path.join(root, 'connectors/fse/extension/.output-e2e/chrome-mv3');
const hostBin = path.join(root, 'packages/native-bridge/dist/host/bin.js');
const page = fs.readFileSync(path.join(root, 'tests/synthetic-fixtures/fse/lazio/tutti-i-documenti.html'), 'utf8');

let context: BrowserContext;
let store: MemoryInboxStore;
let server: import('node:net').Server;
const delivered: { fileName: string; title?: string; date?: string; id?: string }[] = [];

test.beforeAll(async () => {
  test.skip(!fs.existsSync(extensionDir) || !fs.existsSync(hostBin), 'run pnpm build:e2e first');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'connect-lazio-'));
  const socketPath = path.join(tmp, 'connect.sock');
  store = new MemoryInboxStore();
  server = await serveInbox(
    new Inbox({
      store,
      readFile: nodeFileReader(),
      sink: async (f) => void delivered.push({ fileName: f.fileName, ...(f.hints?.title ? { title: f.hints.title } : {}), ...(f.hints?.date ? { date: f.hints.date } : {}), ...(f.sourceDocumentId ? { id: f.sourceDocumentId } : {}) }),
    }),
    { socketPath, receiver: { name: 'Salutis (e2e)', version: '0.0.0' } },
  );
  const wrapper = path.join(tmp, 'host.sh');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexport SALUTIS_CONNECT_SOCKET='${socketPath}'\nexport SALUTIS_CONNECT_HOST_CONFIG='${path.join(tmp, 'none.json')}'\nexec '${process.execPath}' '${hostBin}' "$@"\n`, { mode: 0o755 });

  const userDataDir = path.join(tmp, 'profile');
  context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    acceptDownloads: true,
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
  // The real portal's policy: the page may connect only to itself and https: — no blob:, no data:.
  const csp = { 'content-security-policy': "connect-src 'self' https:" };
  await context.route('https://salutelazio.it/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/it/my-area/tutti-i-documenti') return route.fulfill({ contentType: 'text/html; charset=utf-8', headers: csp, body: page });
    const m = url.pathname.match(/^\/it\/api-sintetica\/documenti\/(SYN-LZ-\d+)$/);
    if (m) return route.fulfill({ contentType: 'application/pdf', body: makePdf([`Documento sintetico ${m[1]}`]) });
    // A portal that saves through a real download (Content-Disposition), which cannot be taken from the page.
    if (url.pathname === '/it/my-area/variante-download') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        headers: csp,
        body: page.replaceAll('SYN-LZ-', 'SYN-DL-').replace(/<script>[\s\S]*<\/script>/, `<script>
          document.addEventListener('click', (e) => {
            const row = e.target.closest('.ui-document-download-row');
            if (row) location.href = '/it/api-sintetica/allegato/' + row.dataset.syntheticId;
          });</script>`),
      });
    }
    const dl = url.pathname.match(/^\/it\/api-sintetica\/allegato\/(SYN-DL-\d+)$/);
    if (dl) return route.fulfill({ contentType: 'application/pdf', headers: { 'content-disposition': `attachment; filename="${dl[1]}.pdf"` }, body: makePdf([`Documento sintetico ${dl[1]}`]) });
    // A "filtered" view with other documents, for "Importa tutti".
    if (url.pathname === '/it/my-area/referti') return route.fulfill({ contentType: 'text/html; charset=utf-8', headers: csp, body: page.replaceAll('SYN-LZ-', 'SYN-BK-') });
    const bk = url.pathname.match(/^\/it\/api-sintetica\/documenti\/(SYN-BK-\d+)$/);
    if (bk) return route.fulfill({ contentType: 'application/pdf', body: makePdf([`Documento sintetico ${bk[1]}`]) });
    if (url.pathname === '/it') return route.fulfill({ contentType: 'text/html', body: '<html><body><h1>Home sintetica</h1></body></html>' });
    return route.fulfill({ status: 404, body: '' });
  });
});

test.afterAll(async () => {
  await context?.close();
  server?.close();
});

test('the button appears on each card of the documents page', async () => {
  const tab = await context.newPage();
  await tab.goto('https://salutelazio.it/it/my-area/tutti-i-documenti');
  const buttons = tab.locator('.documents-card salutis-import-button button');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.first()).toHaveText('Importa in Salutis');
  // It sits right before "Apri documento" and copies its shape, filled with the portal's colour.
  await expect(tab.locator('salutis-import-button + .ui-document-cta')).toHaveCount(3);
  const [ours, cta] = await Promise.all([
    buttons.first().evaluate((b) => { const s = getComputedStyle(b); return { h: Math.round(b.getBoundingClientRect().height), r: s.borderRadius, f: s.fontFamily, bg: s.backgroundColor }; }),
    tab.locator('.ui-document-cta').first().evaluate((a) => { const s = getComputedStyle(a); return { h: Math.round(a.getBoundingClientRect().height), r: s.borderRadius, f: s.fontFamily, border: s.borderTopColor }; }),
  ]);
  expect(ours).toEqual({ h: cta.h, r: cta.r, f: cta.f, bg: cta.border });
  // Right next to it (the portal resets margins and spaces items apart: the button must still stick).
  const gap = await tab.evaluate(() => {
    const b = document.querySelector('salutis-import-button')!.getBoundingClientRect();
    const a = document.querySelector('.ui-document-cta')!.getBoundingClientRect();
    return Math.round(a.left - b.right);
  });
  expect(gap).toBeLessThanOrEqual(16);
  expect(await buttons.first().evaluate((b) => getComputedStyle(b).cursor)).toBe('pointer');
  await tab.screenshot({ path: test.info().outputPath('lazio-card.png'), clip: { x: 0, y: 0, width: 1100, height: 420 } });
  await tab.close();
});

test('importing clicks the portal’s "Scarica" and imports that file with title, date and ID', async () => {
  const tab = await context.newPage();
  await tab.goto('https://salutelazio.it/it/my-area/tutti-i-documenti');
  const first = tab.locator('.documents-card salutis-import-button button').first();
  await first.click();
  await expect(first).toHaveText('Già importato', { timeout: 20_000 });
  expect(delivered).toEqual([expect.objectContaining({ title: 'Esami del sangue di routine', date: '2026-11-25', id: 'SYN-LZ-0001' })]);
  expect(store.history[0]).toMatchObject({ source: 'fse-lazio', sourceDocumentId: 'SYN-LZ-0001', outcome: 'imported' });

  await tab.reload();
  await expect(tab.locator('.documents-card salutis-import-button button').first()).toHaveText('Già importato');
  await expect(tab.locator('.documents-card salutis-import-button button').nth(1)).toHaveText('Importa in Salutis');
  await tab.close();
});

test('two imports in a row each get their own file', async () => {
  const tab = await context.newPage();
  await tab.goto('https://salutelazio.it/it/my-area/tutti-i-documenti');
  const buttons = tab.locator('.documents-card salutis-import-button button');
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveText('Già importato', { timeout: 20_000 });
  await buttons.nth(2).click();
  await expect(buttons.nth(2)).toHaveText('Già importato', { timeout: 20_000 });
  expect(delivered.map((d) => d.id)).toEqual(['SYN-LZ-0001', 'SYN-LZ-0002', 'SYN-LZ-0003']);
  await tab.close();
});

test('"Importa tutti" imports every document of the (filtered) page, one by one', async () => {
  const tab = await context.newPage();
  await tab.goto('https://salutelazio.it/it/my-area/referti');
  const bar = tab.locator('salutis-bulk-bar');
  await expect(bar.locator('.start')).toHaveText('Importa tutti in Salutis (3)');
  await tab.setViewportSize({ width: 1200, height: 640 });
  await tab.screenshot({ path: test.info().outputPath('bulk-before.png') });
  await bar.locator('.start').click();
  const buttons = tab.locator('.documents-card salutis-import-button button');
  for (let i = 0; i < 3; i++) await expect(buttons.nth(i)).toHaveText('Già importato', { timeout: 20_000 });
  await expect(bar.locator('.main')).toHaveText('Importati 3 documenti.');
  await tab.screenshot({ path: test.info().outputPath('bulk-after.png') });
  expect(delivered.filter((d) => d.id?.startsWith('SYN-BK-')).map((d) => d.id)).toEqual(['SYN-BK-0001', 'SYN-BK-0002', 'SYN-BK-0003']);
  await tab.close();
});

test('nothing so far went through Downloads: the files were taken before becoming downloads', async () => {
  const worker = context.serviceWorkers()[0]!;
  expect(await worker.evaluate(async () => (await chrome.downloads.search({})).length)).toBe(0);
});

test('if the portal uses a real download, it is imported from there and the copy is removed', async () => {
  const tab = await context.newPage();
  await tab.goto('https://salutelazio.it/it/my-area/variante-download');
  const first = tab.locator('.documents-card salutis-import-button button').first();
  await first.click();
  await expect(first).toHaveText('Già importato', { timeout: 25_000 });
  expect(delivered.at(-1)).toMatchObject({ id: 'SYN-DL-0001', title: 'Esami del sangue di routine' });
  const worker = context.serviceWorkers()[0]!;
  await expect
    .poll(async () => worker.evaluate(async () => (await chrome.downloads.search({})).filter((d) => d.exists).length))
    .toBe(0);
  await tab.close();
});

test('the home page of the site gets no buttons and no "connector needs update" warning', async () => {
  const tab = await context.newPage();
  await tab.goto('https://salutelazio.it/it');
  await tab.waitForTimeout(500);
  await expect(tab.locator('salutis-import-button')).toHaveCount(0);
  await tab.close();
});
