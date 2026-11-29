import { HOST_NAME, PROTOCOL_VERSION, Response, type Request } from '../protocol.js';

/** Minimal shape of chrome.runtime.Port, so this file needs no Chrome typings. */
export interface PortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(cb: (message: unknown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

export type ConnectNative = (hostName: string) => PortLike;

export class BridgeUnavailableError extends Error {
  /** 'host-missing': the native host is not installed (Salutis Desktop not installed). */
  readonly reason: 'host-missing' | 'unreachable';
  constructor(message = 'Salutis Desktop is not reachable', reason: 'host-missing' | 'unreachable' = 'unreachable') {
    super(message);
    this.name = 'BridgeUnavailableError';
    this.reason = reason;
  }
}

type Pending = {
  resolve: (r: Response) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  onProgress?: (stage: string) => void;
};
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

/**
 * Talks to the native host from the extension's service worker.
 * One port per client; requests are matched to responses by id.
 */
export class BridgeClient {
  #port: PortLike | null = null;
  #pending = new Map<string, Pending>();
  #counter = 0;
  readonly #connect: ConnectNative;
  readonly #timeoutMs: number;

  readonly #lastError: () => string | undefined;

  /** lastError: pass () => chrome.runtime.lastError?.message, read when the port disconnects. */
  constructor(connect: ConnectNative, options: { timeoutMs?: number; lastError?: () => string | undefined } = {}) {
    this.#connect = connect;
    // Longer than the host's launch wait (20 s by default), so a slow app start is not reported as a failure.
    this.#timeoutMs = options.timeoutMs ?? 45_000;
    this.#lastError = options.lastError ?? (() => undefined);
  }

  #ensurePort(): PortLike {
    if (this.#port) return this.#port;
    const port = this.#connect(HOST_NAME);
    port.onMessage.addListener((raw) => {
      const parsed = Response.safeParse(raw);
      if (!parsed.success || parsed.data.id === null) return;
      const pending = this.#pending.get(parsed.data.id);
      if (!pending) return;
      if (parsed.data.type === 'progress') {
        // Still working (e.g. starting Salutis): report it and give the request a fresh timeout.
        pending.onProgress?.(parsed.data.stage);
        clearTimeout(pending.timer);
        pending.timer = this.#timeout(parsed.data.id, pending.reject);
        return;
      }
      clearTimeout(pending.timer);
      this.#pending.delete(parsed.data.id);
      pending.resolve(parsed.data);
    });
    port.onDisconnect.addListener(() => {
      this.#port = null;
      const message = this.#lastError() ?? '';
      const reason = /not found|not installed|specified native messaging host/i.test(message) ? 'host-missing' : 'unreachable';
      for (const [id, p] of this.#pending) {
        clearTimeout(p.timer);
        p.reject(new BridgeUnavailableError(reason === 'host-missing' ? 'Salutis Desktop is not installed' : undefined, reason));
        this.#pending.delete(id);
      }
    });
    this.#port = port;
    return port;
  }

  #timeout(id: string, reject: (e: Error) => void) {
    return setTimeout(() => {
      this.#pending.delete(id);
      reject(new BridgeUnavailableError('Salutis Desktop did not answer in time'));
    }, this.#timeoutMs);
  }

  /** Resolves with the final response; `progress` messages go to onProgress. */
  request(message: WithoutId<Request>, options: { onProgress?: (stage: string) => void } = {}): Promise<Response> {
    const id = `${Date.now().toString(36)}-${(this.#counter++).toString(36)}`;
    return new Promise((resolve, reject) => {
      const timer = this.#timeout(id, reject);
      this.#pending.set(id, { resolve, reject, timer, ...(options.onProgress ? { onProgress: options.onProgress } : {}) });
      try {
        this.#ensurePort().postMessage({ ...message, id });
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(new BridgeUnavailableError(error instanceof Error ? error.message : undefined));
      }
    });
  }

  hello() {
    return this.request({ type: 'hello', protocol: PROTOCOL_VERSION });
  }

  close() {
    this.#port?.disconnect();
    this.#port = null;
  }
}
