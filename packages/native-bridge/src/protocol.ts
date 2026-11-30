import { z } from 'zod';
import { ImportPayload, SourceId } from '@salutis-connect/core';

export const PROTOCOL_VERSION = 1;

/** Name of the native messaging host, as registered with the browser. */
export const HOST_NAME = 'app.salutis.connect';

/**
 * Extensions the native host accepts. `dev` is the fixed ID of unpacked/dev
 * builds (public key in connectors/fse/extension/dev-key.json). The Chrome Web
 * Store ID is added here when the extension is published.
 */
export const KNOWN_EXTENSION_IDS = {
  dev: 'cdkjpjkiebnfplafbjpbihjildcgodhn',
} as const;

/** Chrome limits: 1 MB per message from the host, 64 MiB per message to the host. */
export const MAX_FROM_HOST_BYTES = 1024 * 1024;
export const MAX_TO_HOST_BYTES = 64 * 1024 * 1024;

const RequestId = z.string().min(1).max(64);

export const Request = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), id: RequestId, protocol: z.number().int() }).strict(),
  /**
   * reimport: the user asked to import again a document Salutis already has from this portal.
   * Only identical content counts as a duplicate then; an updated document comes in.
   */
  z.object({ type: z.literal('import'), id: RequestId, payload: ImportPayload, reimport: z.boolean().optional() }).strict(),
  /** "Which of these documents are already imported?" Answered yes/no; the extension keeps no list. */
  z
    .object({
      type: z.literal('status'),
      id: RequestId,
      source: SourceId,
      sourceDocumentIds: z.array(z.string().min(1).max(200)).max(500),
    })
    .strict(),
]);

/**
 * - imported / duplicate: the receiver handled it now.
 * - queued: the receiver was not reachable; the host saved the document in the
 *   local queue and the receiver imports it the next time it starts.
 */
export const ImportOutcome = z.enum(['imported', 'duplicate', 'pending-confirmation', 'queued']);

export const Response = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('hello'),
      id: RequestId,
      protocol: z.number().int(),
      receiver: z.object({ name: z.string().max(80), version: z.string().max(40) }).strict(),
    })
    .strict(),
  z.object({ type: z.literal('import'), id: RequestId, outcome: ImportOutcome }).strict(),
  z.object({ type: z.literal('status'), id: RequestId, imported: z.array(z.string()) }).strict(),
  /** Not final: the request is still in progress. The client keeps waiting for the real answer. */
  z.object({ type: z.literal('progress'), id: RequestId, stage: z.enum(['launching-receiver']) }).strict(),
  z
    .object({
      type: z.literal('error'),
      id: RequestId.nullable(),
      code: z.string().max(40),
      message: z.string().max(300),
    })
    .strict(),
]);

export type Request = z.infer<typeof Request>;
export type Response = z.infer<typeof Response>;
export type ImportOutcome = z.infer<typeof ImportOutcome>;
