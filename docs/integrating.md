# Receiving documents in your app

Salutis Desktop is the first receiver, but any desktop app can implement one.

```ts
import { Inbox, serveInbox } from '@salutis-connect/inbox';
import { defaultSocketPath, installHostManifests } from '@salutis-connect/native-bridge/host';
import { FolderWatcher } from '@salutis-connect/local-folders';

const inbox = new Inbox({
  store: myStore,                    // hasHash, importedSourceDocuments, record — backed by your database
  sink: async (file) => saveToVault(file), // OCR, classification and archive happen here, in your app
});

await serveInbox(inbox, { socketPath: defaultSocketPath(), receiver: { name: 'My App', version: '1.0.0' } });

const folders = new FolderWatcher(inbox, { onPending, onImported, onError });
await folders.add({ path: '/Users/me/Referti', mode: 'confirm' });
```

## Installing the native host

The browser starts the host executable named in a manifest. At install (or first run), call `installHostManifests` with:

- `hostExecutable`: an absolute path to a launcher that runs `@salutis-connect/native-bridge`'s `bin.js` (for an Electron app: a small script that runs the app binary with `ELECTRON_RUN_AS_NODE=1`);
- `extensionIds`: the published extension IDs only.

On Windows it writes the manifest and returns the `HKCU` registry keys your installer must set.

### Mac App Store builds

A sandboxed app cannot write manifests into other apps' folders, and the browser cannot start a binary inside the sandbox in the usual way. This is unresolved (phase 0). Until it is, App Store builds should offer Local Folders only and say so.

## Store requirements

Add to your documents table: `sha256` (indexed), `source`, `source_document_id`, `imported_at`. The history (`record`) holds outcomes and error codes, never content.
