import { buildCompatibilityReport } from '@salutis-connect/security';

/**
 * Injected into the active tab only when the user clicks "Genera report" in the
 * popup (activeTab). Builds the report by allowlist and hands it to the popup,
 * which shows it in full before anything can be copied or saved.
 */
export default defineUnlistedScript(() => {
  const report = buildCompatibilityReport(document.documentElement, { host: location.host });
  void browser.runtime.sendMessage({ type: 'compat-report', report });
});
