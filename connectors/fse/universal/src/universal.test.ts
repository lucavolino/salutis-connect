import { describe, expect, it } from 'vitest';
import { ImportPayload } from '@salutis-connect/core';
import { shouldOffer, toPathPayload } from './index.js';

const base = { id: 1, filename: '/Users/u/Downloads/referto.pdf', state: 'complete', mime: 'application/pdf', url: 'https://portale.example.it/doc?token=secret' };

describe('shouldOffer', () => {
  it('offers finished PDFs', () => expect(shouldOffer(base)).toBe(true));
  it('waits for completion', () => expect(shouldOffer({ ...base, state: 'in_progress' })).toBe(false));
  it('ignores incognito downloads', () => expect(shouldOffer({ ...base, incognito: true })).toBe(false));
  it('ignores non-PDFs', () => expect(shouldOffer({ ...base, filename: '/d/foto.jpg', mime: 'image/jpeg' })).toBe(false));
  it('ignores its own downloads', () => expect(shouldOffer({ ...base, byExtensionId: 'me' }, 'me')).toBe(false));
});

describe('toPathPayload', () => {
  it('produces a valid payload without the download URL', () => {
    const payload = toPathPayload(base);
    expect(ImportPayload.parse(payload)).toEqual(payload);
    expect(JSON.stringify(payload)).not.toContain('secret');
    expect(payload.fileName).toBe('referto.pdf');
  });
  it('handles Windows paths', () => {
    expect(toPathPayload({ ...base, filename: 'C:\\Users\\u\\Downloads\\esame.pdf' }).fileName).toBe('esame.pdf');
  });
});
