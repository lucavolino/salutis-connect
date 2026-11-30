import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ImportError } from '@salutis-connect/core';
import { FrameDecoder, MAX_TO_HOST_BYTES, PROTOCOL_VERSION, Request, encodeFrame, type Response } from '@salutis-connect/native-bridge';
import type { Inbox } from '../inbox.js';
import { drainQueue, type DrainResult } from './queue.js';

/**
 * Listens on the local socket the native host connects to. Runs inside the
 * receiving app (Salutis Desktop main process).
 */
export interface ServeInboxOptions {
  socketPath: string;
  receiver: { name: string; version: string };
  /** The native host's queue. Drained once the server listens, and again whenever the host connects. */
  queueDir?: string;
  onQueueDrained?: (result: DrainResult) => void;
  /** The extension said hello through the host: it is installed and can reach the app. */
  onHello?: () => void;
}

export async function serveInbox(inbox: Inbox, options: ServeInboxOptions): Promise<net.Server> {
  const { socketPath } = options;
  let draining: Promise<void> | null = null;
  const drain = () => {
    if (!options.queueDir || draining) return draining;
    draining = drainQueue(inbox, options.queueDir)
      .then((r) => {
        if (r.imported + r.duplicate + r.discarded > 0) options.onQueueDrained?.(r);
      })
      .catch(() => {})
      .finally(() => {
        draining = null;
      });
    return draining;
  };
  if (process.platform !== 'win32') {
    fs.mkdirSync(path.dirname(socketPath), { recursive: true, mode: 0o700 });
    if (fs.existsSync(socketPath)) fs.unlinkSync(socketPath); // stale socket from a crash
  }

  const server = net.createServer((socket) => {
    void drain(); // a host connecting may have queued items moments before the app was ready
    const decoder = new FrameDecoder(MAX_TO_HOST_BYTES);
    const send = (r: Response) => socket.write(encodeFrame(r, 1024 * 1024));

    socket.on('data', async (chunk: Buffer) => {
      let messages: unknown[];
      try {
        messages = decoder.push(chunk);
      } catch {
        socket.destroy();
        return;
      }
      for (const raw of messages) {
        const parsed = Request.safeParse(raw);
        if (!parsed.success) {
          send({ type: 'error', id: null, code: 'invalid-request', message: 'The request does not match the protocol.' });
          continue;
        }
        const req = parsed.data;
        try {
          if (req.type === 'hello') options.onHello?.();
          if (req.type === 'hello') send({ type: 'hello', id: req.id, protocol: PROTOCOL_VERSION, receiver: options.receiver });
          else if (req.type === 'status') send({ type: 'status', id: req.id, imported: await inbox.importedSourceDocuments(req.source, req.sourceDocumentIds) });
          else send({ type: 'import', id: req.id, outcome: await inbox.import(req.payload, { reimport: req.reimport ?? false }) });
        } catch (error) {
          const code = error instanceof ImportError ? error.code : 'internal';
          const message = error instanceof ImportError ? error.message : 'Import failed';
          send({ type: 'error', id: req.id, code, message });
        }
      }
    });
    socket.on('error', () => socket.destroy());
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => resolve());
  });
  if (process.platform !== 'win32') fs.chmodSync(socketPath, 0o600);
  await drain();
  return server;
}
