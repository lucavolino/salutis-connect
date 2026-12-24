# FSE Lazio

First regional connector (MVP). Status: **experimental**. The selectors come from a compatibility report of the "Tutti i documenti" page (2026-11-30).

## Still open

- [ ] Terms of use of the FSE Lazio portal checked with respect to DOM integration; outcome written in `docs/compatibility/lazio.md`.
- [ ] A real, long-lived test account available for the whole of phase 1.
- [ ] Imports confirmed on the real portal; then set `lastVerified` and run `pnpm compat:table`.

## Done

- [x] Portal domains in `match` (exact hosts, https, no wildcards).
- [x] Synthetic fixture in `tests/synthetic-fixtures/fse/lazio/` (invented data only), with unit and end-to-end tests.

Never commit pages saved from the real portal. `*.real.html` is git-ignored for local work.
