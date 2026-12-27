In-window conversation rewind to any earlier user message. No forking, no window switch, with optional workspace-file restore.

## Usage

1. Find the user message you want to rewind to in the conversation, or type `/rewind` (or its alias `/undo`) to open the rewind menu.
2. **Select it.** A small popover offers the two modes — "conversation only" or "conversation and files".
3. After restoring the conversation, the original prompt from the selected message is restored into the input field so you can re-send or edit it.

**Keyboard**: both the candidate picker and the mode popover support ↑↓ to move, Enter to confirm, Esc to cancel/back.

## Configuration

**Settings**

| Label | Config key | Default | Description |
| --- | --- | --- | --- |
| Snapshot backups | `fileCheckpointingEnabled` | On | When off, no new checkpoints are created |
| Auto cleanup | `autoCleanupEnabled` | Off | Cleans up snapshot directories of idle sessions |
| Idle time (days) | `autoCleanupMaxAgeDays` | 30 | Sessions idle longer than this are cleaned |

**Manual configuration**

| Setting | Default | Description |
| --- | --- | --- |
| `snapshotDir` | Default snapshot directory | Snapshot directory override |
| `maxFileBytes` | `8388608` (8 MiB) | Per-file checkpoint cap |
| `dshHome` | `$DSH_HOME` (fallback `~/.dsh`) | DSH data directory override |
| `uiOwner` | `auto` | `self` ignores another plugin's interface takeover |

## Storage

| Platform | Path | Default path |
| --- | --- | --- |
| Linux / macOS | `$DSH_HOME/rewind-snapshots/` | `~/.dsh/rewind-snapshots/` |
| Windows | `%DSH_HOME%\rewind-snapshots\` | `%USERPROFILE%\.dsh\rewind-snapshots\` |

## Repository docs

| Document | Link |
| --- | --- |
| README | [README.md](https://github.com/SiriLee/dsh-rewind/blob/main/README.md) |
| Design boundaries | [boundaries.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/boundaries.md) |
| Security model | [security-model.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/security-model.md) |
| File-rewind tracking boundary | [tracking-boundary.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/compat/tracking-boundary.md) |
| Snapshot auto-cleanup | [snapshot-auto-cleanup.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/snapshot-auto-cleanup.md) |
