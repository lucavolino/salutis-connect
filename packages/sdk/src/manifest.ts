import { z } from 'zod';
import { SourceId } from '@salutis-connect/core';

/** A Chrome match pattern limited to https origins, e.g. `https://example.it/*`. */
const MatchPattern = z
  .string()
  .regex(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/.*$/, 'match patterns must be https://<host>/<path>, no wildcards in the host');

const Selector = z.string().min(1).max(300);

export const ConnectorStatus = z.enum(['planned', 'experimental', 'beta', 'stable', 'broken']);
export type ConnectorStatus = z.infer<typeof ConnectorStatus>;

const PortalSelectors = z
  .object({
    /** One element per document in the list. */
    documentRow: Selector,
    /** Inside a row: the portal's own download link or button. */
    downloadButton: Selector,
    /** Inside a row: the document title. */
    title: Selector.optional(),
    /** Inside a row: the document date. */
    date: Selector.optional(),
    /** Inside a row: put the import button right before this element (default: right after the download element). */
    insertBefore: Selector.optional(),
    /** Inside a row: an element whose shape (height, radius, padding, font) the import button copies, filled. */
    styleLike: Selector.optional(),
    /** Attribute on the row or download element that holds the portal's document ID. */
    documentIdAttribute: z.string().regex(/^[a-z][a-z0-9-]*$/).optional(),
    /**
     * Alternative: read the ID from an attribute of an element inside the row,
     * optionally through a regular expression whose first group is the ID
     * (e.g. the last segment of the link to the document's detail page).
     */
    documentId: z
      .object({
        selector: Selector,
        attribute: z.string().regex(/^[a-z][a-z0-9-]*$/),
        pattern: z
          .string()
          .max(200)
          .refine((p) => {
            try {
              new RegExp(p);
              return true;
            } catch {
              return false;
            }
          }, 'pattern must be a valid regular expression')
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const Common = {
  id: SourceId,
  name: z.string().min(1).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  status: ConnectorStatus,
  /** Date of the last check against the real portal, by a person with a real account. */
  lastVerified: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  /** Free text shown on the compatibility page. */
  notes: z.string().max(500).optional(),
};

export const PortalConnectorManifest = z
  .object({
    ...Common,
    kind: z.literal('portal'),
    region: z.string().regex(/^[a-z-]+$/).optional(),
    /** Becomes the extension's host_permissions. Empty only while status is 'planned'. */
    match: z.array(MatchPattern),
    selectors: PortalSelectors.nullable(),
    /** Date format used by the portal, to turn `date` into ISO. */
    dateFormat: z.enum(['dd/mm/yyyy', 'yyyy-mm-dd']).default('dd/mm/yyyy'),
    /**
     * How the PDF is obtained.
     * - fetch: the download element is a link; the content script fetches it (same-origin, browser session).
     * - click: the download is done by the portal's own JavaScript; the extension clicks the portal's
     *   button and imports the file the browser downloads (needs the `downloads` permission).
     */
    downloadMode: z.enum(['fetch', 'click']).default('fetch'),
    /**
     * Pages where the document list is expected, when `match` covers a whole site (single-page apps).
     * Used only to tell "no documents here" apart from "the connector needs updating".
     */
    documentsPage: z.array(MatchPattern).optional(),
  })
  .strict()
  .superRefine((m, ctx) => {
    if (m.status === 'planned') return;
    if (m.match.length === 0) ctx.addIssue({ code: 'custom', path: ['match'], message: 'a non-planned connector needs at least one match pattern' });
    if (!m.selectors) ctx.addIssue({ code: 'custom', path: ['selectors'], message: 'a non-planned connector needs selectors' });
    if (m.status === 'stable' && !m.lastVerified) ctx.addIssue({ code: 'custom', path: ['lastVerified'], message: 'a stable connector must have been verified' });
  });

export const FolderConnectorManifest = z
  .object({ ...Common, kind: z.literal('folder') })
  .strict();

export const ConnectorManifest = z.union([PortalConnectorManifest, FolderConnectorManifest]);

export type PortalConnectorManifest = z.infer<typeof PortalConnectorManifest>;
export type ConnectorManifest = z.infer<typeof ConnectorManifest>;

/** Validates a manifest at definition time, so a broken one fails in CI and not in the user's browser. */
export function defineConnector<T extends z.input<typeof ConnectorManifest>>(manifest: T): ConnectorManifest {
  return ConnectorManifest.parse(manifest);
}
