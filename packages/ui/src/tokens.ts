/**
 * Subset of Halo tokens used by Connect's own UI (injected button, popup).
 *
 * TEMPORARY COPY of values from @salutis/halo-tokens 0.1.0 (MIT), which is not
 * published to npm yet. Once it is, replace this file with:
 *   import { light, dark } from '@salutis/halo-tokens';
 * Do not edit values here: change them in Halo.
 */
export const light = {
  'halo-color-action-primary': "#1E7DA9",
  'halo-color-action-primary-hover': "#196A93",
  'halo-color-text-on-action': "#FFFFFF",
  'halo-color-text-primary': "#16151F",
  'halo-color-text-secondary': "#454356",
  'halo-color-text-muted': "#6E6B80",
  'halo-color-text-link': "#1E7DA9",
  'halo-color-text-success': "#2C7A63",
  'halo-color-text-danger': "#A93F30",
  'halo-color-surface-canvas': "#F8F8FC",
  'halo-color-surface-default': "#FFFFFF",
  'halo-color-surface-sunken': "#E6E5EF",
  'halo-color-border-default': "rgba(22, 21, 31, 0.08)",
  'halo-color-focus-outline': "rgba(30, 125, 169, 0.45)",
  'halo-color-feedback-success-bg': "#ECFDF5",
  'halo-color-feedback-success-text': "#166534",
  'halo-color-feedback-danger-bg': "#FEF2F2",
  'halo-color-feedback-danger-text': "#991B1B",
  'halo-font-family-ui': "Urbanist, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif",
  'halo-font-family-content': "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif",
} as const;

export const dark = {
  'halo-color-action-primary': "#1E7DA9",
  'halo-color-action-primary-hover': "#57A9CE",
  'halo-color-text-on-action': "#FFFFFF",
  'halo-color-text-primary': "#EEF2F8",
  'halo-color-text-secondary': "#C6CEDC",
  'halo-color-text-muted': "#8B95A8",
  'halo-color-text-link': "#57A9CE",
  'halo-color-text-success': "#7FD6B8",
  'halo-color-text-danger': "#EE9385",
  'halo-color-surface-canvas': "#0B0F1A",
  'halo-color-surface-default': "#131926",
  'halo-color-surface-sunken': "#242C3C",
  'halo-color-border-default': "rgba(238, 242, 248, 0.1)",
  'halo-color-focus-outline': "rgba(87, 169, 206, 0.55)",
  'halo-color-feedback-success-bg': "#1F2D1F",
  'halo-color-feedback-success-text': "#7FD6B8",
  'halo-color-feedback-danger-bg': "#2D1B1B",
  'halo-color-feedback-danger-text': "#F87171",
  'halo-font-family-ui': "Urbanist, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif",
  'halo-font-family-content': "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif",
} as const;

export type UiToken = keyof typeof light;

/** CSS custom properties for a :host or :root block. */
export function cssVariables(theme: Record<UiToken, string>): string {
  return Object.entries(theme).map(([k, v]) => `--${k}: ${v};`).join(' ');
}
