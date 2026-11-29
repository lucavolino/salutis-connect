# FSE Lazio

First regional connector (MVP). Status: **planned**.

## Before writing selectors (phase 0)

- [ ] Terms of use of the FSE Lazio portal checked with respect to DOM integration; outcome written in `docs/compatibility/lazio.md`.
- [ ] A real, long-lived test account available for the whole of phase 1.
- [ ] Portal domain(s) confirmed; added to `match` in `connector.json` (exact hosts, https, no wildcards).
- [ ] A compatibility report generated on the document list page and reviewed by the account holder.
- [ ] A synthetic fixture built from that report in `tests/synthetic-fixtures/fse/lazio/` (invented data only).

## Then

1. Fill `selectors` from the report.
2. Set `status` to `experimental` and `version` to `0.1.0`.
3. Write tests against the synthetic fixture (see `packages/sdk/src/sdk.test.ts` for the pattern).
4. Verify on the real portal; set `lastVerified`.

Never commit pages saved from the real portal. `*.real.html` is git-ignored for local work.
