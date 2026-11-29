import { describe, expect, it } from 'vitest';
import { ImportPayload, fromBase64, looksLikePdf, sha256Hex, toBase64 } from './index.js';

const pdf = new TextEncoder().encode('%PDF-1.7\n%synthetic\n');

describe('sha256Hex', () => {
  it('matches the known digest of "abc"', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('looksLikePdf', () => {
  it('accepts a PDF header', () => expect(looksLikePdf(pdf)).toBe(true));
  it('accepts a header after a little leading junk', () => {
    expect(looksLikePdf(new Uint8Array([0xef, 0xbb, 0xbf, ...pdf]))).toBe(true);
  });
  it('rejects HTML disguised as PDF', () => {
    expect(looksLikePdf(new TextEncoder().encode('<html>login</html>'))).toBe(false);
  });
  it('rejects empty input', () => expect(looksLikePdf(new Uint8Array())).toBe(false));
});

describe('base64', () => {
  it('round-trips binary data', () => {
    const data = new Uint8Array(70_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(data))).toEqual(data);
  });
});

describe('ImportPayload', () => {
  const base = {
    source: 'fse-lazio',
    fileName: 'emocromo.pdf',
    mimeType: 'application/pdf',
    sha256: 'a'.repeat(64),
  } as const;

  it('accepts a path payload', () => {
    expect(ImportPayload.safeParse({ ...base, kind: 'path', path: '/tmp/x.pdf' }).success).toBe(true);
  });
  it('rejects unknown fields, so nothing unexpected travels', () => {
    expect(ImportPayload.safeParse({ ...base, kind: 'path', path: '/x', cookie: 'abc' }).success).toBe(false);
  });
  it('rejects non-PDF mime types', () => {
    expect(ImportPayload.safeParse({ ...base, mimeType: 'text/html', kind: 'path', path: '/x' }).success).toBe(false);
  });
  it('rejects hints with free-form dates', () => {
    expect(
      ImportPayload.safeParse({ ...base, kind: 'path', path: '/x', hints: { date: '25/11/2026' } }).success,
    ).toBe(false);
  });
});
