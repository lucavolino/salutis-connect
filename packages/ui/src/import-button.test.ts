// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createImportButton } from './index.js';

describe('createImportButton', () => {
  it('renders the idle label and calls back on click', () => {
    const onClick = vi.fn();
    const b = createImportButton(document, onClick);
    document.body.append(b.element);
    const button = b.element.shadowRoot!.querySelector('button')!;
    expect(button.querySelector('.main-label')!.textContent).toBe('Importa in Salutis');
    button.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('shows "Già importato" and still offers to import again', () => {
    const onClick = vi.fn();
    const b = createImportButton(document, onClick);
    b.setState('imported');
    const button = b.element.shadowRoot!.querySelector('button')!;
    expect(button.querySelector('.main-label')!.textContent).toBe('Già importato');
    expect((button.querySelector('.alt') as HTMLElement).dataset.label).toBe('Importa di nuovo');
    expect(button.textContent).toBe('Già importato'); // the alternative label is CSS-only
    expect(button.disabled).toBe(false);
    button.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not let the click reach the portal row', () => {
    const rowClick = vi.fn();
    const row = document.createElement('div');
    row.addEventListener('click', rowClick);
    const b = createImportButton(document, () => {});
    row.append(b.element);
    document.body.append(row);
    b.element.shadowRoot!.querySelector('button')!.click();
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('shows launching and queued states, both inactive', () => {
    const b = createImportButton(document, () => {});
    const button = b.element.shadowRoot!.querySelector('button')!;
    b.setState('launching');
    expect([button.querySelector('.main-label')!.textContent, button.disabled]).toEqual(['Apertura di Salutis…', true]);
    b.setState('queued');
    expect([button.querySelector('.main-label')!.textContent, button.disabled]).toEqual(['In coda per Salutis', true]);
    expect(button.title).toMatch(/prossima apertura/);
  });
});
