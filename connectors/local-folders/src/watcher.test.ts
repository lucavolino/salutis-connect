import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Inbox, MemoryInboxStore } from '@salutis-connect/inbox';
import { nodeFileReader } from '@salutis-connect/inbox/node';
import { FolderWatcher, isCandidate, scanExisting } from './index.js';

const pdf = (s: string) => `%PDF-1.7\n% synthetic ${s}\n%%EOF\n`;
const until = async (cond: () => boolean, ms = 5000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
};

let watcher: FolderWatcher | undefined;
afterEach(async () => watcher?.close());

describe('isCandidate', () => {
  it.each([
    ['referto.pdf', true],
    ['REFERTO.PDF', true],
    ['referto.pdf.crdownload', false],
    ['.referto.pdf.icloud', false],
    ['~$bozza.pdf', false],
    ['foto.jpg', false],
  ])('%s → %s', (name, expected) => expect(isCandidate(`/x/${name}`)).toBe(expected));
});

describe('scanExisting', () => {
  it('lists PDFs without importing them', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-scan-'));
    fs.mkdirSync(path.join(dir, '2026'));
    fs.writeFileSync(path.join(dir, 'a.pdf'), pdf('a'));
    fs.writeFileSync(path.join(dir, '2026', 'b.pdf'), pdf('b'));
    fs.writeFileSync(path.join(dir, 'note.txt'), 'x');
    expect((await scanExisting(dir)).map((p) => path.relative(dir, p))).toEqual([path.join('2026', 'b.pdf'), 'a.pdf']);
  });
});

describe('FolderWatcher', () => {
  it('auto-imports new PDFs once written, and skips duplicates', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-auto-'));
    fs.writeFileSync(path.join(dir, 'existing.pdf'), pdf('old'));
    const store = new MemoryInboxStore();
    const outcomes: string[] = [];
    watcher = new FolderWatcher(new Inbox({ store, sink: async () => {}, readFile: nodeFileReader() }), { onImported: (f) => outcomes.push(f.outcome) }, { stabilityMs: 100 });
    await watcher.add({ path: dir, mode: 'auto' });

    fs.writeFileSync(path.join(dir, 'new.pdf'), pdf('new'));
    await until(() => outcomes.length === 1);
    fs.writeFileSync(path.join(dir, 'copy.pdf'), pdf('new'));
    await until(() => outcomes.length === 2);

    expect(outcomes).toEqual(['imported', 'duplicate']);
    expect(store.history.some((h) => h.fileName === 'existing.pdf')).toBe(false); // existing files wait for the user
  });

  it('asks before importing in confirm mode', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-confirm-'));
    const pending: string[] = [];
    const store = new MemoryInboxStore();
    watcher = new FolderWatcher(new Inbox({ store, sink: async () => {}, readFile: nodeFileReader() }), { onPending: (f) => pending.push(path.basename(f.path)) }, { stabilityMs: 100 });
    await watcher.add({ path: dir, mode: 'confirm' });
    fs.writeFileSync(path.join(dir, 'x.pdf'), pdf('x'));
    await until(() => pending.length === 1);
    expect(pending).toEqual(['x.pdf']);
    expect(store.history).toEqual([]);
  });

  it('reports non-PDF content as an error', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-err-'));
    const errors: string[] = [];
    watcher = new FolderWatcher(new Inbox({ store: new MemoryInboxStore(), sink: async () => {}, readFile: nodeFileReader() }), { onError: (f) => errors.push(f.code) }, { stabilityMs: 100 });
    await watcher.add({ path: dir, mode: 'auto' });
    fs.writeFileSync(path.join(dir, 'fake.pdf'), '<html></html>');
    await until(() => errors.length === 1);
    expect(errors).toEqual(['not-pdf']);
  });
});
