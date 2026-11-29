import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Reads a synthetic fixture by path relative to this folder. */
export function fixture(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
}
