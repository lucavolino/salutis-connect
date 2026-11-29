/**
 * Native Messaging framing: a 32-bit little-endian length, then UTF-8 JSON.
 * (Chrome documents "native byte order"; every platform it supports is little-endian.)
 * The same framing is used on the local socket between host and receiver.
 */
export function encodeFrame(message: unknown, maxBytes: number): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify(message));
  if (body.length > maxBytes) throw new RangeError(`Message of ${body.length} bytes exceeds the ${maxBytes}-byte limit`);
  const frame = new Uint8Array(4 + body.length);
  new DataView(frame.buffer).setUint32(0, body.length, true);
  frame.set(body, 4);
  return frame;
}

/** Incremental decoder: feed it chunks as they arrive, get whole messages out. */
export class FrameDecoder {
  #buffer = new Uint8Array(0);
  readonly #maxBytes: number;

  constructor(maxBytes: number) {
    this.#maxBytes = maxBytes;
  }

  push(chunk: Uint8Array): unknown[] {
    const merged = new Uint8Array(this.#buffer.length + chunk.length);
    merged.set(this.#buffer);
    merged.set(chunk, this.#buffer.length);
    this.#buffer = merged;

    const messages: unknown[] = [];
    while (this.#buffer.length >= 4) {
      const length = new DataView(this.#buffer.buffer, this.#buffer.byteOffset).getUint32(0, true);
      if (length > this.#maxBytes) throw new RangeError(`Incoming frame of ${length} bytes exceeds the ${this.#maxBytes}-byte limit`);
      if (this.#buffer.length < 4 + length) break;
      const body = this.#buffer.subarray(4, 4 + length);
      messages.push(JSON.parse(new TextDecoder().decode(body)));
      this.#buffer = this.#buffer.slice(4 + length);
    }
    return messages;
  }
}
