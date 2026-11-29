// A stand-in for Salutis Desktop, started by the native host in e2e tests.
// Serves the Inbox on the socket, drains the queue, and logs what it received.
import fs from 'node:fs';
import { Inbox, MemoryInboxStore } from '../../../packages/inbox/dist/index.js';
import { serveInbox } from '../../../packages/inbox/dist/node/index.js';

const { SALUTIS_CONNECT_SOCKET: socketPath, SALUTIS_CONNECT_QUEUE: queueDir, FAKE_RECEIVER_LOG: logFile } = process.env;
const store = new MemoryInboxStore();
const inbox = new Inbox({
  store,
  sink: async (file) => fs.appendFileSync(logFile, `${JSON.stringify({ fileName: file.fileName, source: file.source, id: file.sourceDocumentId })}\n`),
});
await new Promise((r) => setTimeout(r, 800)); // a real app takes a moment to start
await serveInbox(inbox, { socketPath, queueDir, receiver: { name: 'Salutis (fake)', version: '0.0.0' } });
setTimeout(() => process.exit(0), 30_000).unref();
