import { ConnectorManifest, createSelectorAdapter, type PortalAdapter, type PortalConnectorManifest } from '@salutis-connect/sdk';

import extra from '~connectors-extra';

// Every regional manifest, validated at build time by the import below and in CI.
const files = import.meta.glob<{ default: unknown }>('../../regions/*/connector.json', { eager: true });

// `extra` is empty in production builds; the e2e build adds the synthetic test portal.
export const manifests: ConnectorManifest[] = [...Object.values(files).map((m) => m.default), ...extra].map((m) => ConnectorManifest.parse(m));

/** Connectors that can run in a page: not planned, with match patterns and selectors. */
export const activePortals: PortalConnectorManifest[] = manifests.filter(
  (m): m is PortalConnectorManifest => m.kind === 'portal' && m.status !== 'planned' && m.match.length > 0 && m.selectors !== null,
);

export function adapterFor(location: Location | URL): PortalAdapter | null {
  for (const manifest of activePortals) {
    const adapter = createSelectorAdapter(manifest);
    if (adapter.detect(location)) return adapter;
  }
  return null;
}
