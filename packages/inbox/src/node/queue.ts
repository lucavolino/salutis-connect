import { ImportError } from '@salutis-connect/core';
import { listQueue, readQueued, removeQueued } from '@salutis-connect/native-bridge/host';
import type { Inbox } from '../inbox.js';

export interface DrainResult {
  imported: number;
  duplicate: number;
  /** Items dropped because they can never be imported (not a PDF, invalid, file gone…). */
  discarded: number;
  /** Items left in the queue for the next attempt (unexpected errors). */
  kept: number;
}

/**
 * Imports what the native host queued while the app was closed. Every item
 * goes through the Inbox, so verification, de-duplication and history apply.
 * Items are removed once handled; only unexpected errors keep them for retry.
 */
export async function drainQueue(inbox: Inbox, queueDir: string): Promise<DrainResult> {
  const result: DrainResult = { imported: 0, duplicate: 0, discarded: 0, kept: 0 };
  for (const file of listQueue(queueDir)) {
    const payload = readQueued(file);
    if (!payload) {
      removeQueued(file);
      result.discarded++;
      continue;
    }
    try {
      result[await inbox.import(payload)]++;
      removeQueued(file);
    } catch (error) {
      if (error instanceof ImportError && error.code !== 'internal') {
        removeQueued(file);
        result.discarded++;
      } else {
        result.kept++;
      }
    }
  }
  return result;
}
