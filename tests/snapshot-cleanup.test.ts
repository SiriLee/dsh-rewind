/**
 * Unit tests for the snapshot-cleanup policy module (src/snapshot-cleanup.ts):
 * the live policy, the Config schema and the sweep. Cleanup runs
 * against a real snapshot tree under a temporary directory.
 */
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAX_FILE_BYTES, SnapshotStore } from '../src/store/index.ts'
import { DEFAULT_FILE_CHECKPOINTING_ENABLED, Config } from '../src/index.ts'
import {
  DEFAULT_CLEANUP_CONFIG,
  DEFAULT_MAX_AGE_DAYS,
  runAutoCleanupCheck,
  type CleanupConfig,
} from '../src/snapshot-cleanup.ts'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-rewind-cfg-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('runAutoCleanupCheck', () => {
  const day = 86_400_000
  const snapRoot = () => join(dir, 'snapshots')
  const deps = (policy: { ok: true; config: CleanupConfig } | { ok: false; error: string }) => ({
    pruner: new SnapshotStore(snapRoot()),
    readConfig: async () => policy,
    log: (_s: string): void => {},
  })
  const enabled = (): { ok: true; config: CleanupConfig } => ({ ok: true, config: { enabled: true, maxAgeDays: 30 } })

  /** One idle session directory: a legacy anchor whose members are 40 days old. */
  async function seedStale(sessionId: string): Promise<void> {
    const anchor = join(snapRoot(), sessionId, '1')
    await mkdir(anchor, { recursive: true })
    const file = join(anchor, 'x.json')
    await writeFile(file, '{}', 'utf8')
    const t = new Date(Date.now() - 40 * day)
    await utimes(file, t, t)
    await utimes(anchor, t, t)
    await utimes(join(snapRoot(), sessionId), t, t)
  }

  const staleExists = async (sessionId: string): Promise<boolean> =>
    new SnapshotStore(snapRoot()).exists(join(snapRoot(), sessionId))

  it('sweeps when enabled', async () => {
    await seedStale('old')
    await runAutoCleanupCheck(deps(enabled()), 'active')
    await expect(staleExists('old')).resolves.toBe(false)
  })

  it('never sweeps when disabled', async () => {
    await seedStale('old')
    await runAutoCleanupCheck(deps({ ok: true, config: { enabled: false, maxAgeDays: 30 } }), 'active')
    await expect(staleExists('old')).resolves.toBe(true)
  })

  it('fail-closes on a corrupt config and logs', async () => {
    await seedStale('old')
    const log = vi.fn()
    await runAutoCleanupCheck({ ...deps({ ok: false, error: 'config file is not valid JSON' }), log }, 'active')
    expect(log).toHaveBeenCalled()
    await expect(staleExists('old')).resolves.toBe(true) // nothing deleted
  })

  it('treats a missing config as the safe default (disabled)', async () => {
    await seedStale('old')
    await runAutoCleanupCheck(deps({ ok: true, config: { ...DEFAULT_CLEANUP_CONFIG } }), 'active')
    await expect(staleExists('old')).resolves.toBe(true)
  })

  it('never prunes the active session', async () => {
    await seedStale('active')
    await runAutoCleanupCheck(deps(enabled()), 'active')
    await expect(staleExists('active')).resolves.toBe(true) // skipped via keepActiveId
  })

  it('does not sweep when the mount is already aborted', async () => {
    await seedStale('old')
    const abort = new AbortController()
    abort.abort()
    await runAutoCleanupCheck({ ...deps(enabled()), signal: abort.signal }, 'active')
    await expect(staleExists('old')).resolves.toBe(true)
  })

  it('stops before the prune when the mount aborts while the policy loads', async () => {
    await seedStale('old')
    const abort = new AbortController()
    const base = deps(enabled())
    await runAutoCleanupCheck({
      ...base,
      signal: abort.signal,
      readConfig: async () => { abort.abort(); return base.readConfig() },
    }, 'active')
    await expect(staleExists('old')).resolves.toBe(true)
  })

  it('lets an in-flight prune finish when the mount aborts during it', async () => {
    await seedStale('old')
    const abort = new AbortController()
    const base = deps(enabled())
    await runAutoCleanupCheck({
      ...base,
      signal: abort.signal,
      pruner: {
        pruneStale: async (opts) => {
          abort.abort()
          return base.pruner.pruneStale(opts)
        },
      },
    }, 'active')
    await expect(staleExists('old')).resolves.toBe(false) // the sweep itself ran
  })
})

describe('Config schema', () => {
  it('the Config schema declares both cleanup fields as live with the shared defaults', () => {
    const resolved = Config({} as never) as {
      autoCleanupEnabled: { get(): unknown }
      autoCleanupMaxAgeDays: { get(): unknown }
    }
    expect(resolved.autoCleanupEnabled.get()).toBe(DEFAULT_CLEANUP_CONFIG.enabled)
    expect(resolved.autoCleanupMaxAgeDays.get()).toBe(DEFAULT_CLEANUP_CONFIG.maxAgeDays)
    expect(DEFAULT_MAX_AGE_DAYS).toBe(DEFAULT_CLEANUP_CONFIG.maxAgeDays)
  })

  it('the Config schema declares the file-checkpointing switch live and on by default', () => {
    const resolved = Config({} as never) as { fileCheckpointingEnabled: { get(): unknown } }
    expect(resolved.fileCheckpointingEnabled.get()).toBe(DEFAULT_FILE_CHECKPOINTING_ENABLED)
    expect(DEFAULT_FILE_CHECKPOINTING_ENABLED).toBe(true)
    expect(() => Config({ fileCheckpointingEnabled: 'yes' } as never)).toThrow()
  })

  it('the Config schema rejects a non-positive or non-integer autoCleanupMaxAgeDays', () => {
    for (const value of [0, -1, 2.5, Number.NaN]) {
      expect(() => Config({ autoCleanupMaxAgeDays: value } as never)).toThrow()
    }
  })

  it('the Config schema rejects a non-boolean autoCleanupEnabled', () => {
    expect(() => Config({ autoCleanupEnabled: 'yes' } as never)).toThrow()
  })

  it('the Config schema defaults and validates the per-file cap', () => {
    const resolved = Config({} as never) as { maxFileBytes: number }
    expect(resolved.maxFileBytes).toBe(DEFAULT_MAX_FILE_BYTES)
    // `0` is the documented "no cap" value.
    expect((Config({ maxFileBytes: 0 } as never) as { maxFileBytes: number }).maxFileBytes).toBe(0)
    for (const value of [-1, 1.5, Number.NaN]) {
      expect(() => Config({ maxFileBytes: value } as never)).toThrow()
    }
  })

  it('ignores removed options instead of failing the mount', () => {
    // Old settings documents may still carry these fields; they have no meaning
    // in the current model and must not break plugin load.
    const resolved = Config({
      dedup: false,
      maxAnchorGroups: 0,
      autoSweepIntervalMs: 0,
    } as never) as Record<string, unknown>
    expect(resolved.maxFileBytes).toBe(DEFAULT_MAX_FILE_BYTES)
  })
})
