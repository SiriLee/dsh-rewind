# AGENTS.md

> dsh-rewind — a DeepSeek Harness (DSH) plugin that rewinds a conversation in place
> to any earlier user message, optionally restoring workspace files along with it.
> This is the shared spec for developers and agents: principles and rules first,
> with the details in the linked docs.

## Positioning & principles
- **Focused on purpose**: it does exactly one thing — rewind to any earlier user
  message in the same window, never forking a session or switching windows.
- **Security first**: session logs are append-only and conversations are never
  deleted; file restores draw only from the plugin's own checkpoint store.
- **Minimal**: avoid over-abstraction; keep the plugin light and maintainable.

## Layout at a glance
- `src/index.ts` — host plugin: v1 routes, the checkpoint pipeline, and
  automatic snapshot cleanup.
- `src/rewind.ts` — pure planning: target resolution, surface range, candidate
  listing.
- `src/store/index.ts` — host-facing facade of the checkpoint store; host code
  imports the store only through this module.
- `src/store/store.ts` — checkpoint store: dense manifests at message boundaries,
  first-touch capture, per-file restore, retention/GC, stale-session sweep.
- `src/store/format.ts` — durable format: naming, meta/checkpoint codecs,
  structural validation.
- `src/store/fs.ts` — filesystem primitives: atomic JSON, streaming byte
  compares, location pin, unsafe-target rejection.
- `src/snapshot-cleanup.ts` — cleanup policy and auto-sweep.
- `src/client/` — client plugin: `/rewind` and `/undo` commands, ↶ button, mode
  popover, hidden-span computation.
- `scripts/` — build, badge, host verification, session codec.
- `tests/` — vitest suites (rewind / checkpoint / client / lifecycle).
- `docs/` — `compat/`, `release/`, plus the design, format and interface docs.
- Full source layout: `docs/architecture.md`; DSH interfaces:
  `docs/harness-reference.md`.

## Working in this repo
- `npm run check` is the merge gate; setup and the full command list are in
  `CONTRIBUTING.md`.
- Code comments are English; commits use conventional commits with English
  subjects (`feat`/`fix`/`docs`/`test`/`chore`/...).
- One logical change per commit: finish it, run `npm run check`, then commit and
  push before starting the next change.
- DSH compatibility is iteration-driven: `main` adapts only to the latest DSH
  line; cross-version compatibility is not kept (see `docs/release/release.md`).

## Further reading
- Design boundaries: `docs/boundaries.md`
- Checkpoint store contract: `docs/contracts/store.md`
- Security model: `docs/security-model.md`
- Vulnerability reporting policy: `SECURITY.md`
- Interfaces / compatibility: `docs/harness-reference.md`, `docs/compat/audit.md`
- Release & DSH version alignment: `docs/release/release.md`
