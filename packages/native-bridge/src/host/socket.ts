import os from 'node:os';
import path from 'node:path';

const safeUser = () => os.userInfo().username.replace(/[^A-Za-z0-9_-]/g, '_');

/** Per-user data directory of the receiving app (Salutis). */
export function appDataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Salutis');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Salutis');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'salutis');
}

/**
 * Where the receiving app (Salutis Desktop) listens. A Unix socket readable only
 * by the current user, or a Windows named pipe scoped to the user name.
 * No TCP port, no localhost HTTP server.
 */
export function defaultSocketPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.SALUTIS_CONNECT_SOCKET) return env.SALUTIS_CONNECT_SOCKET;
  if (platform === 'win32') return `\\\\.\\pipe\\salutis-connect-${safeUser()}`;
  if (platform === 'darwin') return path.join(appDataDir(env, platform), 'connect.sock');
  const runtime = env.XDG_RUNTIME_DIR || path.join(os.tmpdir(), `salutis-${safeUser()}`);
  return path.join(runtime, 'salutis-connect.sock');
}

/** Documents waiting for the receiver, when it could not be reached. Mode 0700. */
export function defaultQueueDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  return env.SALUTIS_CONNECT_QUEUE || path.join(appDataDir(env, platform), 'connect-queue');
}

/** Host settings written by the receiving app at install time (never by the browser). */
export function defaultHostConfigPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  return env.SALUTIS_CONNECT_HOST_CONFIG || path.join(appDataDir(env, platform), 'connect-host.json');
}
