# Receiving documents in your app

Salutis Desktop is the first receiver, but any desktop app can implement one.

```ts
import { Inbox } from '@salutis-connect/inbox';          // platform-neutral (also for mobile)
import { nodeFileReader, serveInbox } from '@salutis-connect/inbox/node';
import { defaultSocketPath, installHostManifests } from '@salutis-connect/native-bridge/host';
import { FolderWatcher } from '@salutis-connect/local-folders';

const inbox = new Inbox({
  store: myStore,                    // hasHash, importedSourceDocuments, record — backed by your database
  sink: async (file) => saveToVault(file), // OCR, classification and archive happen here, in your app
  readFile: nodeFileReader({ allowedRoots: () => watchedFolders }), // for path payloads; a mobile app passes its own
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

Pass `hostConfig` to let the host start your app when it is closed:

```ts
import { launchCommandFor } from '@salutis-connect/native-bridge/host';

installHostManifests({
  hostExecutable,
  extensionIds,
  hostConfig: { launch: { ...launchCommandFor(process.platform, appPath), timeoutMs: 20_000 } },
});
```

Your app should treat `--connect-launch` as "started by Connect": start in the background without stealing focus, skip windows that need the user, and start the Inbox server as early as possible.

## The queue

Start the server with the host's queue so documents imported while the app was closed arrive at startup:

```ts
import { defaultQueueDir } from '@salutis-connect/native-bridge/host';

await serveInbox(inbox, { socketPath, queueDir: defaultQueueDir(), receiver, onQueueDrained: (r) => notify(r) });
```

Queued files are not encrypted (they wait in the user's app data directory, `0700`/`0600`). Drain them as soon as your vault is available.

### Mac App Store builds

A sandboxed app cannot write manifests into other apps' folders, and the browser cannot start a binary inside the sandbox in the usual way. This is unresolved (phase 0). Until it is, App Store builds should offer Local Folders only and say so.

## Store requirements

Add to your documents table: `sha256` (indexed), `source`, `source_document_id`, `imported_at`. The history (`record`) holds outcomes and error codes, never content.
