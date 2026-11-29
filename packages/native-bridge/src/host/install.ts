import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOST_NAME } from '../protocol.js';
import { writeHostConfig, type HostConfig } from './config.js';
import { defaultHostConfigPath } from './socket.js';
import type { z } from 'zod';

export type Browser = 'chrome' | 'chromium' | 'edge' | 'brave';

export interface HostManifest {
  name: string;
  description: string;
  path: string;
  type: 'stdio';
  allowed_origins: string[];
}

/** Extension IDs are 32 characters a–p. Only listed IDs can start the host. */
export function hostManifest(hostExecutable: string, extensionIds: string[]): HostManifest {
  for (const id of extensionIds) {
    if (!/^[a-p]{32}$/.test(id)) throw new Error(`Invalid extension id: ${id}`);
  }
  if (!path.isAbsolute(hostExecutable)) throw new Error('The host path must be absolute');
  return {
    name: HOST_NAME,
    description: 'Salutis Connect native host',
    path: hostExecutable,
    type: 'stdio',
    allowed_origins: extensionIds.map((id) => `chrome-extension://${id}/`),
  };
}

const MAC: Record<Browser, string> = {
  chrome: 'Google/Chrome',
  chromium: 'Chromium',
  edge: 'Microsoft Edge',
  brave: 'BraveSoftware/Brave-Browser',
};
const LINUX: Record<Browser, string> = {
  chrome: 'google-chrome',
  chromium: 'chromium',
  edge: 'microsoft-edge',
  brave: 'BraveSoftware/Brave-Browser',
};
const WINDOWS_KEY: Record<Browser, string> = {
  chrome: 'Software\\Google\\Chrome\\NativeMessagingHosts',
  chromium: 'Software\\Chromium\\NativeMessagingHosts',
  edge: 'Software\\Microsoft\\Edge\\NativeMessagingHosts',
  brave: 'Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts',
};

/** Per-user manifest directory (macOS, Linux). On Windows the manifest can live anywhere; a registry key points to it. */
export function manifestDirectory(browser: Browser, platform: NodeJS.Platform = process.platform, home = os.homedir()): string | null {
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', MAC[browser], 'NativeMessagingHosts');
  if (platform === 'linux') return path.join(home, '.config', LINUX[browser], 'NativeMessagingHosts');
  return null;
}

/** The HKCU registry key whose default value must be the manifest path (Windows). */
export function windowsRegistryKey(browser: Browser): string {
  return `HKCU\\${WINDOWS_KEY[browser]}\\${HOST_NAME}`;
}

/**
 * Writes the manifest for each browser on macOS/Linux. On Windows writes it to
 * `windowsManifestDir` and returns the registry keys the installer must set.
 */
export function installHostManifests(options: {
  hostExecutable: string;
  extensionIds: string[];
  browsers?: Browser[];
  platform?: NodeJS.Platform;
  home?: string;
  windowsManifestDir?: string;
  /** Host settings (how to start the app, queue limits). Written to the user's app data directory. */
  hostConfig?: z.input<typeof HostConfig>;
  hostConfigPath?: string;
}): { written: string[]; registry: { key: string; value: string }[] } {
  if (options.hostConfig) writeHostConfig(options.hostConfigPath ?? defaultHostConfigPath(), options.hostConfig);
  const { platform = process.platform, browsers = ['chrome', 'chromium', 'edge', 'brave'] } = options;
  const manifest = JSON.stringify(hostManifest(options.hostExecutable, options.extensionIds), null, 2);
  const written: string[] = [];
  const registry: { key: string; value: string }[] = [];

  if (platform === 'win32') {
    if (!options.windowsManifestDir) throw new Error('windowsManifestDir is required on Windows');
    fs.mkdirSync(options.windowsManifestDir, { recursive: true });
    const file = path.join(options.windowsManifestDir, `${HOST_NAME}.json`);
    fs.writeFileSync(file, manifest);
    written.push(file);
    for (const b of browsers) registry.push({ key: windowsRegistryKey(b), value: file });
    return { written, registry };
  }

  for (const b of browsers) {
    const dir = manifestDirectory(b, platform, options.home);
    if (!dir) continue;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${HOST_NAME}.json`);
    fs.writeFileSync(file, manifest, { mode: 0o644 });
    written.push(file);
  }
  return { written, registry };
}
