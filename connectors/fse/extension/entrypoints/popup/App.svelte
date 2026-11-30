<script lang="ts">
  import { light } from '@salutis-connect/ui';
  import type { CompatibilityReport } from '@salutis-connect/security';
  import { activePortals, manifests } from '../../lib/connectors';
  import { UNIVERSAL_FLAG } from '../../lib/messages';

  let salutis = $state<{ reachable: boolean; hostMissing?: boolean; receiver?: { name: string; version: string } } | null>(null);
  let universal = $state(false);
  let report = $state<CompatibilityReport | null>(null);
  let reportError = $state<string | null>(null);
  let copied = $state(false);

  const regions = manifests.filter((m) => m.kind === 'portal');

  $effect(() => {
    browser.runtime.sendMessage({ type: 'hello' }).then((r) => (salutis = r)).catch(() => (salutis = { reachable: false }));
    Promise.all([browser.permissions.contains({ permissions: ['downloads'] }), browser.storage.local.get(UNIVERSAL_FLAG)]).then(
      ([granted, stored]) => (universal = granted && Boolean(stored[UNIVERSAL_FLAG])),
    );
    const onMessage = (msg: { type?: string; report?: CompatibilityReport }) => {
      if (msg?.type === 'compat-report' && msg.report) report = msg.report;
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => browser.runtime.onMessage.removeListener(onMessage);
  });

  // The permission is shared with click-mode connectors (FSE Lazio), so turning this off only
  // stops the question; it does not revoke the permission those connectors need.
  async function toggleUniversal() {
    if (universal) {
      await browser.storage.local.set({ [UNIVERSAL_FLAG]: false });
      universal = false;
    } else {
      const granted = await browser.permissions.request({ permissions: ['downloads'] });
      if (granted) await browser.storage.local.set({ [UNIVERSAL_FLAG]: true });
      universal = granted;
    }
  }

  async function generateReport() {
    reportError = null;
    report = null;
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith('https://')) {
      reportError = 'Apri la pagina dei documenti del tuo Fascicolo e riprova.';
      return;
    }
    try {
      await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ['/compat-report.js'] });
    } catch {
      reportError = 'Non è stato possibile leggere la struttura di questa pagina.';
    }
  }

  const reportText = $derived(report ? JSON.stringify(report, null, 2) : '');

  async function copyReport() {
    await navigator.clipboard.writeText(reportText);
    copied = true;
  }

  function saveReport() {
    const url = URL.createObjectURL(new Blob([reportText], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `salutis-connect-report-${report?.host ?? 'portale'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const cssVars = Object.entries(light).map(([k, v]) => `--${k}: ${v}`).join('; ');
</script>

<main style={cssVars}>
  <header>
    <h1>
      <svg class="symbol" viewBox="34 30 192 192" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" transform="rotate(-36 128 128)" d="M103.42 100.94C118.52 119.59 134.37 117.07 149.47 98.42A47 47 0 1 1 149.47 157.58C134.37 138.93 118.52 136.41 103.42 155.06A43 43 0 1 1 103.42 100.94ZM166 128a20 20 0 1 0 40 0a20 20 0 1 0 -40 0Z" /></svg>
      Salutis for FSE
    </h1>
    <p class="status" class:ok={salutis?.reachable}>
      {#if salutis === null}
        Verifica di Salutis in corso…
      {:else if salutis.reachable}
        Collegato a {salutis.receiver?.name ?? 'Salutis'}
      {:else if salutis.hostMissing}
        Serve Salutis Desktop su questo computer
      {:else}
        Salutis è chiuso: si aprirà quando importi un documento
      {/if}
    </p>
    {#if salutis?.hostMissing}
      <p class="muted">
        L'estensione porta i documenti in Salutis Desktop, che li conserva sul tuo computer.
        <a href="https://salutis.app" target="_blank" rel="noreferrer">Scarica Salutis</a>
      </p>
    {/if}
  </header>

  <section>
    <h2>Regioni</h2>
    <ul>
      {#each regions as region (region.id)}
        <li>
          <span>{region.name.replace('Fascicolo Sanitario Elettronico — ', '')}</span>
          <span class="badge" data-status={region.status}>
            {({ planned: 'In arrivo', experimental: 'Sperimentale', beta: 'Beta', stable: 'Supportata', broken: 'Da aggiornare' })[region.status]}
          </span>
        </li>
      {/each}
    </ul>
    {#if activePortals.length === 0}
      <p class="muted">Nessuna regione è ancora attiva. Puoi usare l'importazione dai download.</p>
    {/if}
  </section>

  <section>
    <h2>Importazione dai download</h2>
    <p class="muted">Quando scarichi un PDF da qualunque portale, Salutis ti chiede se importarlo. Il file non lascia il computer.</p>
    <button type="button" class="secondary" onclick={toggleUniversal}>
      {universal ? 'Disattiva' : 'Attiva'}
    </button>
  </section>

  <section>
    <h2>La tua regione non è supportata?</h2>
    <p class="muted">Genera un report della struttura della pagina, senza testi, dati sanitari o credenziali. Lo controlli tu prima di condividerlo.</p>
    <button type="button" onclick={generateReport}>Genera report di compatibilità</button>
    {#if reportError}<p class="error">{reportError}</p>{/if}
    {#if report}
      <p class="muted">{report.stats.elements} elementi, {report.stats.textNodes} testi sostituiti da segnaposto. Controlla il contenuto qui sotto.</p>
      <pre>{reportText}</pre>
      <div class="row">
        <button type="button" onclick={copyReport}>{copied ? 'Copiato' : 'Copia'}</button>
        <button type="button" class="secondary" onclick={saveReport}>Salva file</button>
      </div>
    {/if}
  </section>
</main>

<style>
  :global(body) { margin: 0; background: var(--halo-color-surface-canvas, #F8F8FC); }
  main {
    width: 340px; padding: 16px; box-sizing: border-box;
    font-family: var(--halo-font-family-ui); color: var(--halo-color-text-primary);
    background: var(--halo-color-surface-canvas);
  }
  h1 { font-size: 16px; margin: 0 0 4px; display: flex; align-items: center; gap: 8px; }
  .symbol { width: 22px; height: 22px; color: var(--halo-color-action-primary); }
  a { color: var(--halo-color-text-link); }
  h2 { font-size: 13px; margin: 0 0 6px; }
  section { background: var(--halo-color-surface-default); border: 1px solid var(--halo-color-border-default); border-radius: 12px; padding: 12px; margin-top: 12px; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { display: flex; justify-content: space-between; align-items: center; font-size: 13px; padding: 4px 0; }
  .status { font-size: 12px; margin: 0; color: var(--halo-color-text-danger); }
  .status.ok { color: var(--halo-color-text-success); }
  .muted { font-size: 12px; color: var(--halo-color-text-secondary); margin: 0 0 8px; line-height: 1.4; }
  .error { font-size: 12px; color: var(--halo-color-text-danger); }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--halo-color-surface-sunken); color: var(--halo-color-text-secondary); }
  .badge[data-status='stable'] { background: var(--halo-color-feedback-success-bg); color: var(--halo-color-feedback-success-text); }
  .badge[data-status='broken'] { background: var(--halo-color-feedback-danger-bg); color: var(--halo-color-feedback-danger-text); }
  button {
    font: 600 13px/1 var(--halo-font-family-ui); padding: 8px 12px; border-radius: 999px; border: 1px solid transparent;
    background: var(--halo-color-action-primary); color: var(--halo-color-text-on-action);
  }
  button:hover { background: var(--halo-color-action-primary-hover); }
  button:focus-visible { outline: 2px solid var(--halo-color-focus-outline); outline-offset: 2px; }
  button.secondary { background: var(--halo-color-surface-default); color: var(--halo-color-text-primary); border-color: var(--halo-color-border-default); }
  .row { display: flex; gap: 8px; }
  pre { font-size: 10px; max-height: 200px; overflow: auto; background: var(--halo-color-surface-sunken); padding: 8px; border-radius: 8px; white-space: pre-wrap; word-break: break-all; }
</style>
