import type { BytesPayload } from '@salutis-connect/core';

/** Messages from content scripts and popup to the background. Validated there. */
export type ToBackground =
  | { type: 'import'; payload: BytesPayload; reimport?: boolean }
  | { type: 'status'; source: string; ids: string[] }
  | { type: 'connector-needs-update'; source: string }
  | { type: 'hello' }
  /** Click mode, step 1: expect the next download from this tab to be this document. */
  | { type: 'arm-download'; source: string; sourceDocumentId?: string; hints?: { title?: string; date?: string }; reimport?: boolean }
  /** Click mode, step 2 (after clicking the portal's button): wait until the download is imported. */
  | { type: 'await-download'; token: string }
  /** The file was taken before it became a download: forget the armed download. */
  | { type: 'disarm-download'; token: string }
  | { type: 'has-downloads-permission' };

export type FromBackground<T extends ToBackground['type']> = T extends 'import'
  ? { ok: true; outcome: 'imported' | 'duplicate' | 'pending-confirmation' | 'queued' } | { ok: false; error: string; unavailable: boolean }
  : T extends 'status'
    ? { imported: string[] | null }
    : T extends 'hello'
      ? { reachable: boolean; hostMissing?: boolean; receiver?: { name: string; version: string } }
      : T extends 'arm-download'
        ? { ok: true; token: string } | { ok: false; reason: 'permission' }
        : T extends 'await-download'
          ? { ok: true; outcome: 'imported' | 'duplicate' | 'pending-confirmation' | 'queued' } | { ok: false; error: string; unavailable: boolean }
          : T extends 'has-downloads-permission'
            ? boolean
            : void;

/** Background → content script, while an import is still running. Keyed by the document hash. */
export type ImportProgress = { type: 'import-progress'; key: string; stage: 'launching-receiver' };

/** storage.local key: "ask to import every downloaded PDF" (Universal Import), separate from the downloads permission. */
export const UNIVERSAL_FLAG = 'universalEnabled';
