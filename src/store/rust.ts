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
  type FileImpact,
  type PruneStaleReport,
  type RestoreOutcome,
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
  abandonCurrent(sessionId: string): Promise<string>
  preview(sessionId: string, messageId: string): Promise<string>
  restoreAfter(sessionId: string, messageId: string): Promise<string>
  pruneStale(keepActiveId: string | null, maxAgeDays: number, dryRun: boolean): Promise<string>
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
  private readonly native: NativeStore

  constructor(root: string, opts?: SnapshotStoreOptions) {
    const Native = loadNative()
    this.native = new Native(root, opts?.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES)
  }

  isLoaded(sessionId: string): boolean {
    return this.native.isLoaded(sessionId)
  }

  async exists(path: string): Promise<boolean> {
    return decode<boolean>(await this.native.exists(path))
  }

  async loadSession(session: StoreSession, opts?: { readonly force?: boolean }): Promise<{ warnings: StoreWarning[] }> {
    return decode(await this.native.loadSession(session.id, session.version, [...session.messageIds], opts?.force === true))
  }

  async createCheckpoints(
    sessionId: string,
    sessionVersion: number,
    messageIds: readonly string[],
  ): Promise<{ warnings: StoreWarning[] }> {
    return decode(await this.native.createCheckpoints(sessionId, sessionVersion, [...messageIds]))
  }

  async captureFirstTouch(sessionId: string, path: string): Promise<{ recorded: boolean; warnings: StoreWarning[] }> {
    return decode(await this.native.captureFirstTouch(sessionId, path))
  }

  async abandonCurrent(sessionId: string): Promise<void> {
    decode<null>(await this.native.abandonCurrent(sessionId))
  }

  async preview(sessionId: string, messageId: string): Promise<{
    readonly files: readonly FileImpact[]
    readonly skipped: readonly { readonly path: string; readonly reason: 'oversized' | 'unsafe' | 'parent' | 'missing' }[]
    readonly noCheckpoint: boolean
  }> {
    return decode(await this.native.preview(sessionId, messageId))
  }

  async restoreAfter(sessionId: string, messageId: string): Promise<RestoreOutcome> {
    return decode(await this.native.restoreAfter(sessionId, messageId))
  }

  async pruneStale(opts: {
    readonly keepActiveId?: string
    readonly maxAgeDays: number
    readonly dryRun?: boolean
  }): Promise<PruneStaleReport> {
    return decode(await this.native.pruneStale(opts.keepActiveId ?? null, opts.maxAgeDays, opts.dryRun === true))
  }

  async readStoreVersion(sessionId: string): Promise<number | null> {
    return decode(await this.native.readStoreVersion(sessionId))
  }
}
