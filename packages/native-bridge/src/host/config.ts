import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * How the host may start the receiving app. Written by the app's installer into
 * the user's app data directory. The browser never chooses what gets launched:
 * a page can only ask to import a document, and the host decides what to do.
 */
export const HostConfig = z
  .object({
    launch: z
      .object({
        /** Absolute path of the program to run, e.g. /usr/bin/open or C:\\…\\Salutis.exe. */
        command: z.string().refine((p) => path.isAbsolute(p), 'command must be an absolute path'),
        args: z.array(z.string()).max(16).default([]),
        /** How long to wait for the receiver's socket after launching. */
        timeoutMs: z.number().int().min(1000).max(60_000).default(20_000),
      })
      .strict()
      .optional(),
    /** Turn off automatic launch while keeping the queue. */
    autoLaunch: z.boolean().default(true),
    /** Limits on the local queue, so a stuck receiver can never fill the disk. */
    queue: z
      .object({
        maxItems: z.number().int().min(1).max(10_000).default(200),
        maxBytes: z.number().int().min(1).default(512 * 1024 * 1024),
      })
      .strict()
      .default({ maxItems: 200, maxBytes: 512 * 1024 * 1024 }),
  })
  .strict();

export type HostConfig = z.infer<typeof HostConfig>;

/** Missing or invalid config means: no automatic launch, queue with default limits. */
export function loadHostConfig(file: string, log: (line: string) => void = () => {}): HostConfig {
  try {
    return HostConfig.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') log('host config is invalid; automatic launch disabled');
    return HostConfig.parse({});
  }
}

export function writeHostConfig(file: string, config: z.input<typeof HostConfig>): void {
  const valid = HostConfig.parse(config);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 });
}

/** Typical launch commands, for installers. */
export function launchCommandFor(platform: NodeJS.Platform, appPath: string): { command: string; args: string[] } {
  // macOS: `open -g` starts the app without stealing focus from the browser.
  if (platform === 'darwin') return { command: '/usr/bin/open', args: ['-g', '-a', appPath, '--args', '--connect-launch'] };
  return { command: appPath, args: ['--connect-launch'] };
}
