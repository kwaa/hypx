# AGENTS.md

Hypx is a pnpm monorepo of lightweight TypeScript building blocks with strict gzip size budgets.

## Workflow & Governance

- **Landing work**: direct commits on `main` during early greenfield development, or pull requests when requested.
- **Major changes**: adding or removing a public package, breaking a public export signature, adding a runtime dependency, or regressing a package's gzip size budget or primary benchmark.
- **Approvers**: owner only.
- **Stop-and-ask boundaries**:
  - Adding any runtime dependency to a core package.
  - Introducing a cross-package runtime dependency between core packages.
  - Exceeding a package's gzip bundle budget without an offsetting trade-off.
  - Changing public API shapes once a package reaches `0.1.0`.
- **Tracking**: `.scratch/` is gitignored; only the lead agent edits specs and tickets in the main checkout.
- **Attribution**: record third-party algorithm, design, or benchmark references in `NOTICE`.
- **Glossary & ADRs**: `docs/GLOSSARY.md` and `docs/adr/` (created lazily when needed).
