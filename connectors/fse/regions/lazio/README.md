# FSE Lazio

First regional connector (MVP). Status: **experimental**. The selectors come from a compatibility report of the "Tutti i documenti" page (2026-11-30).

## Still open

- [ ] Open points on the portal's terms of use settled (see [docs/compatibility/lazio.md](../../../../docs/compatibility/lazio.md)).
- [ ] A real, long-lived test account available for the whole of phase 1.
- [ ] Imports confirmed on the real portal; then set `lastVerified` and run `pnpm compat:table`.

## Done

- [x] Public terms of use of the portal read; outcome in `docs/compatibility/lazio.md`.
- [x] Portal domains in `match` (exact hosts, https, no wildcards).
- [x] Synthetic fixture in `tests/synthetic-fixtures/fse/lazio/` (invented data only), with unit and end-to-end tests.

Never commit pages saved from the real portal. `*.real.html` is git-ignored for local work.
