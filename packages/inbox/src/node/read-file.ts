import fs from 'node:fs/promises';
import path from 'node:path';
import { ImportError } from '@salutis-connect/core';
import type { FileReader } from '../inbox.js';

/**
 * Node file reader for path payloads: resolves symlinks first, then checks the
 * real path against the allowed folders, so a link cannot smuggle in a file
 * from elsewhere.
 */
export function nodeFileReader(options: { allowedRoots?: () => string[] | undefined } = {}): FileReader {
  return async (filePath, maxBytes) => {
    const real = await fs.realpath(filePath).catch(() => {
      throw new ImportError('file-unreadable', 'File not found');
    });
    const roots = options.allowedRoots?.();
    if (roots) {
      const inside = roots.some((r) => {
        const root = path.resolve(r);
        return real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
      });
      if (!inside) throw new ImportError('file-unreadable', 'File is outside the allowed folders');
    }
    const stat = await fs.stat(real);
    if (!stat.isFile()) throw new ImportError('file-unreadable', 'Not a regular file');
    if (stat.size > maxBytes) throw new ImportError('too-large', `File exceeds ${maxBytes} bytes`);
    return new Uint8Array(await fs.readFile(real)).slice();
  };
}
