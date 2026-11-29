import { spawn } from 'node:child_process';
import net from 'node:net';
import type { HostConfig } from './config.js';

/** True once something accepts connections on the socket. */
export function canConnect(socketPath: string, connect: (p: string) => net.Socket = (p) => net.connect(p)): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(socketPath);
    const done = (ok: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export async function waitForSocket(
  socketPath: string,
  timeoutMs: number,
  options: { intervalMs?: number; connect?: (p: string) => net.Socket } = {},
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await canConnect(socketPath, options.connect)) return true;
    await new Promise((r) => setTimeout(r, options.intervalMs ?? 250));
  }
  return false;
}

export type Spawner = (command: string, args: string[]) => void;

/**
 * The host often runs inside the app's own Electron binary with
 * ELECTRON_RUN_AS_NODE=1. Passing that on would start the app as plain Node.
 */
export function launchEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _drop, ...rest } = env;
  return rest;
}

/** Starts the receiver detached, so it outlives the host (which the browser may kill at any time). */
export const defaultSpawner: Spawner = (command, args) => {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, env: launchEnv() });
  child.on('error', () => {});
  child.unref();
};

/**
 * Starts the receiving app if the config allows it and waits for its socket.
 * Only the command from the host config is ever run.
 */
export async function launchReceiver(
  config: HostConfig,
  socketPath: string,
  options: { spawner?: Spawner; connect?: (p: string) => net.Socket; intervalMs?: number } = {},
): Promise<boolean> {
  if (!config.autoLaunch || !config.launch) return false;
  try {
    (options.spawner ?? defaultSpawner)(config.launch.command, config.launch.args);
  } catch {
    return false;
  }
  return waitForSocket(socketPath, config.launch.timeoutMs, options);
}
