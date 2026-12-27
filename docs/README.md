# Docs

Documentation lives under `docs/`, organized by concern. Everything here is
maintainer-facing unless the purpose column says otherwise. This file is the
index/navigation entry point.

## Index

| Path | Purpose | Audience |
| --- | --- | --- |
| `architecture.md` | Source layout, module layering, rewind/checkpoint pipelines, open directions | maintainers |
| `boundaries.md` | Design boundaries: what the plugin owns, what it leaves to other tools, and why (`.zh` mirror) | users / maintainers |
| `DETAIL.md` / `DETAIL.zh.md` | Bundle detail guide shipped with the plugin (`.zh` mirror) | users |
| `contracts/engine-v1.md` | The v1 engine contract: health/preview/commit, stable codes, action/button and command takeover, invariants | users / maintainers |
| `contracts/integration.md` | Developer guide for driving the engine from another plugin: minimal integration, recipes, failures, takeover, packaging | developers |
| `contracts/store.md` | Checkpoint store boundary: facade surface, state, diagnostics, ordering and conformance | maintainers |
| `format.md` | Durable on-disk format spec (`meta.json`, checkpoint manifests, version files, validation, GC) | maintainers |
| `benchmarks/rust-store.md` | Rust checkpoint store benchmark report | maintainers |
| `security-model.md` | Security model: trust boundary, containment, crash safety, non-goals | maintainers |
| `harness-reference.md` | DeepSeek Harness interface reference (subsystems + key source) | maintainers |
| `snapshot-auto-cleanup.md` | Global snapshot auto-cleanup policy (`.zh` mirror) | users / maintainers |
| `compat/audit.md` | Compatibility audit: invariants, open upstream gaps, probe matrix | maintainers |
| `compat/tracking-boundary.md` | Which files a rewind restores: the file-checkpoint tracking boundary (`.zh` mirror) | users / maintainers |
| `compat/diagnostics.md` | Browser diagnostics (anomaly alerts; verbose switch gates the startup identity line) (`.zh` mirror) | users / maintainers |
| `release/release.md` | Release workflow & DSH peer-version alignment | maintainers |
| `release/notes-template.md` | Release-notes (CHANGELOG) block, rules, and lifecycle | maintainers |

Repo-root docs outside `docs/`: `SECURITY.md` (vulnerability-reporting policy),
`CONTRIBUTING.md`, and `CHANGELOG.md` (per-release notes, kept out of the npm
tarball).
