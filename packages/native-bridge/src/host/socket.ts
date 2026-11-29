import os from 'node:os';
import path from 'node:path';

/**
 * Where the receiving app (Salutis Desktop) listens. A Unix socket readable only
 * by the current user, or a Windows named pipe scoped to the user name.
 * No TCP port, no localhost HTTP server.
 */
export function defaultSocketPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.SALUTIS_CONNECT_SOCKET) return env.SALUTIS_CONNECT_SOCKET;
  const user = os.userInfo().username.replace(/[^A-Za-z0-9_-]/g, '_');
  if (platform === 'win32') return `\\\\.\\pipe\\salutis-connect-${user}`;
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Salutis', 'connect.sock');
  const runtime = env.XDG_RUNTIME_DIR || path.join(os.tmpdir(), `salutis-${user}`);
  return path.join(runtime, 'salutis-connect.sock');
}
