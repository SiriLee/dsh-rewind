# Checkpoint store contract

The boundary between the host shell and the checkpoint store. The host owns DSH
session semantics, path roots, policy and user-facing text; the store owns the
on-disk checkpoint format, capture, restore, retention and GC. The host reaches
the store only through `src/store/index.ts`, and everything crossing the facade
is plain data — no callbacks, no DSH types — so the facade is the substitution
point for another implementation.

`tests/store-boundary.test.ts` enforces the boundary for both the facade and
the native crate.

## Surface

`new SnapshotStore(root, { maxFileBytes? })` — `root` is an absolute store
directory chosen by the host. Construction never throws when the native addon
cannot load on this platform: `available` is `false` (with the reason in
`unavailableReason`) and every operation degrades to an empty store — writes
and cleanup are no-ops, and previews/restores report `noCheckpoint: true`.

| Method | Request | Result |
| --- | --- | --- |
| `loadSession` | `{ id, version, messageIds }`, `{ force? }` | `{ warnings }` |
| `createCheckpoints` | `sessionId`, `sessionVersion`, `messageIds` | `{ warnings }` |
| `captureFirstTouch` | `sessionId`, `path` | `{ recorded, warnings }` |
| `stageFirstTouch` | `sessionId`, `path` | `{ staged, token, warnings }` |
| `commitFirstTouch` | `sessionId`, `token` | `{ recorded, warnings }` |
| `discardFirstTouch` | `sessionId`, `token` | — |
| `abandonCurrent` | `sessionId` | — |
| `preview` | `sessionId`, `messageId` | `{ files, skipped, noCheckpoint }` |
| `restoreAfter` | `sessionId`, `messageId` | `{ restored, deleted, skipped, failed, noCheckpoint }` |
| `deleteSession` | `sessionId` | `{ removed }` |
| `pruneStale` | `{ keepActiveId?, maxAgeDays, dryRun? }` | `PruneStaleReport` |
| `readStoreVersion` | `sessionId` | store version or `null` |

Inspection helpers: `isLoaded(sessionId)`, `exists(path)`, and the `available`
capability flag.
`session.version` is the host's session format, an opaque number to the store.
`maxFileBytes` is the per-file cap (`0` disables it); retention stays at 100
manifests per session.

## State

- `loadSession` must precede `createCheckpoints`, `captureFirstTouch`, `preview`
  and `restoreAfter`; calling those earlier is caller misuse and throws.
- Loading reconciles meta, drops corrupt/orphan manifests, retains the window
  and GCs. A store newer than this build marks the session unavailable;
  `createCheckpoints`, `captureFirstTouch`, `preview` and `restoreAfter` then
  fail with the unsupported-version error, while the conversation rewind keeps
  working.
- `createCheckpoints` makes the batch's last message current; `stageFirstTouch`
  stages a pre-touch preimage, `commitFirstTouch` adds it to its staged
  manifest, `discardFirstTouch` drops it, and `captureFirstTouch` stages and
  commits at once. The staged methods require the same loaded session and
  reject unsupported stores as `captureFirstTouch`. `abandonCurrent` drops the
  current reference and discards staged preimages.
- Mutations of one session are serialized inside the store. `restoreAfter`
  plans and applies under one lock; a per-file failure is reported in `failed`
  and does not abort the pass.
- `deleteSession` removes the session's whole directory (new storage and old
  members) and clears its loaded state without consulting the store marker or
  version. Missing or non-directory entries are left alone and a symbolic link
  is never followed; `pruneStale` shares the same whole-directory deletion.
- Crash states are part of the contract: leftover `*.tmp` files and orphan
  version files are inert and reclaimed by GC on load; a leftover restore temp
  is ignored and replaced by the next restore.

## Wire rules

- **Ordering** — path lists (`preview`, `restoreAfter`) and the checkpoint
  tie-break sort by UTF-8 bytes, never locale collation.
- **Warnings** — `{ code, subject, detail? }` with the stable codes
  `legacy-data-ignored`, `meta-missing`, `meta-corrupt`, `store-too-new`,
  `store-format-unsupported`, `session-format-mismatch`, `checkpoint-corrupt`,
  `probe-failed`, `no-location-pin`, `copy-failed`, `remove-failed`. The store
  never returns localized text; the host renders it with `formatStoreWarning`
  (`src/store-warnings.ts`).
- **Errors** — a newer store throws `UnknownStoreVersionError` with
  `code: 'store-version-unsupported'`, `version` and `source`; the host tests it
  with `isUnknownStoreVersionError` (by code/version/source shape, not class
  identity). Other failures are plain `Error` (only `message` is stable);
  per-file restore failures carry the raw message.
- **Disk** — every mutation goes through the store; the on-disk format is v3 and
  is specified in [the format doc](../format.md).

## Conformance

- `tests/checkpoint-store.test.ts`, `tests/checkpoint-restore.test.ts` — store
  behavior, retention, fail-closed metadata, crash states.
- `tests/store-fixture.test.ts` with `tests/fixtures/store-v3/` — reading and
  planning a v3 fixture; the compatibility oracle for a reimplementation.
- `tests/store-boundary.test.ts` — the host/store boundary.
