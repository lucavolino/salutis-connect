import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ImportPayload } from '@salutis-connect/core';

/**
 * Local queue for documents that could not be delivered because the receiving
 * app was not running or not ready. One JSON file per document, written
 * atomically, readable only by the user. The receiver drains it at startup
 * and runs every item through the Inbox like any other import.
 *
 * Files here are not encrypted: they stay only until the receiver starts,
 * inside the user's own app data directory, with mode 0600 in a 0700 folder.
 */
export interface QueueLimits {
  maxItems: number;
  maxBytes: number;
}

export class QueueFullError extends Error {
  constructor() {
    super('The local queue is full');
    this.name = 'QueueFullError';
  }
}

const ITEM = /^\d{13}-[a-f0-9]{8}\.json$/;

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(dir, 0o700);
}

export function listQueue(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((f) => ITEM.test(f)).sort().map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

export function enqueue(dir: string, payload: ImportPayload, limits: QueueLimits): string {
  const valid = ImportPayload.parse(payload);
  ensureDir(dir);
  const items = listQueue(dir);
  const used = items.reduce((sum, f) => sum + (fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0), 0);
  const body = JSON.stringify(valid);
  if (items.length >= limits.maxItems || used + body.length > limits.maxBytes) throw new QueueFullError();

  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`;
  const tmp = path.join(dir, `.${name}.tmp`);
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, name)); // the receiver never sees a half-written item
  return path.join(dir, name);
}

/** Reads one item; returns null if it is not a valid payload (it should then be discarded). */
export function readQueued(file: string): ImportPayload | null {
  try {
    const parsed = ImportPayload.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function removeQueued(file: string): void {
  fs.rmSync(file, { force: true });
}
