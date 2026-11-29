import { z } from 'zod';

/** Identifier of the source that produced a document, e.g. `fse-lazio`, `universal`, `local-folder`. */
export const SourceId = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'source must be kebab-case');

export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/, 'sha256 must be 64 lowercase hex characters');

/** Maximum size of a single imported file. Native Messaging allows 64 MiB per message. */
export const MAX_FILE_BYTES = 48 * 1024 * 1024;

const Hints = z
  .object({
    title: z.string().max(300).optional(),
    /** ISO date (YYYY-MM-DD) as read from the source; never interpreted by Connect. */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

const Base = z.object({
  source: SourceId,
  /** ID of the document in the source portal, when the portal exposes one. */
  sourceDocumentId: z.string().min(1).max(200).optional(),
  fileName: z.string().min(1).max(255),
  mimeType: z.literal('application/pdf'),
  sha256: Sha256,
  hints: Hints.optional(),
});

/** Smart Import: the bytes travel with the payload. */
export const BytesPayload = Base.extend({
  kind: z.literal('bytes'),
  /** Base64, because Native Messaging carries JSON. */
  dataBase64: z.string().min(1),
}).strict();

/**
 * Universal Import and Local Folders: the receiving app reads the file itself.
 * The hash is optional because a browser extension cannot read local files;
 * the Inbox always computes it.
 */
export const PathPayload = Base.extend({
  kind: z.literal('path'),
  path: z.string().min(1),
  sha256: Sha256.optional(),
}).strict();

/**
 * What every source hands to the Inbox. Connect finds, fetches and delivers
 * files; it never reads their clinical content.
 */
export const ImportPayload = z.discriminatedUnion('kind', [BytesPayload, PathPayload]);

export type ImportPayload = z.infer<typeof ImportPayload>;
export type BytesPayload = z.infer<typeof BytesPayload>;
export type PathPayload = z.infer<typeof PathPayload>;
