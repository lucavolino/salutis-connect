import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex, toBase64 } from '@salutis-connect/core';
import { FrameDecoder, encodeFrame } from '@salutis-connect/native-bridge';
import { runRelay } from '@salutis-connect/native-bridge/host';
import { Inbox, MemoryInboxStore, type VerifiedFile } from './index.js';
import { nodeFileReader, serveInbox } from './node/index.js';

const pdf = (label: string) => new TextEncoder().encode(`%PDF-1.7\n% synthetic ${label}\n%%EOF\n`);

function setup(extra: Partial<ConstructorParameters<typeof Inbox>[0]> = {}) {
  const store = new MemoryInboxStore();
  const delivered: VerifiedFile[] = [];
  const inbox = new Inbox({ store, sink: async (f) => void delivered.push(f), readFile: nodeFileReader(), ...extra });
  return { store, delivered, inbox };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'));

describe('Inbox', () => {
  it('imports bytes, then recognises the same file as duplicate', async () => {
    const { inbox, delivered, store } = setup();
    const bytes = pdf('a');
    const payload = { kind: 'bytes', source: 'fse-lazio', sourceDocumentId: 'DOC-1', fileName: 'a.pdf', mimeType: 'application/pdf', sha256: await sha256Hex(bytes), dataBase64: toBase64(bytes) };
    expect(await inbox.import(payload)).toBe('imported');
    expect(await inbox.import(payload)).toBe('duplicate');
    expect(delivered).toHaveLength(1);
    expect(store.history.map((h) => h.outcome)).toEqual(['imported', 'duplicate']);
  });

  it('treats the same portal document as duplicate even if the bytes differ', async () => {
    const { inbox } = setup();
    const base = { kind: 'bytes', source: 'fse-lazio', sourceDocumentId: 'DOC-1', fileName: 'a.pdf', mimeType: 'application/pdf' } as const;
    for (const [label, expected] of [['v1', 'imported'], ['v2', 'duplicate']] as const) {
      const b = pdf(label);
      expect(await inbox.import({ ...base, sha256: await sha256Hex(b), dataBase64: toBase64(b) })).toBe(expected);
    }
  });

  it('on re-import, an updated portal document comes in, an identical one does not', async () => {
    const { inbox, delivered } = setup();
    const base = { kind: 'bytes', source: 'fse-lazio', sourceDocumentId: 'DOC-1', fileName: 'a.pdf', mimeType: 'application/pdf' } as const;
    const v1 = pdf('v1');
    const v2 = pdf('v2');
    const p1 = { ...base, sha256: await sha256Hex(v1), dataBase64: toBase64(v1) };
    const p2 = { ...base, sha256: await sha256Hex(v2), dataBase64: toBase64(v2) };
    expect(await inbox.import(p1)).toBe('imported');
    expect(await inbox.import(p1, { reimport: true })).toBe('duplicate'); // identical
    expect(await inbox.import(p2, { reimport: true })).toBe('imported'); // updated by the portal
    expect(delivered).toHaveLength(2);
  });

  it('reads path payloads itself and computes the hash', async () => {
    const { inbox, delivered } = setup();
    const file = path.join(tmp, 'referto.pdf');
    fs.writeFileSync(file, pdf('path'));
    expect(await inbox.import({ kind: 'path', source: 'universal', fileName: 'referto.pdf', mimeType: 'application/pdf', path: file })).toBe('imported');
    expect(delivered[0]!.sha256).toBe(await sha256Hex(pdf('path')));
    expect(delivered[0]!.path).toBe(file);
  });

  it('rejects HTML saved with a .pdf name', async () => {
    const { inbox, store } = setup();
    const file = path.join(tmp, 'login.pdf');
    fs.writeFileSync(file, '<html>Sessione scaduta</html>');
    await expect(inbox.import({ kind: 'path', source: 'universal', fileName: 'login.pdf', mimeType: 'application/pdf', path: file })).rejects.toMatchObject({ code: 'not-pdf' });
    expect(store.history[0]).toMatchObject({ outcome: 'error', errorCode: 'not-pdf' });
  });

  it('rejects a hash mismatch', async () => {
    const { inbox } = setup();
    const b = pdf('x');
    await expect(inbox.import({ kind: 'bytes', source: 'fse-lazio', fileName: 'x.pdf', mimeType: 'application/pdf', sha256: 'f'.repeat(64), dataBase64: toBase64(b) })).rejects.toMatchObject({ code: 'hash-mismatch' });
  });

  it('enforces allowed folders, following symlinks', async () => {
    const allowed = fs.mkdtempSync(path.join(tmp, 'allowed-'));
    const outside = path.join(tmp, 'outside.pdf');
    fs.writeFileSync(outside, pdf('o'));
    fs.symlinkSync(outside, path.join(allowed, 'link.pdf'));
    const { inbox } = setup({ readFile: nodeFileReader({ allowedRoots: () => [fs.realpathSync(allowed)] }) });
    await expect(inbox.import({ kind: 'path', source: 'local-folder', fileName: 'link.pdf', mimeType: 'application/pdf', path: path.join(allowed, 'link.pdf') })).rejects.toMatchObject({ code: 'file-unreadable' });
  });

  it('enforces the size limit', async () => {
    const { inbox } = setup({ maxBytes: 10 });
    const b = pdf('big');
    await expect(inbox.import({ kind: 'bytes', source: 'fse-lazio', fileName: 'b.pdf', mimeType: 'application/pdf', sha256: await sha256Hex(b), dataBase64: toBase64(b) })).rejects.toMatchObject({ code: 'too-large' });
  });
});

describe('end to end: extension frame → native host → socket → Inbox', () => {
  let server: import('node:net').Server | undefined;
  afterEach(() => server?.close());

  it('imports through the relay and answers status queries', async () => {
    const { inbox } = setup();
    const socketPath = process.platform === 'win32' ? `\\\\.\\pipe\\sc-test-${Date.now()}` : path.join(tmp, `s-${Date.now()}.sock`);
    server = await serveInbox(inbox, { socketPath, receiver: { name: 'Salutis (test)', version: '0.0.0' } });
    if (process.platform !== 'win32') expect(fs.statSync(socketPath).mode & 0o777).toBe(0o600);

    const input = new PassThrough();
    const output = new PassThrough();
    void runRelay({ input, output, socketPath });
    const decoder = new FrameDecoder(1024 * 1024);
    const replies: any[] = [];
    output.on('data', (c) => replies.push(...decoder.push(c)));
    const waitFor = (n: number) => new Promise<void>((r) => { const t = setInterval(() => { if (replies.length >= n) { clearInterval(t); r(); } }, 5); });

    const b = pdf('e2e');
    input.write(encodeFrame({ type: 'hello', id: '1', protocol: 1 }, 1e6));
    input.write(encodeFrame({ type: 'import', id: '2', payload: { kind: 'bytes', source: 'fse-lazio', sourceDocumentId: 'DOC-9', fileName: 'e.pdf', mimeType: 'application/pdf', sha256: await sha256Hex(b), dataBase64: toBase64(b) } }, 1e8));
    await waitFor(2);
    input.write(encodeFrame({ type: 'status', id: '3', source: 'fse-lazio', sourceDocumentIds: ['DOC-9', 'DOC-10'] }, 1e6));
    await waitFor(3);

    expect(replies[0]).toMatchObject({ type: 'hello', id: '1', receiver: { name: 'Salutis (test)' } });
    expect(replies[1]).toEqual({ type: 'import', id: '2', outcome: 'imported' });
    expect(replies[2]).toEqual({ type: 'status', id: '3', imported: ['DOC-9'] });
    input.end();
  });
});
