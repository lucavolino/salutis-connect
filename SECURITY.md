# Security

Salutis Connect handles access to people's health records. Privacy is an architectural constraint here, and every principle below has a check you can find in the code.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private vulnerability reporting (Security tab → Report a vulnerability) or write to `security@salutis.app`. We acknowledge reports within 5 working days.

Never include real health documents, credentials or pages saved from a real portal in a report. A description and a synthetic reproduction are enough.

## Principles and where they are enforced

| Principle | Enforced by |
|---|---|
| No document leaves the device | No remote endpoint exists in the code. Documents travel only over Native Messaging and a local socket (`packages/native-bridge`). |
| No SPID/CIE credentials | Content scripts run only on the `match` patterns of reviewed connectors, which must not include identity provider hosts. |
| No tokens stored or read | Adapters fetch same-origin URLs with `credentials: 'include'`; the extension has no `cookies` permission. Cross-origin document URLs are refused (`packages/sdk/src/adapter.ts`). |
| Only declared portals | `host_permissions` are generated from connector manifests (`connectors/fse/extension/wxt.config.ts`). Wildcard hosts and http are rejected by the schema. |
| Minimal permissions | `downloads` is optional and requested only when the user enables Universal Import. No `<all_urls>`, `tabs`, `webRequest`. |
| Strict local channel | Host manifest `allowed_origins` lists only the published extension IDs. Unix socket `0600` in a `0700` directory, or a user-scoped named pipe. Every message is validated in both directions. |
| Nothing unexpected travels | Payload and protocol schemas are strict: unknown fields are rejected. |
| The host launches only the app | The launch command comes from `connect-host.json`, written by the app's installer and validated (absolute path, bounded args). The browser can only ask for an import; status queries never launch anything. |
| Documents waiting for the app | Queue in the app's data directory, `0700` folder, `0600` files, atomic writes, size and count limits. Not encrypted at rest: drained into the app's vault at the next start. |
| Untrusted files | The Inbox checks PDF signature, size, hash, symlinks and allowed folders before handing a file to the app. |
| Compatibility reports cannot leak data | Built by allowlist (`packages/security/src/compat-report.ts`), tested against a fixture full of fake personal data. Shown in full to the user before sharing; never sent automatically. |
| No telemetry | There is none. If it is ever proposed, it must be opt-in and content-free, and it needs its own review. |
| Synthetic test data only | `tests/synthetic-fixtures` holds invented data; `*.real.html` is git-ignored. |

## Review rules

- `main` is protected: every change goes through a pull request and must pass CI. Nobody can force-push or delete the branch.
- Every contribution is reviewed by a maintainer before it is merged.
- The project has one maintainer today, so changes to `packages/security`, `packages/native-bridge`, the extension's permissions, or the payload/protocol schemas (see `.github/CODEOWNERS`) do not get a second review yet. They will need two, one from a security maintainer, as soon as a second maintainer joins. If you would like to help with this, open an issue.

## Before publishing to a browser store

- The terms of use of each portal with an active connector have been checked, and the outcome is recorded in `docs/compatibility/`.
- The store's health-data disclosures (for the Chrome Web Store: the "Health information" data type and the Limited Use policy) are completed, even though no data leaves the device.
