import net from 'node:net';
import type { Readable, Writable } from 'node:stream';
import { FrameDecoder, encodeFrame } from '../framing.js';
import { MAX_FROM_HOST_BYTES, MAX_TO_HOST_BYTES, Request, Response } from '../protocol.js';
import { QueueFullError, enqueue, type QueueLimits } from './queue.js';

export interface RelayOptions {
  input: Readable;
  output: Writable;
  socketPath: string;
  /** Starts the receiver and resolves true once its socket accepts connections. */
  launch?: () => Promise<boolean>;
  /** Where to keep imports when the receiver cannot be reached. Without it, imports fail as before. */
  queueDir?: string;
  queueLimits?: QueueLimits;
  /** For tests: replace net.connect. */
  connect?: (path: string) => net.Socket;
  log?: (line: string) => void;
  /** After a failed launch, do not try again for this long. */
  relaunchCooldownMs?: number;
}

/**
 * The native host: the browser starts it and speaks framed JSON on stdio; the
 * host relays validated messages to the receiver over the local socket.
 *
 * When the receiver is not running:
 *  1. an IMPORT request (never a status query, so visiting a portal never
 *     opens an app) makes the host start the receiver and wait for it;
 *  2. if it still cannot be reached, imports go to the local queue and the
 *     answer is `queued`; other requests get `receiver-unavailable`.
 */
export function runRelay(options: RelayOptions): Promise<void> {
  const { input, output, socketPath, connect = (p) => net.connect(p), log = () => {} } = options;
  const limits = options.queueLimits ?? { maxItems: 200, maxBytes: 512 * 1024 * 1024 };
  const cooldown = options.relaunchCooldownMs ?? 60_000;
  const fromBrowser = new FrameDecoder(MAX_TO_HOST_BYTES);

  let socket: net.Socket | null = null;
  let state: 'idle' | 'connecting' | 'launching' | 'connected' = 'idle';
  let lastLaunchFailure = 0;
  const waiting: Request[] = [];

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

  /** Last resort when the receiver cannot be reached. */
  const fallback = (req: Request) => {
    if (req.type !== 'import' || !options.queueDir) return unavailable(req.id);
    try {
      enqueue(options.queueDir, req.payload, limits);
      reply({ type: 'import', id: req.id, outcome: 'queued' });
    } catch (error) {
      if (error instanceof QueueFullError) reply({ type: 'error', id: req.id, code: 'queue-full', message: 'Too many documents are waiting for Salutis.' });
      else {
        log('could not write to the queue');
        unavailable(req.id);
      }
    }
  };

  const tryConnect = () =>
    new Promise<net.Socket | null>((resolve) => {
      const s = connect(socketPath);
      s.once('connect', () => {
        s.removeAllListeners('error');
        resolve(s);
      });
      s.once('error', () => {
        s.destroy();
        resolve(null);
      });
    });

  const attach = (s: net.Socket) => {
    const decoder = new FrameDecoder(MAX_TO_HOST_BYTES);
    socket = s;
    state = 'connected';
    s.on('data', (chunk: Buffer) => {
      try {
        for (const msg of decoder.push(chunk)) reply(msg as Response);
      } catch {
        log('receiver sent an oversized or malformed frame');
        s.destroy();
      }
    });
    s.on('error', () => s.destroy());
    s.on('close', () => {
      if (socket === s) {
        socket = null;
        state = 'idle'; // the receiver quit: the next request reconnects (and may relaunch)
      }
    });
    for (const req of waiting.splice(0)) s.write(encodeFrame(req, MAX_TO_HOST_BYTES));
  };

  const ensureConnection = async () => {
    if (state !== 'idle') return;
    state = 'connecting';
    const direct = await tryConnect();
    if (direct) return attach(direct);

    const wantsLaunch = waiting.some((r) => r.type === 'import');
    const canLaunch = options.launch && Date.now() - lastLaunchFailure > cooldown;
    if (wantsLaunch && canLaunch) {
      state = 'launching';
      for (const req of waiting) if (req.type === 'import') reply({ type: 'progress', id: req.id, stage: 'launching-receiver' });
      const ready = await options.launch!().catch(() => false);
      const after = ready ? await tryConnect() : null;
      if (after) return attach(after);
      lastLaunchFailure = Date.now();
      log('receiver did not start in time');
    }
    state = 'idle';
    for (const req of waiting.splice(0)) fallback(req);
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
        if (state === 'connected' && socket) {
          socket.write(encodeFrame(parsed.data, MAX_TO_HOST_BYTES));
        } else {
          if (state === 'launching' && parsed.data.type === 'import') reply({ type: 'progress', id: parsed.data.id, stage: 'launching-receiver' });
          waiting.push(parsed.data);
          void ensureConnection();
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
