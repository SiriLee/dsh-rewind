/**
 * JS shell for the Rust checkpoint store core.
 *
 * The native core owns all store state and per-session serialization. This
 * module only loads the platform addon, passes plain values and rehydrates the
 * contract's error classes.
 *
 * @module dsh-rewind/store/rust
 */

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_MAX_FILE_BYTES,
  UnknownStoreVersionError,
  type DeleteSessionReport,
  type FileImpact,
  type PruneStaleReport,
  type RestoreOutcome,
  type SkippedPath,
  type SnapshotStoreOptions,
  type StoreSession,
  type StoreWarning,
} from './contract.ts'

interface NativeStore {
  isLoaded(sessionId: string): boolean
  exists(path: string): Promise<string>
  loadSession(sessionId: string, sessionVersion: number, messageIds: string[], force: boolean): Promise<string>
  createCheckpoints(sessionId: string, sessionVersion: number, messageIds: string[]): Promise<string>
  captureFirstTouch(sessionId: string, path: string): Promise<string>
  stageFirstTouch(sessionId: string, path: string): Promise<string>
  commitFirstTouch(sessionId: string, token: string): Promise<string>
  discardFirstTouch(sessionId: string, token: string): Promise<string>
  abandonCurrent(sessionId: string): Promise<string>
  preview(sessionId: string, messageId: string): Promise<string>
  restoreAfter(sessionId: string, messageId: string): Promise<string>
  pruneStale(keepActiveId: string | null, maxAgeDays: number, dryRun: boolean): Promise<string>
  deleteSession(sessionId: string): Promise<string>
  readStoreVersion(sessionId: string): Promise<string>
}

type NativeStoreConstructor = new (root: string, maxFileBytes: number) => NativeStore

interface BridgeError {
  readonly kind: string
  readonly message: string
  readonly version?: number
  readonly source?: string
}

type BridgeFrame<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: BridgeError }

function packageRoot(): string {
  let current = dirname(fileURLToPath(import.meta.url))
  for (;;) {
    if (existsSync(join(current, 'package.json'))) return current
    const parent = dirname(current)
    if (parent === current) return current
    current = parent
  }
}

function isGlibcLinux(): boolean {
  try {
    const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
    return report?.header?.glibcVersionRuntime !== undefined
  } catch {
    return true
  }
}

function targetName(): string {
  switch (`${process.platform}-${process.arch}`) {
    case 'linux-x64':
      if (isGlibcLinux()) return 'linux-x64'
      break
    case 'linux-arm64':
      if (isGlibcLinux()) return 'linux-arm64'
      break
    case 'darwin-arm64':
      return 'macos-arm64'
    case 'darwin-x64':
      return 'macos-x64'
    case 'win32-x64':
      return 'win-x64'
  }
  throw new Error(`dsh-rewind native checkpoint store is not available for ${process.platform}-${process.arch}`)
}

function loadNative(): NativeStoreConstructor {
  const target = targetName()
  const addon = join(packageRoot(), 'lib', 'native', target, 'store.node')
  if (!existsSync(addon)) {
    throw new Error(`dsh-rewind native checkpoint store is missing for ${target}: ${addon}`)
  }
  const module = createRequire(import.meta.url)(addon) as { SnapshotStore: NativeStoreConstructor }
  return module.SnapshotStore
}

function decode<T>(raw: string): T {
  const frame = JSON.parse(raw) as BridgeFrame<T>
  if (frame.ok) return frame.value
  const { error } = frame
  if (error.kind === 'unsupported-version' && typeof error.version === 'number' && typeof error.source === 'string') {
    throw new UnknownStoreVersionError(error.version, error.source)
  }
  if (error.kind === 'range') throw new RangeError(error.message)
  throw new Error(error.message)
}

export class SnapshotStore {
  private readonly native: NativeStore | null
  /** Whether the native core loaded on this platform. */
  readonly available: boolean
  /** Why the native core is unavailable; null when loaded. */
  readonly unavailableReason: string | null

