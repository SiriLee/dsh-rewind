# Checkpoint store: Rust rewrite (v0.29.0)

Measurements comparing the Rust checkpoint store introduced in v0.29.0 with
the TypeScript store it replaced. Numbers are from a single local run and are
intended to show the direction and rough size of the change, not to serve as
an absolute target on other machines.

## Method

- **Baseline:** commit `8dd7596` (`Merge pull request #127`), the last
  TypeScript `src/store/` implementation immediately before PR #128.
  The `v0.28.1` tag predates the store-boundary refactor, so it is not a
  direct baseline for the Rust rewrite.
- **Candidate:** the Rust store in `v0.29.0` (it is unchanged since PR #128).
- Both implementations expose the same `SnapshotStore` API and run the same
  workloads against temporary directories on the local filesystem.
- Each implementation runs in a separate Node process. Every scenario does
  one warmup run followed by 5 measured runs; the table reports the median.
- The harness bundles each checkout's `src/store/index.ts` with esbuild and
  compares the two processes. Only the store is measured: host, session log,
  client and model work are excluded.

### Environment

| | |
| --- | --- |
| Date | 2026-12-19 |
| OS / kernel | WSL2 Linux 6.6.87.2-microsoft-standard-WSL2 x86_64 |
| CPU | Intel Core Ultra 7 255HX (20 logical CPUs) |
| Storage | ext4 on `/dev/sdd` (workspace, page cache warm) |
| Node | v24.22.3 |
| Rust | 1.98.1 |
| Baseline checkout | `8dd7596` |
| Candidate | `v0.29.0` Rust store |

### Workloads

| Scenario | Workload |
| --- | --- |
| Capture first-touch | 300 files of 1 KiB, one `captureFirstTouch` each |
| Checkpoint scan | 500 tracked files, 20 `createCheckpoints` calls |
| Load session | 81 manifests × 200 file rows, 15 forced `loadSession` calls |
| Restore changed files | 100 files of 64 KiB modified after capture, one `restoreAfter` call |

## Results

Times are total wall-clock time for the fixed workload above.

| Scenario | TypeScript (`8dd7596`) | Rust (`v0.29.0`) | Speedup |
| --- | ---: | ---: | ---: |
| Capture first-touch (300 files × 1 KiB) | 255.3 ms | 58.2 ms | 4.38× |
| Checkpoint scan (500 files × 20) | 1111.3 ms | 59.2 ms | 18.77× |
| Load session (81 manifests × 200 files × 15) | 479.7 ms | 241.6 ms | 1.99× |
| Restore changed files (100 × 64 KiB) | 103.0 ms | 9.7 ms | 10.60× |

## Interpretation

- **Checkpoint creation and first-touch capture** benefit most. The
  TypeScript store performs multiple async filesystem calls per file
  (probe, location pin, version lookup, byte comparison), while the Rust
  store runs the whole operation inside one Node-API task with synchronous
  filesystem primitives. This removes a large amount of JS Promise and
  thread-pool dispatch overhead.
- **Session load** gains less because it is dominated by reading and parsing
  JSON manifests. V8's JSON parser is already fast, so the native core wins
  roughly 2× rather than an order of magnitude.
- **Restore** combines planning (stat, parent-pin checks, byte comparisons)
  and applying (temp-file writes and renames) for many files; moving that
  work into one native session lock removes per-file async overhead and
  measured about 10× faster on this workload.
- The on-disk v3 format is unchanged, so the comparison uses the same
  manifests and version files in both implementations.

## Limitations

- This measures the **store layer only**. End-to-end conversation rewind
  latency also includes host, session-log and model work; visible user impact
  scales with the number of tracked files and the size of a restore.
- Measurements use a **warm page cache** on a local ext4 volume. Cold disk
  I/O, tmpfs, background CPU load and different filesystems will change
  absolute times and can reduce the speedup. Prefer the ratios over the
  absolute milliseconds when comparing machines.
- Results are specific to this machine and software stack; they are not a
  CI performance gate.

## Reproduce

```sh
npm ci
npm run build
git worktree add --detach .tmp/pre-rust 8dd7596
node docs/benchmarks/store.mjs --baseline .tmp/pre-rust
```

Options:

- `--trials <n>` — measured runs per scenario after warmup (default: 5)
- `--work-dir <path>` — temporary workspace root (default: `.tmp/bench`)

The baseline checkout only needs its source; the harness bundles both store
entries with this checkout's esbuild. The current checkout must have its
native addon built (`npm run build`) before running the benchmark.
