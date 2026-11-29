import fs from 'node:fs/promises';
import {
  ImportError,
  ImportPayload,
  MAX_FILE_BYTES,
  fromBase64,
  looksLikePdf,
  sha256Hex,
  type ImportPayload as Payload,
} from '@salutis-connect/core';

/** What the receiving app remembers about imports. Salutis backs this with its SQLite database. */
export interface InboxStore {
  hasHash(sha256: string): Promise<boolean>;
  /** Returns the subset of IDs already imported from this source. */
  importedSourceDocuments(source: string, ids: string[]): Promise<string[]>;
  record(entry: HistoryEntry): Promise<void>;
}

/** Hands a verified file to the app (OCR, classification, archive are the app's job). */
export type InboxSink = (file: VerifiedFile) => Promise<void>;

export interface VerifiedFile {
  bytes: Uint8Array;
  sha256: string;
  fileName: string;
  source: string;
  sourceDocumentId?: string;
  hints?: { title?: string | undefined; date?: string | undefined };
}

export interface HistoryEntry {
  at: string;
  source: string;
  fileName: string;
  sha256: string | null;
  sourceDocumentId?: string;
  outcome: 'imported' | 'duplicate' | 'error';
  errorCode?: string;
}

export interface InboxOptions {
  store: InboxStore;
  sink: InboxSink;
  maxBytes?: number;
  /** Optional allowlist of directories path payloads may point into. */
  allowedRoots?: string[];
  readFile?: (path: string) => Promise<Uint8Array>;
  now?: () => Date;
}

/**
 * Single entry point for every source. Validates, verifies, de-duplicates,
 * records provenance, and only then hands the file to the app.
 */
export class Inbox {
  readonly #o: Required<Omit<InboxOptions, 'allowedRoots'>> & { allowedRoots?: string[] };

  constructor(options: InboxOptions) {
    this.#o = {
      maxBytes: MAX_FILE_BYTES,
      readFile: async (p) => new Uint8Array(await fs.readFile(p)),
      now: () => new Date(),
      ...options,
    };
  }

  async import(raw: unknown): Promise<'imported' | 'duplicate'> {
    const parsed = ImportPayload.safeParse(raw);
    if (!parsed.success) throw new ImportError('invalid-payload', 'Payload does not match the import contract');
    const payload = parsed.data;
    let sha: string | null = null;
    try {
      const bytes = await this.#bytes(payload);
      if (bytes.length > this.#o.maxBytes) throw new ImportError('too-large', `File exceeds ${this.#o.maxBytes} bytes`);
      if (!looksLikePdf(bytes)) throw new ImportError('not-pdf', 'File is not a PDF');
      sha = await sha256Hex(bytes);
      if (payload.sha256 && payload.sha256 !== sha) throw new ImportError('hash-mismatch', 'File changed in transit');

      if (await this.#isDuplicate(payload, sha)) {
        await this.#record(payload, sha, 'duplicate');
        return 'duplicate';
      }
      await this.#o.sink({
        bytes,
        sha256: sha,
        fileName: payload.fileName,
        source: payload.source,
        ...(payload.sourceDocumentId ? { sourceDocumentId: payload.sourceDocumentId } : {}),
        ...(payload.hints ? { hints: payload.hints } : {}),
      });
      await this.#record(payload, sha, 'imported');
      return 'imported';
    } catch (error) {
      const code = error instanceof ImportError ? error.code : 'internal';
      await this.#record(payload, sha, 'error', code);
      throw error instanceof ImportError ? error : new ImportError('internal', 'Import failed');
    }
  }

  importedSourceDocuments(source: string, ids: string[]) {
    return this.#o.store.importedSourceDocuments(source, ids);
  }

  async #isDuplicate(payload: Payload, sha: string) {
    if (await this.#o.store.hasHash(sha)) return true;
    if (!payload.sourceDocumentId) return false;
    const found = await this.#o.store.importedSourceDocuments(payload.source, [payload.sourceDocumentId]);
    return found.length > 0;
  }

  async #bytes(payload: Payload): Promise<Uint8Array> {
    if (payload.kind === 'bytes') return fromBase64(payload.dataBase64);
    const real = await fs.realpath(payload.path).catch(() => {
      throw new ImportError('file-unreadable', 'File not found');
    });
    const roots = this.#o.allowedRoots;
    if (roots && !roots.some((r) => real === r || real.startsWith(r.endsWith('/') || r.endsWith('\\') ? r : `${r}${process.platform === 'win32' ? '\\' : '/'}`))) {
      throw new ImportError('file-unreadable', 'File is outside the allowed folders');
    }
    const stat = await fs.stat(real);
    if (!stat.isFile()) throw new ImportError('file-unreadable', 'Not a regular file');
    if (stat.size > this.#o.maxBytes) throw new ImportError('too-large', `File exceeds ${this.#o.maxBytes} bytes`);
    return this.#o.readFile(real).catch(() => {
      throw new ImportError('file-unreadable', 'File could not be read');
    });
  }

  #record(payload: Payload, sha: string | null, outcome: HistoryEntry['outcome'], errorCode?: string) {
    return this.#o.store.record({
      at: this.#o.now().toISOString(),
      source: payload.source,
      fileName: payload.fileName,
      sha256: sha,
      ...(payload.sourceDocumentId ? { sourceDocumentId: payload.sourceDocumentId } : {}),
      outcome,
      ...(errorCode ? { errorCode } : {}),
    });
  }
}

/** In-memory store for tests and prototypes. */
export class MemoryInboxStore implements InboxStore {
  readonly history: HistoryEntry[] = [];
  async hasHash(sha256: string) {
    return this.history.some((h) => h.outcome === 'imported' && h.sha256 === sha256);
  }
  async importedSourceDocuments(source: string, ids: string[]) {
    const known = new Set(this.history.filter((h) => h.outcome === 'imported' && h.source === source).map((h) => h.sourceDocumentId));
    return ids.filter((id) => known.has(id));
  }
  async record(entry: HistoryEntry) {
    this.history.push(entry);
  }
}
