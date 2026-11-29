import type { BytesPayload } from '@salutis-connect/core';

/** Messages from content scripts and popup to the background. Validated there. */
export type ToBackground =
  | { type: 'import'; payload: BytesPayload }
  | { type: 'status'; source: string; ids: string[] }
  | { type: 'connector-needs-update'; source: string }
  | { type: 'hello' };

export type FromBackground<T extends ToBackground['type']> = T extends 'import'
  ? { ok: true; outcome: 'imported' | 'duplicate' | 'pending-confirmation' | 'queued' } | { ok: false; error: string; unavailable: boolean }
  : T extends 'status'
    ? { imported: string[] | null }
    : T extends 'hello'
      ? { reachable: boolean; hostMissing?: boolean; receiver?: { name: string; version: string } }
      : void;

/** Background → content script, while an import is still running. Keyed by the document hash. */
export type ImportProgress = { type: 'import-progress'; sha256: string; stage: 'launching-receiver' };