  constructor(root: string, opts?: SnapshotStoreOptions) {
    let native: NativeStore | null = null
    let reason: string | null = null
    try {
      const Native = loadNative()
      native = new Native(root, opts?.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES)
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error)
    }
    this.native = native
    this.available = native !== null
    this.unavailableReason = reason
  }

  isLoaded(sessionId: string): boolean {
    return this.native?.isLoaded(sessionId) ?? false
  }

  async exists(path: string): Promise<boolean> {
    const native = this.native
    return native === null ? false : decode<boolean>(await native.exists(path))
  }

  async loadSession(session: StoreSession, opts?: { readonly force?: boolean }): Promise<{ warnings: StoreWarning[] }> {
    const native = this.native
    return native === null
      ? { warnings: [] }
      : decode(await native.loadSession(session.id, session.version, [...session.messageIds], opts?.force === true))
  }

  async createCheckpoints(
    sessionId: string,
    sessionVersion: number,
    messageIds: readonly string[],
  ): Promise<{ warnings: StoreWarning[] }> {
    const native = this.native
    return native === null
      ? { warnings: [] }
      : decode(await native.createCheckpoints(sessionId, sessionVersion, [...messageIds]))
  }

  async captureFirstTouch(sessionId: string, path: string): Promise<{ recorded: boolean; warnings: StoreWarning[] }> {
    const native = this.native
    return native === null
      ? { recorded: false, warnings: [] }
      : decode(await native.captureFirstTouch(sessionId, path))
  }

  async stageFirstTouch(sessionId: string, path: string): Promise<{ staged: boolean; token: string | null; warnings: StoreWarning[] }> {
    const native = this.native
    return native === null
      ? { staged: false, token: null, warnings: [] }
      : decode(await native.stageFirstTouch(sessionId, path))
  }

  async commitFirstTouch(sessionId: string, token: string): Promise<{ recorded: boolean; warnings: StoreWarning[] }> {
    const native = this.native
    return native === null
      ? { recorded: false, warnings: [] }
      : decode(await native.commitFirstTouch(sessionId, token))
  }

  async discardFirstTouch(sessionId: string, token: string): Promise<void> {
    const native = this.native
    if (native !== null) decode<null>(await native.discardFirstTouch(sessionId, token))
  }

  async abandonCurrent(sessionId: string): Promise<void> {
    const native = this.native
    if (native !== null) decode<null>(await native.abandonCurrent(sessionId))
  }

  async preview(sessionId: string, messageId: string): Promise<{
    readonly files: readonly FileImpact[]
    readonly skipped: readonly SkippedPath[]
    readonly noCheckpoint: boolean
  }> {
    const native = this.native
    return native === null
      ? { files: [], skipped: [], noCheckpoint: true }
      : decode(await native.preview(sessionId, messageId))
  }

  async restoreAfter(sessionId: string, messageId: string): Promise<RestoreOutcome> {
    const native = this.native
    return native === null
      ? { restored: [], deleted: [], skipped: [], failed: [], noCheckpoint: true }
      : decode(await native.restoreAfter(sessionId, messageId))
  }

  async pruneStale(opts: {
    readonly keepActiveId?: string
    readonly maxAgeDays: number
    readonly dryRun?: boolean
  }): Promise<PruneStaleReport> {
    const native = this.native
    return native === null
      ? { scanned: 0, deleted: 0, freedBytes: 0, kept: 0, remainingBytes: 0, skippedActive: 0, dryRun: opts.dryRun === true }
      : decode(await native.pruneStale(opts.keepActiveId ?? null, opts.maxAgeDays, opts.dryRun === true))
  }

  async deleteSession(sessionId: string): Promise<DeleteSessionReport> {
    const native = this.native
    return native === null ? { removed: false } : decode(await native.deleteSession(sessionId))
  }

  async readStoreVersion(sessionId: string): Promise<number | null> {
    const native = this.native
    return native === null ? null : decode(await native.readStoreVersion(sessionId))
  }
}
