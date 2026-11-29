# Contributing

Thanks for helping. Most contributions don't need code.

## Ways to help

- **Your region isn't supported?** Install the extension, open the document list on your Fascicolo, click *Genera report di compatibilità*, read the report, and open an issue with the "New region" template. That alone lets a developer start a connector.
- **A connector stopped working?** Open an issue with the "Connector broken" template. Include a fresh compatibility report if you can.
- **Write or fix a connector.** See [docs/writing-a-connector.md](docs/writing-a-connector.md).
- **Help verify.** A connector becomes *stable* after two people with real accounts confirm it works.

## Hard rules

1. **No real data, ever.** No pages saved from real portals, no real documents, no screenshots with personal data, in commits, issues or PRs. Fixtures are synthetic.
2. **No new permissions without discussion.** Open an issue first.
3. **No private APIs and no bypassing portal security.** Connectors act only on the page the user has in front of them, when the user asks.
4. Connectors must pass `pnpm test` and keep the generated compatibility table current (`pnpm compat:table`).

## Development

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build:e2e && pnpm test:e2e
```

Commits: short imperative subject, explain the why in the body. One topic per PR.

## Licensing

By contributing you agree that your contribution is licensed under the [MPL 2.0](LICENSE).

## Conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
