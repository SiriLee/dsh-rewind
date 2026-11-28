# Snapshot cleanup

The plugin records a **file checkpoint for each user message**, so a rewind can
restore the files a turn changed. Checkpoints live per session: one dense
manifest per message under `checkpoints/`, shared content versions under
`versions/`, and a `meta.json` marker. Together they are the session's
**snapshots**.

## What it does

**Automatic cleanup** (off by default): the plugin can remember which sessions
you've stopped using, and now and then remove their snapshot directories to keep
disk usage down. It never touches your active session, and it never touches your
conversation.

## Settings

The auto-cleanup switch and the idle-day cutoff are this plugin entry's own
configuration. View and edit them on the **Plugins** page, in this plugin's
configuration card:

<img src="../assets/screenshots/plugin-setting.png" alt="Plugin configuration card: snapshot backups and auto cleanup" width="600">

- `autoCleanupEnabled` — whether automatic cleanup runs (default `false`).
- `autoCleanupMaxAgeDays` — how many idle days before a session's snapshots are removed (default `30`). Only positive integers are accepted, so a broken setting can never delete everything.

## When automatic cleanup runs

Automatic cleanup runs only when enabled. Each plugin mount (normally one host
process) performs at most one check: the first session activity (a user message
or a tool call) reads the persisted last-sweep time and sweeps only when at least
one cadence has passed — one day by default (`autoSweepIntervalMs`). If
automatic cleanup is off or the cadence has not passed at that first check, the
mount does not check again; a reload or remount is needed before it can sweep. A
completed sweep re-anchors `<dsh home>/snapshot-cleanup-last-sweep.json`, so a
restart cannot make it run early. The check runs in the background and never
blocks the message or tool call that triggered it.

## Safety

- Cleanup removes whole **session snapshot directories** — the per-message
  checkpoints, their shared versions, the `meta.json` marker, and any old-format
  snapshot members still sitting in that directory. New storage and old data are
  deleted together; nothing is parsed or migrated first. Your conversation is
  never touched, and the plugin never rewrites or deletes your session history.
- Automatic cleanup never removes your **active** session's snapshots — only
  sessions that have been idle past the cutoff.

## Retention cap (by design)

Separately from cleanup, each session keeps only the newest **100 checkpoints**
(one per user message). Shared versions are retained while any of those
checkpoints references them and deleted once none does, so the on-disk cost
follows the changes that actually happened. If you rewind or compact a lot in one
long session, those 100 slots can be taken up by messages that are no longer
reachable, so you may find you can't rewind as far back as you'd like. (Claude
Code behaves the same way.)
