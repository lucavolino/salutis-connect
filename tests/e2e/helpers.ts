import type { Worker } from '@playwright/test';

/** The extension registers its portal content script on install; wait for it before opening a portal page. */
export async function waitForPortalScript(worker: Worker, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const count = await worker.evaluate(async () => (await (globalThis as any).chrome.scripting.getRegisteredContentScripts()).length);
    if (count > 0) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('portal content script was never registered');
}
