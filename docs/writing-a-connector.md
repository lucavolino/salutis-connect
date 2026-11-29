# Writing a regional connector

Most portals need no code: a connector is a `connector.json` with CSS selectors. The generic adapter (`createSelectorAdapter` in `packages/sdk`) does the rest.

## 1. Get the structure of the page, not its content

You need someone with an account on the portal. They open the document list, click **Genera report di compatibilità** in the extension popup, review the JSON and share it in an issue. The report contains tag names, classes and placeholders like `[text 17]`; no names, dates, IDs, URLs with parameters or form values. See `packages/security/src/compat-report.ts` for exactly what is kept.

**Never commit or attach a page saved from a real portal.** `*.real.html` is git-ignored for your local work.

## 2. Build a synthetic fixture

Create `tests/synthetic-fixtures/fse/<region>/document-list.html` reproducing the structure from the report, with invented data. Mark it as synthetic in a comment at the top.

## 3. Write the manifest

`connectors/fse/regions/<region>/connector.json`:

```json
{
  "id": "fse-<region>",
  "name": "Fascicolo Sanitario Elettronico — <Regione>",
  "version": "0.1.0",
  "kind": "portal",
  "region": "<region>",
  "status": "experimental",
  "lastVerified": null,
  "match": ["https://<exact-portal-host>/<path>*"],
  "selectors": {
    "documentRow": "…",
    "downloadButton": "…",
    "title": "…",
    "date": "…",
    "documentIdAttribute": "data-…"
  },
  "dateFormat": "dd/mm/yyyy"
}
```

Rules enforced by the schema and CI:

- `match`: https only, exact hosts, no wildcards in the host. These become the extension's host permissions, so keep them as narrow as the portal allows.
- `planned` connectors may have no `match`/`selectors`; anything else must have both.
- `stable` requires `lastVerified`. A connector becomes stable after verification by at least two people with real accounts on different dates.

## 4. Test

Copy the pattern in `packages/sdk/src/sdk.test.ts` and `connectors/fse/extension/lib/inject.test.ts`: load your fixture, check that every row is found with the right title, ISO date and ID, and that rows without a download are skipped.

## 5. Verify on the real portal

Build the extension, load it unpacked, and import one document with the account holder. Then set `lastVerified` and run `pnpm compat:table`.

## When selectors are not enough

If a portal downloads through JavaScript instead of links, `fetchDocument` cannot follow it: the button explains that Universal Import should be used. A custom adapter wrapping `createSelectorAdapter` can handle such cases; it goes through the same review, and it must still only fetch same-origin URLs with the existing session.
