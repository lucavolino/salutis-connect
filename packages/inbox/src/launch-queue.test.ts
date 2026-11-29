/**
 * The two behaviours that make "click and it arrives" hold when Salutis is closed:
 *  - the host starts the app and delivers once its socket is up;
 *  - if the app cannot start in time, the host queues and the app imports at startup.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type net from 'node:net';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex, toBase64 } from '@salutis-connect/core';
import { FrameDecoder, encodeFrame } from '@salutis-connect/native-bridge';
import { enqueue, listQueue, runRelay } from '@salutis-connect/native-bridge/host';
import { Inbox, MemoryInboxStore, type VerifiedFile } from './index.js';
import { drainQueue, serveInbox } from './node/index.js';

const pdf = (s: string) => new TextEncoder().encode(`%PDF-1.7\n% synthetic ${s}\n%%EOF\n`);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lq-'));
const socketIn = (dir: string) => (process.platform === 'win32' ? `\\\\.\\pipe\\lq-${Date.now()}-${Math.random()}` : path.join(dir, 's.sock'));

async function bytesPayload(label: string, id = `DOC-${label}`) {
  const b = pdf(label);
  return { kind: 'bytes', source: 'fse-lazio', sourceDocumentId: id, fileName: `${label}.pdf`, mimeType: 'application/pdf', sha256: await sha256Hex(b), dataBase64: toBase64(b) } as const;
}

function harness(opts: Partial<Parameters<typeof runRelay>[0]> & { socketPath: string }) {
  const input = new PassThrough();
  const output = new PassThrough();
  const replies: any[] = [];
  const decoder = new FrameDecoder(1024 * 1024);
  output.on('data', (c) => replies.push(...decoder.push(c)));
  void runRelay({ input, output, ...opts });
  const send = (m: unknown) => input.write(encodeFrame(m, 1e8));
  const waitFor = async (pred: () => boolean, ms = 5000) => {
    const start = Date.now();
    while (!pred()) {
      if (Date.now() - start > ms) throw new Error(`timeout; replies: ${JSON.stringify(replies)}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  return { send, replies, waitFor, end: () => input.end() };
}

const servers: net.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

function receiver(queueDir?: string) {
  const store = new MemoryInboxStore();
  const delivered: VerifiedFile[] = [];
  const inbox = new Inbox({ store, sink: async (f) => void delivered.push(f) });
  return { store, delivered, inbox, queueDir };
}

describe('automatic launch', () => {
  it('starts the receiver on import, reports progress, then delivers', async () => {
    const dir = tmp();
    const socketPath = socketIn(dir);
    const app = receiver();
    let launches = 0;
    const h = harness({
      socketPath,
      launch: async () => {
        launches++;
        await new Promise((r) => setTimeout(r, 100)); // the app takes a moment to start
        servers.push(await serveInbox(app.inbox, { socketPath, receiver: { name: 'Salutis', version: '0' } }));
        return true;
      },
      queueDir: path.join(dir, 'q'),
    });
    h.send({ type: 'import', id: '1', payload: await bytesPayload('a') });
    await h.waitFor(() => h.replies.some((r) => r.type === 'import'));
    expect(h.replies).toEqual([
      { type: 'progress', id: '1', stage: 'launching-receiver' },
      { type: 'import', id: '1', outcome: 'imported' },
    ]);
    expect(launches).toBe(1);
    expect(app.delivered).toHaveLength(1);
    expect(listQueue(path.join(dir, 'q'))).toEqual([]);
    h.end();
  });

  it('never starts the receiver for a status query (visiting a portal opens nothing)', async () => {
    let launches = 0;
    const h = harness({ socketPath: socketIn(tmp()), launch: async () => (launches++, false), queueDir: tmp() });
    h.send({ type: 'status', id: 's', source: 'fse-lazio', sourceDocumentIds: ['DOC-1'] });
    await h.waitFor(() => h.replies.length === 1);
    expect(h.replies[0]).toMatchObject({ type: 'error', id: 's', code: 'receiver-unavailable' });
    expect(launches).toBe(0);
    h.end();
  });

  it('answers requests that arrive while the receiver is starting', async () => {
    const dir = tmp();
    const socketPath = socketIn(dir);
    const app = receiver();
    const h = harness({
      socketPath,
      launch: async () => {
        await new Promise((r) => setTimeout(r, 150));
        servers.push(await serveInbox(app.inbox, { socketPath, receiver: { name: 'Salutis', version: '0' } }));
        return true;
      },
    });
    h.send({ type: 'import', id: '1', payload: await bytesPayload('x') });
    await new Promise((r) => setTimeout(r, 30));
    h.send({ type: 'import', id: '2', payload: await bytesPayload('y') });
    await h.waitFor(() => h.replies.filter((r) => r.type === 'import').length === 2);
    expect(h.replies.filter((r) => r.type === 'progress').map((r) => r.id)).toEqual(['1', '2']);
    expect(app.delivered.map((f) => f.fileName).sort()).toEqual(['x.pdf', 'y.pdf']);
    h.end();
  });
});

describe('local queue', () => {
  it('queues the import when the receiver does not start, and the receiver imports it at startup', async () => {
    const dir = tmp();
    const socketPath = socketIn(dir);
    const queueDir = path.join(dir, 'q');
    const h = harness({ socketPath, launch: async () => false, queueDir });
    h.send({ type: 'import', id: '1', payload: await bytesPayload('q1') });
    await h.waitFor(() => h.replies.some((r) => r.type === 'import'));
    expect(h.replies.at(-1)).toEqual({ type: 'import', id: '1', outcome: 'queued' });
    expect(listQueue(queueDir)).toHaveLength(1);
    h.end();

    // Later, the user opens Salutis.
    const app = receiver();
    const drained: unknown[] = [];
    servers.push(await serveInbox(app.inbox, { socketPath, receiver: { name: 'Salutis', version: '0' }, queueDir, onQueueDrained: (r) => drained.push(r) }));
    expect(app.delivered.map((f) => f.fileName)).toEqual(['q1.pdf']);
    expect(app.store.history[0]).toMatchObject({ source: 'fse-lazio', sourceDocumentId: 'DOC-q1', outcome: 'imported' });
    expect(listQueue(queueDir)).toEqual([]);
    expect(drained).toEqual([{ imported: 1, duplicate: 0, discarded: 0, kept: 0 }]);
  });

  it('does not retry a failed launch on every click', async () => {
    let launches = 0;
    const h = harness({ socketPath: socketIn(tmp()), launch: async () => (launches++, false), queueDir: tmp() });
    h.send({ type: 'import', id: '1', payload: await bytesPayload('c1') });
    await h.waitFor(() => h.replies.some((r) => r.id === '1' && r.type === 'import'));
    h.send({ type: 'import', id: '2', payload: await bytesPayload('c2') });
    await h.waitFor(() => h.replies.some((r) => r.id === '2' && r.type === 'import'));
    expect(launches).toBe(1);
    expect(h.replies.filter((r) => r.type === 'import').map((r) => r.outcome)).toEqual(['queued', 'queued']);
    h.end();
  });

  it('reports a full queue instead of dropping the document silently', async () => {
    const h = harness({ socketPath: socketIn(tmp()), queueDir: tmp(), queueLimits: { maxItems: 1, maxBytes: 1e7 } });
    h.send({ type: 'import', id: '1', payload: await bytesPayload('f1') });
    await h.waitFor(() => h.replies.length === 1);
    h.send({ type: 'import', id: '2', payload: await bytesPayload('f2') });
    await h.waitFor(() => h.replies.length === 2);
    expect(h.replies.map((r) => r.outcome ?? r.code)).toEqual(['queued', 'queue-full']);
    h.end();
  });

  it('drains duplicates and discards what can never be imported', async () => {
    const queueDir = tmp();
    const app = receiver();
    const p = await bytesPayload('d');
    enqueue(queueDir, p, { maxItems: 10, maxBytes: 1e7 });
    enqueue(queueDir, { ...p, sourceDocumentId: 'DOC-d2' }, { maxItems: 10, maxBytes: 1e7 });
    enqueue(queueDir, { ...p, sourceDocumentId: 'DOC-html', sha256: await sha256Hex(new TextEncoder().encode('<html>')), dataBase64: toBase64(new TextEncoder().encode('<html>')) }, { maxItems: 10, maxBytes: 1e7 });
    fs.writeFileSync(path.join(queueDir, `${Date.now()}-deadbeef.json`), '{"not":"a payload"}');
    expect(await drainQueue(app.inbox, queueDir)).toEqual({ imported: 1, duplicate: 1, discarded: 2, kept: 0 });
    expect(listQueue(queueDir)).toEqual([]);
  });
});
