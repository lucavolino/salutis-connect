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
  constructor(message = 'Salutis Desktop is not reachable') {
    super(message);
    this.name = 'BridgeUnavailableError';
  }
}

type Pending = { resolve: (r: Response) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };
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

  constructor(connect: ConnectNative, options: { timeoutMs?: number } = {}) {
    this.#connect = connect;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
  }

  #ensurePort(): PortLike {
    if (this.#port) return this.#port;
    const port = this.#connect(HOST_NAME);
    port.onMessage.addListener((raw) => {
      const parsed = Response.safeParse(raw);
      if (!parsed.success || parsed.data.id === null) return;
      const pending = this.#pending.get(parsed.data.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.#pending.delete(parsed.data.id);
      pending.resolve(parsed.data);
    });
    port.onDisconnect.addListener(() => {
      this.#port = null;
      for (const [id, p] of this.#pending) {
        clearTimeout(p.timer);
        p.reject(new BridgeUnavailableError());
        this.#pending.delete(id);
      }
    });
    this.#port = port;
    return port;
  }

  request(message: WithoutId<Request>): Promise<Response> {
    const id = `${Date.now().toString(36)}-${(this.#counter++).toString(36)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new BridgeUnavailableError('Salutis Desktop did not answer in time'));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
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
