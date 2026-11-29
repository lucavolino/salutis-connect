import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { HostConfig, launchCommandFor, loadHostConfig, writeHostConfig } from './host/config.js';
import { launchEnv, launchReceiver, waitForSocket } from './host/launcher.js';
import { QueueFullError, enqueue, listQueue, readQueued } from './host/queue.js';
import { BridgeClient, type PortLike } from './extension/index.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nb-'));
const payload = { kind: 'bytes', source: 'fse-lazio', fileName: 'a.pdf', mimeType: 'application/pdf', sha256: 'a'.repeat(64), dataBase64: 'JVBERi0=' } as const;

describe('host config', () => {
  it('defaults to no automatic launch', () => {
    const config = loadHostConfig(path.join(tmp(), 'missing.json'));
    expect(config.launch).toBeUndefined();
    expect(config.autoLaunch).toBe(true);
  });
  it('rejects a relative launch command', () => {
    expect(() => HostConfig.parse({ launch: { command: 'salutis' } })).toThrow();
  });
  it('treats an invalid file as no launch, and says so', () => {
    const file = path.join(tmp(), 'c.json');
    fs.writeFileSync(file, '{"launch": {"command": "rm"}}');
    const log = vi.fn();
    expect(loadHostConfig(file, log).launch).toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
  it('round-trips with private permissions', () => {
    const file = path.join(tmp(), 'sub', 'c.json');
    writeHostConfig(file, { launch: launchCommandFor('darwin', '/Applications/Salutis.app') });
    expect(loadHostConfig(file).launch).toMatchObject({ command: '/usr/bin/open', args: ['-g', '-a', '/Applications/Salutis.app', '--args', '--connect-launch'] });
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe('launcher', () => {
  it('does nothing without a launch command or with autoLaunch off', async () => {
    const spawner = vi.fn();
    expect(await launchReceiver(HostConfig.parse({}), '/x', { spawner })).toBe(false);
    expect(await launchReceiver(HostConfig.parse({ autoLaunch: false, launch: { command: '/bin/true' } }), '/x', { spawner })).toBe(false);
    expect(spawner).not.toHaveBeenCalled();
  });
  it('runs exactly the configured command and waits for the socket', async () => {
    const spawner = vi.fn();
    const config = HostConfig.parse({ launch: { command: '/opt/Salutis/salutis', args: ['--connect-launch'], timeoutMs: 1000 } });
    expect(await launchReceiver(config, path.join(tmp(), 'none.sock'), { spawner, intervalMs: 50 })).toBe(false);
    expect(spawner).toHaveBeenCalledWith('/opt/Salutis/salutis', ['--connect-launch']);
  });
  it('does not pass ELECTRON_RUN_AS_NODE on to the app it starts', () => {
    expect(launchEnv({ ELECTRON_RUN_AS_NODE: '1', HOME: '/h' })).toEqual({ HOME: '/h' });
  });
  it('waitForSocket gives up after the timeout', async () => {
    const start = Date.now();
    expect(await waitForSocket(path.join(tmp(), 'none.sock'), 300, { intervalMs: 50 })).toBe(false);
    expect(Date.now() - start).toBeGreaterThanOrEqual(280);
  });
});

describe('queue', () => {
  it('stores validated payloads, privately', () => {
    const dir = path.join(tmp(), 'q');
    const file = enqueue(dir, payload, { maxItems: 10, maxBytes: 1e6 });
    expect(listQueue(dir)).toEqual([file]);
    expect(readQueued(file)).toEqual(payload);
    if (process.platform !== 'win32') {
      expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
  });
  it('refuses payloads that are not valid', () => {
    expect(() => enqueue(tmp(), { ...payload, cookie: 'x' } as never, { maxItems: 10, maxBytes: 1e6 })).toThrow();
  });
  it('enforces item and size limits', () => {
    const dir = tmp();
    enqueue(dir, payload, { maxItems: 1, maxBytes: 1e6 });
    expect(() => enqueue(dir, payload, { maxItems: 1, maxBytes: 1e6 })).toThrow(QueueFullError);
    expect(() => enqueue(tmp(), payload, { maxItems: 10, maxBytes: 10 })).toThrow(QueueFullError);
  });
  it('ignores temporary and foreign files', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, '.123.json.tmp'), '{}');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    expect(listQueue(dir)).toEqual([]);
  });
});

describe('BridgeClient progress', () => {
  it('reports progress and keeps waiting for the final answer', async () => {
    let listener: (m: unknown) => void = () => {};
    const port: PortLike = {
      postMessage(m: any) {
        setTimeout(() => listener({ type: 'progress', id: m.id, stage: 'launching-receiver' }), 30);
        setTimeout(() => listener({ type: 'import', id: m.id, outcome: 'imported' }), 60);
      },
      disconnect() {},
      onMessage: { addListener: (cb) => (listener = cb) },
      onDisconnect: { addListener: () => {} },
    };
    const onProgress = vi.fn();
    // 40 ms timeout: the answer at 60 ms only arrives in time because progress at 30 ms resets it (to 70 ms).
    const client = new BridgeClient(() => port, { timeoutMs: 40 });
    await expect(client.request({ type: 'import', payload }, { onProgress })).resolves.toEqual({ type: 'import', id: expect.any(String), outcome: 'imported' });
    expect(onProgress).toHaveBeenCalledWith('launching-receiver');
  });
});
