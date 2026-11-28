/**
 * Snapshot cleanup policy: the live policy, the auto-sweep throttle and its
 * persisted last-sweep state. Kept free of host wiring so the policy and the
 * auto-sweep are unit-testable in isolation; `src/index.ts` is the only
 * consumer.
 *
 * Semantics (the "cleanup" vocabulary deliberately avoids "retention"):
 * - `enabled` toggles the AUTOMATIC (24h) sweep. `false` (the default) keeps
 *   every snapshot — the pre-feature behavior.
 * - `maxAgeDays` is the only "keep" knob: a finished session dir whose newest
 *   member stamp is older than this many days of idle is removed by a sweep.
 *   `0`/negative/non-integer are rejected, so a broken value can never steer
 *   the sweep into deleting everything.
 * - The policy is this plugin entry's live configuration (`autoCleanupEnabled` /
 *   `autoCleanupMaxAgeDays` — named for what they gate, because the entry's own
 *   `disabled:` flag sits beside them in the same document); an absent value is
 *   the safe default (off).
 *
 * @module dsh-rewind/snapshot-cleanup
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Volatile } from '@deepseek-ai/cordis'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** The cleanup policy, as resolved from this plugin entry's configuration. */
export interface CleanupConfig {
  readonly enabled: boolean
  readonly maxAgeDays: number
}

/** The default keep threshold: finished sessions idle > 30 days are pruned. */
export const DEFAULT_MAX_AGE_DAYS = 30

/** The safe default policy (off) — a missing/corrupt value behaves like this. */
export const DEFAULT_CLEANUP_CONFIG: CleanupConfig = { enabled: false, maxAgeDays: DEFAULT_MAX_AGE_DAYS }

/**
 * The live configuration slice the cleanup policy reads: the two schema fields
 * the host resolves into stable references before `apply` runs. The host's
 * `Config` schema (see `src/index.ts`) declares both as `.volatile()`, which is
 * what makes them user-editable in the Plugins page and live-updated without a
 * restart. These are the DOCUMENT's field names; the resolved policy keeps its
 * own ({@link CleanupConfig}).
 */
export interface CleanupSettings {
  readonly autoCleanupEnabled: Volatile<boolean>
  readonly autoCleanupMaxAgeDays: Volatile<number>
}

/** Default auto-sweep cadence (once a day); `autoSweepIntervalMs` overrides it. */
export const AUTO_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000

/** The state file that records the last automatic-sweep wall-clock time. */
export const STATE_FILENAME = 'snapshot-cleanup-last-sweep.json'

/**
 * Resolve the last-sweep state path. It sits under the harness home so the
 * 24h cadence SURVIVES a host restart (a real deployment is rarely up 24/7,
 * so an in-memory timestamp would reset on every boot and re-sweep too often).
 */
export function resolveCleanupStatePath(dshHome?: string): string {
  return join(resolveDshHome(dshHome), STATE_FILENAME)
}

/**
 * Read the persisted last-sweep time (epoch ms). A missing or corrupt file
 * reads as `0` ("never swept"), so the next activity runs the sweep — which is
 * safe because the sweep is idempotent and never deletes the active session.
 */
export async function loadLastSweepAt(path: string): Promise<number> {
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as { lastSweepAt?: unknown }
    const value = raw['lastSweepAt']
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  } catch {
    return 0 // missing / unreadable / corrupt: treat as never swept
  }
}

/** Persist the last-sweep time, atomically (temp + rename). */
export async function saveLastSweepAt(path: string, ms: number): Promise<void> {
  const tmp = `${path}.tmp`
  await mkdir(dirname(path), { recursive: true })
  await writeFile(tmp, JSON.stringify({ lastSweepAt: ms }), 'utf8')
  await rename(tmp, path)
}

/** The slice of a store `runAutoCleanupCheck` needs (pruneStale). */
export interface AutoCleanupPruner {
  pruneStale(opts: { keepActiveId?: string; maxAgeDays: number; dryRun?: boolean }): Promise<unknown>
}

/**
 * Whether the caller's mount has been aborted. A call, not an inline
 * comparison: the flag flips between awaits, and TypeScript narrows an inlined
 * check to a constant after the first one.
 * @param signal - the mount lifecycle signal, when the caller has one.
 * @returns whether the mount has been aborted.
 */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

/**
 * The one-shot auto-cleanup check. Loads the policy + persisted last-sweep time
 * and, only when enabled AND >=24h since the last sweep, runs the sweep and
 * re-anchors the window on disk. Dependencies (store, paths, logger) are
 * injected so the composition is unit-testable without a host. Never rejects:
 * a corrupt config fail-closes (no deletion) and logs, a prune failure logs.
 *
 * `sessionId` is the active session directory that must never be pruned.
 * `signal` is the caller's mount lifecycle: an abort before the prune or before
 * the re-anchor stops the sweep (a live plugin unload must not keep deleting
 * under a disposed owner).
 */
export async function runAutoCleanupCheck(
  deps: {
    pruner: AutoCleanupPruner
    readConfig: () => Promise<{ ok: true; config: CleanupConfig } | { ok: false; error: string }>
    statePath: string
    log: (msg: string) => void
    /** Sweep cadence in ms; defaults to {@link AUTO_SWEEP_INTERVAL_MS}. */
    intervalMs?: number
    /** Optional mount lifecycle signal; absent means "never cancelled". */
    signal?: AbortSignal
  },
  sessionId: string | undefined,
): Promise<void> {
  try {
    const loaded = await deps.readConfig()
    if (!loaded.ok) {
      deps.log(`[dsh-rewind] snapshot cleanup config invalid; auto-cleanup skipped: ${loaded.error}`)
      return
    }
    if (!loaded.config.enabled) return
    if (isAborted(deps.signal)) return
    if (!shouldRunAutoSweep(await loadLastSweepAt(deps.statePath), Date.now(), deps.intervalMs)) return
    if (isAborted(deps.signal)) return
    await deps.pruner.pruneStale({ keepActiveId: sessionId, maxAgeDays: loaded.config.maxAgeDays })
    // Re-anchoring after an unload would claim a sweep that a fresh mount then
    // skips for a full cadence, so the window only moves while the mount is alive.
    if (isAborted(deps.signal)) return
    await saveLastSweepAt(deps.statePath, Date.now())
  } catch (error) {
    deps.log(`[dsh-rewind] snapshot auto-cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * The auto-sweep throttle: `lastAtMs` of `0` means "never ran" (a fresh
 * process), so the first call always sweeps; after that a call within
 * `intervalMs` is a no-op. `autoSweepIntervalMs` sets the cadence.
 */
export function shouldRunAutoSweep(lastAtMs: number, nowMs: number, intervalMs = AUTO_SWEEP_INTERVAL_MS): boolean {
  return nowMs - lastAtMs >= intervalMs
}
