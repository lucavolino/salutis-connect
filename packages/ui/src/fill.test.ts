import { expect, it } from 'vitest';
import { readableFill } from './import-button.js';

it('uses the portal colour only if white text stays readable', () => {
  expect(readableFill('rgb(0, 89, 179)')).toBe('rgb(0, 89, 179)'); // dark blue: ok
  expect(readableFill('rgb(120, 190, 255)')).toBeNull(); // light blue: too pale for white text
  expect(readableFill('rgba(0, 0, 0, 0)')).toBeNull(); // transparent
});
