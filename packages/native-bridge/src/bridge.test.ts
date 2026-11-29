import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { FrameDecoder, MAX_FROM_HOST_BYTES, encodeFrame } from './index.js';
import { BridgeClient, BridgeUnavailableError, type PortLike } from './extension/index.js';
import { hostManifest, installHostManifests, manifestDirectory, windowsRegistryKey } from './host/install.js';
import { runRelay } from './host/relay.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('framing', () => {
  it('round-trips messages split across arbitrary chunks', () => {
    const a = encodeFrame({ n: 1 }, 1000);
    const b = encodeFrame({ s: 'è'.repeat(50) }, 1000);
    const all = new Uint8Array([...a, ...b]);
    const decoder = new FrameDecoder(1000);
    const out: unknown[] = [];
    for (let i = 0; i < all.length; i += 7) out.push(...decoder.push(all.subarray(i, i + 7)));
    expect(out).toEqual([{ n: 1 }, { s: 'è'.repeat(50) }]);
  });

  it('refuses to encode beyond the limit', () => {
    expect(() => encodeFrame({ s: 'x'.repeat(2000) }, 1000)).toThrow(RangeError);
  });

  it('refuses oversized incoming frames before buffering them', () => {
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, 10_000, true);
    expect(() => new FrameDecoder(1000).push(header)).toThrow(RangeError);
  });
});

function fakePort(answer: (msg: any) => unknown | undefined) {
  const listeners: { msg: ((m: unknown) => void)[]; disc: (() => void)[] } = { msg: [], disc: [] };
  const port: PortLike & { drop(): void } = {
    postMessage(m) {
      const r = answer(m);
      if (r !== undefined) queueMicrotask(() => listeners.msg.forEach((l) => l(r)));
    },
    disconnect() {},
    onMessage: { addListener: (cb) => listeners.msg.push(cb) },
    onDisconnect: { addListener: (cb) => listeners.disc.push(cb) },
    drop: () => listeners.disc.forEach((l) => l()),
  };
  return port;
}

describe('BridgeClient', () => {
  it('matches responses to requests', async () => {
    const port = fakePort((m) => ({ type: 'hello', id: m.id, protocol: 1, receiver: { name: 'Test', version: '1' } }));
    const client = new BridgeClient(() => port);
    await expect(client.hello()).resolves.toMatchObject({ type: 'hello', receiver: { name: 'Test' } });
  });

  it('rejects pending requests when the host goes away', async () => {
    const port = fakePort(() => undefined);
    const client = new BridgeClient(() => port);
    const pending = client.hello();
    port.drop();
    await expect(pending).rejects.toBeInstanceOf(BridgeUnavailableError);
  });

  it('times out', async () => {
    const client = new BridgeClient(() => fakePort(() => undefined), { timeoutMs: 10 });
    await expect(client.hello()).rejects.toThrow(/in time/);
  });
});

describe('relay', () => {
  it('answers receiver-unavailable when Salutis is not running', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const done = runRelay({ input, output, socketPath: path.join(os.tmpdir(), `missing-${Date.now()}.sock`) });
    input.write(encodeFrame({ type: 'hello', id: 'a', protocol: 1 }, 1000));
    const decoder = new FrameDecoder(MAX_FROM_HOST_BYTES);
    const [reply] = await new Promise<unknown[]>((resolve) => output.on('data', (c) => resolve(decoder.push(c))));
    expect(reply).toMatchObject({ type: 'error', id: 'a', code: 'receiver-unavailable' });
    input.end();
    await done;
  });

  it('rejects requests with unexpected fields', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    void runRelay({ input, output, socketPath: '/nonexistent' });
    input.write(encodeFrame({ type: 'hello', id: 'b', protocol: 1, cookie: 'x' }, 1000));
    const decoder = new FrameDecoder(MAX_FROM_HOST_BYTES);
    const [reply] = await new Promise<unknown[]>((resolve) => output.on('data', (c) => resolve(decoder.push(c))));
    expect(reply).toMatchObject({ type: 'error', id: 'b', code: 'invalid-request' });
    input.end();
  });
});

describe('host manifest', () => {
  const id = 'abcdefghijklmnopabcdefghijklmnop';

  it('limits allowed origins to the given extension ids', () => {
    expect(hostManifest('/opt/salutis/host', [id]).allowed_origins).toEqual([`chrome-extension://${id}/`]);
    expect(() => hostManifest('/opt/salutis/host', ['*'])).toThrow();
    expect(() => hostManifest('relative/host', [id])).toThrow();
  });

  it('knows the per-user directories', () => {
    expect(manifestDirectory('chrome', 'darwin', '/Users/u')).toBe('/Users/u/Library/Application Support/Google/Chrome/NativeMessagingHosts');
    expect(manifestDirectory('edge', 'linux', '/home/u')).toBe('/home/u/.config/microsoft-edge/NativeMessagingHosts');
    expect(windowsRegistryKey('chrome')).toBe('HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\app.salutis.connect');
  });

  it('writes one manifest per browser', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
    const { written } = installHostManifests({ hostExecutable: '/opt/host', extensionIds: [id], platform: 'linux', home, browsers: ['chrome', 'brave'] });
    expect(written).toHaveLength(2);
    expect(JSON.parse(fs.readFileSync(written[0]!, 'utf8')).name).toBe('app.salutis.connect');
  });
});
