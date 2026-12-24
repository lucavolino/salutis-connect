<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/salutis-connect-logo-dark.svg">
  <img src="docs/brand/salutis-connect-logo.svg" alt="Salutis Connect" height="56">
</picture>


**Your health. Your data. Your control.**

Salutis Connect is an open source framework that imports your health documents from healthcare portals and local folders into an app on your own computer. Documents never pass through a server: not ours, not anyone else's.

It finds, downloads and delivers files. It does not read, classify or store their medical content; that is the job of the receiving app. [Salutis](https://salutis.app) is the first app that receives documents from Connect, and the protocol is open so others can too.

> **Status: early development (phase 1, MVP).** The first regional connector, FSE Lazio, is experimental: it is tested against a synthetic copy of the portal's structure and still needs confirmation from people with a real account. Universal Import and Local Folders work end to end in tests. The extension is not on the Chrome Web Store yet.

## What's inside

| Piece | What it does |
|---|---|
| **Salutis for FSE** (`connectors/fse/extension`) | One browser extension for all Italian regional health records (Fascicolo Sanitario Elettronico). Adds an "Importa in Salutis" button next to each document on supported portals. |
| **Universal Import** (`connectors/fse/universal`) | For portals without a connector: when you download a PDF, the extension asks whether to import it. Off by default. |
| **Local Folders** (`connectors/local-folders`) | Watches folders you choose and imports new PDFs. No extension needed. |
| **Inbox** (`packages/inbox`) | The single entry point in the receiving app: verifies each file, removes duplicates, records where it came from. |
| **Native bridge** (`packages/native-bridge`) | Browser ↔ desktop link over Native Messaging and a user-only local socket. No localhost server. |
| **SDK** (`packages/sdk`) | Everything needed to write a connector: a validated manifest and an adapter driven by CSS selectors. |
| **Compatibility reports** (`packages/security`) | Lets users of unsupported regions share the *structure* of their portal page, never its content. |

## Compatibility

Generated from the connector manifests (`pnpm compat:table`); do not edit by hand.

<!-- compat-table:start -->
| Connector | Type | Status | Last verified |
|---|---|---|---|
| Fascicolo Sanitario Elettronico — Lazio | Portal | Experimental | — |
| Local Folders | Folder | Experimental | — |
<!-- compat-table:end -->

## How it works

```
Portal page ─▶ content script ─▶ extension service worker ─▶ native host ─▶ local socket ─▶ Inbox ─▶ app
Downloads  ─────────────────────▶ (path only) ──────────────▶ native host ─▶ local socket ─▶ Inbox ─▶ app
Folders    ───────────────────────────────────────────────────────────────────────────────▶ Inbox ─▶ app
```

See [docs/architecture.md](docs/architecture.md).

## Privacy, by construction

- No document is ever sent to a server. There is no server.
- No SPID/CIE credentials are collected; the extension never runs on login pages.
- No cookies or tokens are read or stored; downloads reuse the browser's own session.
- The extension only has access to portals listed in reviewed connector manifests. Download access is optional and off by default.
- No telemetry.
- Tests use synthetic data only.

Details in [SECURITY.md](SECURITY.md).

## Develop

Requirements: Node 22+, pnpm 10.

```bash
pnpm install
pnpm test            # unit tests (Vitest)
pnpm typecheck
pnpm build:e2e       # builds packages and the extension (production and e2e)
pnpm test:e2e        # Playwright: synthetic portal → extension → native host → Inbox
```

Load the extension in Chrome from `connectors/fse/extension/.output/chrome-mv3` (`chrome://extensions`, Developer mode, Load unpacked).

## Contribute

The hardest part of this project is that nobody has an account on every regional portal. If yours is not supported, you can help without writing code: generate a compatibility report from the extension and open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/writing-a-connector.md](docs/writing-a-connector.md).

## Independence

Salutis Connect is an independent project. It is not affiliated with, sponsored or approved by any Italian Region, the Ministry of Health or any healthcare provider.

## License

[Mozilla Public License 2.0](LICENSE). The license does not cover the Salutis name and logo.
