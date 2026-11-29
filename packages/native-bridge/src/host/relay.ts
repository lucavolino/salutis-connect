import net from 'node:net';
import type { Readable, Writable } from 'node:stream';
import { FrameDecoder, encodeFrame } from '../framing.js';
import { MAX_FROM_HOST_BYTES, MAX_TO_HOST_BYTES, Request, Response } from '../protocol.js';

export interface RelayOptions {
  input: Readable;
  output: Writable;
  socketPath: string;
  /** For tests: replace net.connect. */
  connect?: (path: string) => net.Socket;
  log?: (line: string) => void;
}

/**
 * The native host: Chrome starts it, speaks framed JSON on stdio, and the host
 * relays validated messages to the receiver over the local socket.
 * It validates in both directions, so neither side can push unexpected fields
 * through it, and it never writes payloads to disk or logs.
 */
export function runRelay({ input, output, socketPath, connect = (p) => net.connect(p), log = () => {} }: RelayOptions): Promise<void> {
  const fromBrowser = new FrameDecoder(MAX_TO_HOST_BYTES);
  const fromReceiver = new FrameDecoder(MAX_TO_HOST_BYTES);
  let socket: net.Socket | null = null;
  let socketFailed = false;
  const queue: Request[] = [];

  const reply = (message: Response) => {
    const checked = Response.safeParse(message);
    if (!checked.success) {
      log('dropped an invalid response from the receiver');
      return;
    }
    output.write(encodeFrame(checked.data, MAX_FROM_HOST_BYTES));
  };
  const unavailable = (id: string | null) =>
    reply({ type: 'error', id, code: 'receiver-unavailable', message: 'Salutis Desktop is not running or not reachable.' });

  const openSocket = () => {
    if (socket || socketFailed) return;
    socket = connect(socketPath);
    socket.on('connect', () => {
      for (const req of queue.splice(0)) socket!.write(encodeFrame(req, MAX_TO_HOST_BYTES));
    });
    socket.on('data', (chunk: Buffer) => {
      try {
        for (const msg of fromReceiver.push(chunk)) reply(msg as Response);
      } catch {
        log('receiver sent an oversized or malformed frame');
        socket?.destroy();
      }
    });
    socket.on('error', () => {
      socketFailed = true;
      for (const req of queue.splice(0)) unavailable(req.id);
    });
    socket.on('close', () => {
      socket = null;
    });
  };

  return new Promise((resolve) => {
    input.on('data', (chunk: Buffer) => {
      let messages: unknown[];
      try {
        messages = fromBrowser.push(chunk);
      } catch {
        unavailable(null);
        input.destroy();
        return;
      }
      for (const raw of messages) {
        const parsed = Request.safeParse(raw);
        if (!parsed.success) {
          const id = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : null;
          reply({ type: 'error', id, code: 'invalid-request', message: 'The request does not match the protocol.' });
          continue;
        }
        if (socketFailed) {
          unavailable(parsed.data.id);
          continue;
        }
        if (socket && !socket.connecting) socket.write(encodeFrame(parsed.data, MAX_TO_HOST_BYTES));
        else {
          queue.push(parsed.data);
          openSocket();
        }
      }
    });
    input.on('end', () => {
      socket?.end();
      resolve();
    });
    input.on('close', () => resolve());
  });
}
