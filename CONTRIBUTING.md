# Contributing

Thanks for considering a contribution to dsh-rewind. This file is short on
purpose: the authoritative spec for how the repo works is `AGENTS.md` (read it
first), and the docs live under `docs/` with an index in `docs/README.md`.

## Project principles

- **Focused on purpose** — one thing: in-window rewind to any earlier user
  message, never forking a session.
- **Security first** — session logs are append-only; file restores draw only from
  the plugin's own backup directory. See `docs/security-model.md`.
- **Minimal** — avoid over-abstraction; keep the plugin light and maintainable.

## Prerequisites

- Node.js and npm (use a Node version supported by the target DSH release).
- Rust stable with `rustfmt` and `clippy` for the native checkpoint store.

## Setup and commands

```sh
npm install            # devDeps from the npm registry
npm run build:native   # cargo: current platform addon into native/prebuilds/
npm run build          # esbuild host/client + declarations, stages native addons into lib/
npm run check          # full gate: Rust format/lint + typecheck + build + test + verify:host + pack check
npm run typecheck      # tsc --noEmit (host / client / client-test)
npm test               # vitest: unit + compatibility suites (needs built lib/native)
npm run verify:host    # end-to-end host verification (full check suite)
```

`prepack` verifies the native target set and runs the build, so `npm pack` /
`npm publish` require the complete target set; installs never trigger a build.

## Before you open a PR

- **Every change must pass** `npm run check`.
- Commit messages use conventional commits with **English** subjects
  (`feat` / `fix` / `docs` / `test` / `refactor` / `chore` / …). Code comments
  are written in English.
- Keep `rewind.ts` pure and the store host-independent (`src/store/` facade and
  `native/store/` core) — if a change needs I/O or harness types in the planning
  layer, that is a design smell.

## Documentation rules

- New/changed behavior that is durable (formats, contracts, compatibility
  findings) must update the relevant doc in the same PR:
  - **`docs/format.md`** — any change to the on-disk format (bump version,
    migrate, or move the state root; no silent re-interpretation).
  - **`docs/compat/audit.md`** — new compatibility findings (it is the single
    source of truth; other docs link to it instead of restating).
  - **`docs/boundaries.md`** — a design boundary or deliberate non-goal, with
    its rationale; other docs link to it instead of restating it.
  - **`docs/security-model.md`** — any change to the security model (trust
    boundary, mutation gates, containment, crash handling).
  - **`SECURITY.md`** — any change to the reporting policy (channel,
    supported versions, response expectations).
- Bilingual docs use the `.md` / `.zh.md` file split; keep the two mirrors in
  sync.
- Cross-links between docs are relative.

## Testing expectations

- Pure planning (`rewind.ts`, `hidden.ts`) → unit tests in `tests/`.
- Store behavior (`native/store/` through the facade) →
  `tests/checkpoint-*.test.ts`, `tests/store-fixture.test.ts`,
  `tests/store-boundary.test.ts`, `tests/lifecycle-roundtrip.test.ts` and
  `scripts/verify-host.mjs`.
- Harness interaction → the compatibility suites
  (`compat-invariants` / `compat-interop` / `compat-gaps`) and
  `scripts/verify-host.mjs`.

## Releasing

Releases are CI-driven via GitHub Actions Trusted Publishing (OIDC, no stored
token): push a `v<version>` tag and CI publishes with Sigstore provenance. Full
details: `docs/release/release.md`.
