# Architecture

Connect is made of pieces that run in different processes. Security constraints depend on where code runs, so this document is organised by process.

| Component | Runs in | Job |
|---|---|---|
| Regional adapter | Content script, inside the portal page | Finds document rows, adds the button, fetches the PDF with the browser's existing session |
| Extension | MV3 service worker | Registers content scripts for declared portals, runs Universal Import, talks to the native host |
| Native host | Separate process started by the browser | Validates and relays messages to the receiving app |
| Inbox | Receiving app (Salutis Desktop main process) | Verifies, de-duplicates, records provenance, hands the file to the app |
| Local Folders | Receiving app | Watches folders, hands new PDFs to the Inbox |

## The import contract

Every source produces the same `ImportPayload` (`packages/core/src/payload.ts`):

- `kind: 'bytes'` — Smart Import. The content script downloaded the PDF; bytes travel base64-encoded with their SHA-256.
- `kind: 'path'` — Universal Import and Local Folders. The receiving app reads the file itself. A browser extension cannot read local files, so the hash is optional here and the Inbox always computes it.

The schema is strict: unknown fields are rejected, so nothing unexpected (a cookie, a URL with a token) can ride along.

`hints` (title, date) are text read from the portal page. Connect never interprets them; the app may use them as suggestions.

## Inbox

`packages/inbox` is the only way in. For each payload it:

1. Validates the payload against the contract.
2. Reads the bytes (from the payload, or from disk for path payloads, after resolving symlinks and checking optional allowed folders).
3. Checks size and PDF signature. HTML saved as `.pdf` (a typical "session expired" page) is rejected.
4. Computes SHA-256 and compares it with the sender's, when given.
5. Treats as duplicate a file whose hash is known, or a portal document (`source` + `sourceDocumentId`) already imported, even if its bytes changed.
6. Hands the file to the app's sink and records the outcome in the history (`imported`, `duplicate`, `error` with a code). Never the content.

## Native bridge

```
extension ──Native Messaging (stdio, framed JSON)──▶ native host ──local socket (same framing)──▶ Inbox server
```

- Framing: 32-bit little-endian length + UTF-8 JSON. Limits follow Chrome: 64 MiB towards the host, 1 MB from the host. Responses are small by design (outcome, ids).
- The host manifest's `allowed_origins` lists only the published extension IDs.
- The socket is a Unix socket with mode `0600` in a `0700` directory, or a Windows named pipe scoped to the user. No TCP port.
- The host validates every message in both directions against the protocol (`packages/native-bridge/src/protocol.ts`).
### When the app is closed

1. **Automatic launch.** An *import* request that finds no receiver makes the host start the app with the command in its host config (`connect-host.json` in the app's data directory, written by the app's installer, never by the browser). The host sends a `progress` message, so the button reads "Apertura di Salutis…", then waits up to `timeoutMs` (default 20 s) for the socket and delivers. A *status* query never launches anything: visiting a portal must not open an app.
2. **Local queue.** If the app does not come up in time (not installed where expected, onboarding, locked vault, sandboxed build), the host writes the validated payload to the queue directory (`0700`, one `0600` file per document, written atomically) and answers `queued`. The button reads "In coda per Salutis". The app drains the queue when its Inbox server starts and whenever a host connects; every item goes through the Inbox as usual.
3. After a failed launch the host does not try again for 60 s, so repeated clicks queue instead of spawning the app over and over.
4. Limits: 200 documents or 512 MiB in the queue (configurable). Beyond that the answer is `queue-full`, never a silent drop.

Status and hello requests still get `receiver-unavailable` when the app is closed; buttons then stay neutral.

### "Already imported"

The extension keeps no list of the user's documents. For the rows on screen it asks the Inbox which `sourceDocumentId`s are already imported and gets back the subset. If the app is not running, buttons stay neutral.

## Graceful degradation

If a portal is recognised but no rows are found after the page settles, the connector probably needs updating (portals change). The extension does not guess: it shows a badge, and the popup offers Universal Import and the compatibility report.

## Permissions

| Permission | Why | When |
|---|---|---|
| `nativeMessaging` | Talk to the receiving app | Always |
| `scripting` | Register content scripts for declared portals only; inject the report generator on click | Always |
| `activeTab` | Compatibility report on the current tab, on user click | Always |
| `notifications` | "Import into Salutis?" for downloads | Always |
| `storage` | Settings | Always |
| host permissions | Exactly the `match` patterns of non-planned connectors | Grows one reviewed domain at a time |
| `downloads` | Universal Import | Optional, requested when the user turns it on |

No `<all_urls>`, no `tabs`, no `cookies`, no `webRequest`.
