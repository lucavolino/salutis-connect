import fs from 'node:fs/promises';
import path from 'node:path';
import { watch, type FSWatcher } from 'chokidar';
import { ImportError } from '@salutis-connect/core';
import type { Inbox } from '@salutis-connect/inbox';

export interface WatchedFolder {
  path: string;
  /** auto: import as soon as a PDF appears. confirm: ask the app first. */
  mode: 'auto' | 'confirm';
}

export interface FolderEvents {
  /** A new PDF waiting for the user's confirmation (mode: confirm). */
  onPending?(file: { folder: string; path: string }): void;
  onImported?(file: { folder: string; path: string; outcome: 'imported' | 'duplicate' }): void;
  onError?(file: { folder: string; path: string; code: string }): void;
}

/** Temporary or hidden files that must never be read: partial downloads, Office locks, cloud placeholders. */
export function isCandidate(filePath: string): boolean {
  const name = path.basename(filePath);
  if (name.startsWith('.') || name.startsWith('~$')) return false;
  return /\.pdf$/i.test(name);
}

/**
 * Lists PDFs already in a folder (top level and subfolders), so the app can ask
 * the user before importing them. Never imports on its own.
 */
export async function scanExisting(folder: string, maxDepth = 4): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, depth: number) => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth < maxDepth && !e.name.startsWith('.')) await walk(full, depth + 1);
      else if (e.isFile() && isCandidate(full)) out.push(full);
    }
  };
  await walk(folder, 0);
  return out.sort();
}

export class FolderWatcher {
  readonly #inbox: Inbox;
  readonly #events: FolderEvents;
  readonly #watchers = new Map<string, FSWatcher>();
  readonly #stabilityMs: number;

  constructor(inbox: Inbox, events: FolderEvents = {}, options: { stabilityMs?: number } = {}) {
    this.#inbox = inbox;
    this.#events = events;
    this.#stabilityMs = options.stabilityMs ?? 2000;
  }

  /** Starts watching. Existing files are ignored here: use scanExisting + importFiles after asking the user. */
  async add(folder: WatchedFolder): Promise<void> {
    const root = path.resolve(folder.path);
    if (this.#watchers.has(root)) return;
    const watcher = watch(root, {
      ignoreInitial: true,
      depth: 4,
      ignored: (p, stats) => (stats?.isFile() ?? false) && !isCandidate(p),
      // Wait until the file stops growing: a download or a cloud sync in progress is never read half-way.
      awaitWriteFinish: { stabilityThreshold: this.#stabilityMs, pollInterval: Math.min(200, this.#stabilityMs) },
    });
    watcher.on('add', (filePath) => {
      if (!isCandidate(filePath)) return;
      if (folder.mode === 'confirm') this.#events.onPending?.({ folder: root, path: filePath });
      else void this.importFile(root, filePath);
    });
    await new Promise<void>((resolve) => watcher.once('ready', () => resolve()));
    this.#watchers.set(root, watcher);
  }

  async remove(folderPath: string): Promise<void> {
    const root = path.resolve(folderPath);
    await this.#watchers.get(root)?.close();
    this.#watchers.delete(root);
  }

  async importFile(folder: string, filePath: string): Promise<'imported' | 'duplicate' | 'error'> {
    try {
      const outcome = await this.#inbox.import({
        kind: 'path',
        source: 'local-folder',
        fileName: path.basename(filePath),
        mimeType: 'application/pdf',
        path: filePath,
      });
      this.#events.onImported?.({ folder, path: filePath, outcome });
      return outcome;
    } catch (error) {
      this.#events.onError?.({ folder, path: filePath, code: error instanceof ImportError ? error.code : 'internal' });
      return 'error';
    }
  }

  async importFiles(folder: string, files: string[]) {
    const results = [];
    for (const f of files) results.push({ path: f, outcome: await this.importFile(folder, f) });
    return results;
  }

  async close(): Promise<void> {
    await Promise.all([...this.#watchers.values()].map((w) => w.close()));
    this.#watchers.clear();
  }
}
