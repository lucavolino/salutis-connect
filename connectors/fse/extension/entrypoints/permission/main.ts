import { light } from '@salutis-connect/ui';

const root = document.documentElement;
for (const [k, v] of Object.entries(light)) root.style.setProperty(`--${k}`, v);

const style = document.createElement('style');
style.textContent = `
  body { margin: 0; background: var(--halo-color-surface-canvas); font-family: var(--halo-font-family-ui); color: var(--halo-color-text-primary); }
  main { padding: 24px 28px; }
  h1 { font-size: 18px; margin: 0 0 10px; }
  .actions { display: flex; gap: 8px; margin-top: 18px; }
  button.secondary { background: var(--halo-color-surface-default); color: var(--halo-color-text-primary); border: 1px solid var(--halo-color-border-default); }
  button.secondary:hover { background: var(--halo-color-surface-canvas); }
  p { font-size: 14px; line-height: 1.55; color: var(--halo-color-text-secondary); }
  .note { font-size: 13px; }
  button { font: 600 14px/1 var(--halo-font-family-ui); padding: 12px 20px; border-radius: 999px; border: none;
    background: var(--halo-color-action-primary); color: var(--halo-color-text-on-action); }
  button:hover { background: var(--halo-color-action-primary-hover); }
  button:focus-visible { outline: 2px solid var(--halo-color-focus-outline); outline-offset: 2px; }
  #done { color: var(--halo-color-text-success); font-weight: 600; }
`;
document.head.append(style);

const grant = document.getElementById('grant') as HTMLButtonElement;
const cancel = document.getElementById('cancel') as HTMLButtonElement;
grant.addEventListener('click', async () => {
  const ok = await browser.permissions.request({ permissions: ['downloads'] });
  (document.getElementById('done') as HTMLElement).hidden = !ok;
  (document.getElementById('denied') as HTMLElement).hidden = ok;
  // The background closes this window once the permission is in, and resumes the import.
  if (ok) (document.querySelector('.actions') as HTMLElement).hidden = true;
});
cancel.addEventListener('click', () => window.close());
