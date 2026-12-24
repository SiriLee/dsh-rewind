/**
 * dsh-rewind host half: the v1 engine routes, the Claude-Code-style checkpoint
 * store and the automatic snapshot cleanup, composed as one dual-face bundle
 * row (the browser half, which carries the `/rewind` and `/undo` commands,
 * lives in `src/client/`).
 *
 * Rewind mechanism: planning is pure (`src/rewind.ts`); execution appends a
 * marker `user/message` whose `surfaceOp` replaces the target and every surface
 * node after it with itself, cutting only the model-visible surface
 * (`docs/architecture.md`).
 *
 * File restore (mode `both`) follows the checkpoint model: one dense
 * `path → FileState` manifest per user message is captured at
 * `agent/pre-step` after the step is admitted, before any model call or tool
 * runs. A file first touched by `write`/`edit`/`apply_patch` after that point
 * stages a v1 pre-touch preimage at the `tools/execute` around-dispatch stage
 * (after approval, before the body). The row is written to the current manifest
 * only for paths the tracked call reports through `fs/observed`, so a denied
 * call records nothing. Versions live as shared raw byte files; a
 * rewind reconciles the target manifest against the live disk and applies
 * per-file atomic replaces/deletes. The store keeps the newest 100 manifests
 * per session and survives a host restart. See `src/store/index.ts`.
 *
 * @module dsh-rewind
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { FileSystem } from '@deepseek-ai/dsh-fs'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { WorkingDirectoryService } from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-settings'
import z from '@deepseek-ai/schemastery'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { formatStoreWarning } from './store-warnings.ts'
import { listRewindCandidates } from './rewind.ts'
import {
  CONTRACT_VERSION,
  ensureStoreSession,
  RewindEngine,
  seqOfUserMessage,
  storeSessionOf,
  type FilesCommit,
} from './engine.ts'
import { DEFAULT_MAX_FILE_BYTES, SnapshotStore, type RestoreOutcome } from './store/index.ts'
import {
  DEFAULT_CLEANUP_CONFIG,
  runAutoCleanupCheck,
  type CleanupConfig,
  type CleanupSettings,
} from './snapshot-cleanup.ts'

export { SnapshotStore } from './store/index.ts'
export type { Checkpoint, FileImpact, FileState, PruneStaleReport, RestoreOutcome, SkippedPath, StoreSession } from './store/index.ts'

export const name = 'dsh-rewind'
export const inject = ['tools', 'settings']

/** The public engine contract's exact routes, below Connection's `/api` channel. */
const CONTRACT_HEALTH_PATH = '/api/dsh-rewind/v1/health'
const CONTRACT_PREVIEW_PATH = '/api/dsh-rewind/v1/preview'
const CONTRACT_COMMIT_PATH = '/api/dsh-rewind/v1/commit'

/** The `/rewind` picker's internal candidate read. */
const REWIND_CANDIDATES_PATH = '/api/dsh-rewind/candidates'

/** Plugin config. */
export interface RewindConfig {
  /** Checkpoint store root (exact path; beats the harness-home default). */
  readonly snapshotDir?: string
  /** Harness home override (`config.dshHome` > `$DSH_HOME` > `~/.dsh`); feeds the default snapshot/cleanup paths. */
  readonly dshHome?: string
  /** Per-file checkpoint cap in bytes; `0` disables the cap. Default {@link DEFAULT_MAX_FILE_BYTES}. */
  readonly maxFileBytes?: number
}

/** Who owns the action interface while a takeover claim is present. */
export type UiOwner = 'auto' | 'self'

/** The default for {@link UiOwner}: respect a third-party claim. */
export const DEFAULT_UI_OWNER: UiOwner = 'auto'

/** Sub-directory of the harness home holding this plugin's snapshots. */
const SNAPSHOT_DIR_NAME = 'rewind-snapshots'

/** The default for {@link FileCheckpointingSettings.fileCheckpointingEnabled}. */
export const DEFAULT_FILE_CHECKPOINTING_ENABLED = true

/**
 * The live file-checkpointing switch (Claude Code's
 * `fileCheckpointingEnabled`): whether NEW checkpoints may be recorded.
 */
export interface FileCheckpointingSettings {
  readonly fileCheckpointingEnabled: Volatile<boolean>
}

/**
 * The plugin's full configuration: store options plus the three user-editable
 * policy fields. `.volatile()` resolves them into live references for the
 * Plugins page; the names say what they gate, because a bare `enabled` would
 * read like the entry's own `disabled:` flag.
 */
export interface Config extends RewindConfig, CleanupSettings, FileCheckpointingSettings {
  /** `auto` respects `data-dsh-rewind-claim`; `self` always keeps the native UI. */
  readonly uiOwner?: Volatile<UiOwner>
}

/** The `Config` schema the host resolves and projects as this entry's form. */
export const Config = z.object({
  snapshotDir: z.string().required(false),
  dshHome: z.string().required(false),
  maxFileBytes: z.number().step(1).min(0).default(DEFAULT_MAX_FILE_BYTES),
  uiOwner: z.union(['auto', 'self']).default(DEFAULT_UI_OWNER).volatile(),
  fileCheckpointingEnabled: z.boolean().default(DEFAULT_FILE_CHECKPOINTING_ENABLED).volatile(),
  autoCleanupEnabled: z.boolean().default(DEFAULT_CLEANUP_CONFIG.enabled).volatile(),
  autoCleanupMaxAgeDays: z.number().step(1).min(1).default(DEFAULT_CLEANUP_CONFIG.maxAgeDays).volatile(),
})

/** Whether new checkpoints may be recorded. Absent config keeps the default (on). */
function isFileCheckpointingEnabled(config: Config | undefined): boolean {
  return config?.fileCheckpointingEnabled?.get() !== false
}

/**
 * Tool names whose mutations the checkpoint tracker follows. `apply_patch`
 * carries its paths inside the patch text, not in `file_path`.
 * `str_replace_editor` is not tracked: it is an optional package, not a
 * default tool.
 */
const TRACKED_TOOLS = new Set(['write', 'edit', 'apply_patch'])

/**
 * Whether a session is a subagent child: a direct-delegation session this
 * plugin neither tracks nor rewinds. THE single predicate for every skip site —
 * checkpoint creation, first-touch capture, the agent-created load, and the
 * lazy cleanup trigger. The Harness refuses every generic
 * Session RPC for such an identity (`session/agent-busy`, "use subagent
 * delivery for this child session"), so a checkpoint recorded under a child
 * session id could never be restored by ANY rewind — parent or child — and
 * `/rewind` cannot even execute there. One predicate keeps those facts from
 * drifting apart again (SiriLee/dsh-rewind#26).
 */
function isSubagentSession(session: Session): boolean {
  const header = session.header
  return header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0
}

/**
 * Paths a patch mutates, from its `*** Add/Update/Delete File:` headers and an
 * update's optional `*** Move to:` line. Malformed input yields none; the tool
 * reports the syntax. Exported for tests.
 */
export function applyPatchPaths(input: string): readonly string[] {
  const paths: string[] = []
  for (const line of input.split('\n')) {
    const text = line.trimEnd()
    const header = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/.exec(text)
    if (header !== null) {
      const path = header[1]!.trim()
      if (path.length > 0) paths.push(path)
      continue
    }
    const move = /^\*\*\* Move to: (.+)$/.exec(text)
    if (move !== null) {
      const path = move[1]!.trim()
      if (path.length > 0) paths.push(path)
    }
  }
  return [...new Set(paths)]
}

/** Paths a tracked tool call mutates, in call order. */
function mutationPathsOf(exec: ToolExecution): readonly string[] {
  if (exec.name === 'write' || exec.name === 'edit') {
    const path = (exec.arguments as { file_path?: unknown }).file_path
    return typeof path === 'string' ? [path] : []
  }
  if (exec.name === 'apply_patch') {
    const input = (exec.arguments as { input?: unknown }).input
    return typeof input === 'string' ? applyPatchPaths(input) : []
  }
  return []
}

/** One first-touch preimage staged for a tool call, awaiting host confirmation. */
interface StagedEntry {
  readonly path: string
  readonly token: string
}

/** The staged work and observed mutations of one in-flight tool call. */
interface StagedCall {
  readonly sessionId: string
  readonly entries: Map<string, StagedEntry>
  readonly observed: Set<string>
}

/** True for the harness fs abort (a normal cancel, never a diagnostic). */
function isFsAbort(error: unknown): boolean {
  return (error as { readonly code?: unknown } | null)?.code === 'FS_ABORTED'
}

/**
 * Stage the pre-touch state of every path a tracked tool call mutates, during
 * `tools/execute` (after approval, before the body). An `apply_patch` add or
 * move destination that does not exist yet is staged as absent, so a rewind
 * deletes it. The store rejects non-regular targets, hard links, over-cap files
 * and a missing current checkpoint; this function only resolves and maps each
 * path. Nothing becomes restorable until the tracked call reports the path
 * through `fs/observed`.
 */
async function stageFirstTouch(
  ctx: Context,
  fs: FileSystem,
  workingDirectory: WorkingDirectoryService,
  store: SnapshotStore,
  exec: ToolExecution,
  active: Map<object, StagedCall>,
): Promise<StagedCall | undefined> {
  if (!TRACKED_TOOLS.has(exec.name)) return
  const agent = exec.agent
  if (agent === undefined) return
  if (isSubagentSession(agent.session)) return
  // A call bound to a remote execution host edits that machine's files; a local checkpoint would capture the wrong file.
  if (exec.host !== undefined) return
  const paths = mutationPathsOf(exec)
  if (paths.length === 0) return
  const cwd = await workingDirectory.ensure(agent, exec.signal)
  await ensureStoreSession(store, agent.session, message => ctx.logger.warn(message))
  const call: StagedCall = { sessionId: agent.session.id, entries: new Map(), observed: new Set() }
  for (const path of paths) {
    let target: Awaited<ReturnType<FileSystem['resolve']>>
    try {
      target = await fs.resolve(path, { cwd, signal: exec.signal })
    } catch (error) {
      // A genuine resolution failure silently loses this path's checkpoint; a
      // cancelled run is expected and stays silent.
      if (!isFsAbort(error)) {
        ctx.logger.warn(`[dsh-rewind] first-touch resolve failed for ${path}: ${error instanceof Error ? error.message : String(error)}`)
      }
      continue
    }
    try {
      // A non-local backend has no host path a node:fs restore could safely touch.
      if (fs.processPathFromHostPath(target.displayPath) === undefined) continue
      if (call.entries.has(target.displayPath)) continue
      const { staged, token, warnings } = await store.stageFirstTouch(agent.session.id, target.displayPath)
      for (const warning of warnings) ctx.logger.warn(`[dsh-rewind] ${formatStoreWarning(warning)}`)
      if (staged && token !== null) call.entries.set(target.displayPath, { path: target.displayPath, token })
    } catch (error) {
      ctx.logger.warn(`[dsh-rewind] first-touch stage failed for ${path}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (call.entries.size === 0) return
  active.set(exec, call)
  return call
}

/**
 * Commit the staged preimages the tracked call reported through `fs/observed`,
 * and discard the rest. Runs before the tool result returns so the next
 * manifest boundary sees the committed rows.
 */
async function finishStaged(
  ctx: Context,
  store: SnapshotStore,
  active: Map<object, StagedCall>,
  exec: ToolExecution,
  call: StagedCall,
): Promise<void> {
  active.delete(exec)
  for (const entry of call.entries.values()) {
    try {
      if (call.observed.has(entry.path)) {
        const { warnings } = await store.commitFirstTouch(call.sessionId, entry.token)
        for (const warning of warnings) ctx.logger.warn(`[dsh-rewind] ${formatStoreWarning(warning)}`)
      } else {
        await store.discardFirstTouch(call.sessionId, entry.token)
      }
    } catch (error) {
      ctx.logger.warn(`[dsh-rewind] first-touch commit failed for ${entry.path}: ${error instanceof Error ? error.message : String(error)}`)
      await store.discardFirstTouch(call.sessionId, entry.token).catch(() => undefined)
    }
  }
}

/** Handler shape of the Host Connection exact Fetch registry. */
type RewindFetchHandler = (request: Request) => Promise<Response>

/** One exact Fetch route this plugin registers on `ctx.connection`. */
interface RewindFetchRoute {
  readonly path: string
  readonly methods: readonly ('GET' | 'POST')[]
  readonly requestBody: 'buffered'
  readonly fetch: RewindFetchHandler
}

/** The slice of `ctx.connection` this plugin registers on. */
interface RewindFetchHost {
  readonly fetch: { register(route: RewindFetchRoute): () => Promise<void> }
}

/** The slice of `ctx.agents` the route handlers resolve a live agent through. */
interface AgentLookup {
  get(sessionId: SessionId): Agent | undefined
}

/** True for a plain object payload. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** JSON envelope of the candidate read. */
type CandidatesResult =
  | { readonly ok: true; readonly value: { readonly candidates: unknown } }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string; readonly details: object } }

/** Build the candidate handler. */
function createCandidatesHandler(agentsOf: () => AgentLookup | undefined): RewindFetchHandler {
  return async (request) => {
    const failure = (code: string, message: string): Response => Response.json({
      ok: false,
      error: { code, message, details: {} },
    } satisfies CandidatesResult)
    try {
      if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
        return new Response('content type must be application/json', { status: 415 })
      }
      let payload: unknown
      try {
        payload = await request.json()
      } catch {
        return failure('rewind/bad-request', 'body is not JSON')
      }
      if (!isRecord(payload)) return failure('rewind/bad-request', 'invalid payload')
      const sessionId = payload['sessionId']
      if (typeof sessionId !== 'string' || sessionId.length === 0) {
        return failure('rewind/bad-request', 'sessionId must be a non-empty string')
      }
      const agents = agentsOf()
      if (agents === undefined) return failure('rewind/agents-unavailable', 'agent registry is unavailable')
      const agent = agents.get(sessionId as SessionId)
      if (agent === undefined) return failure('rewind/session-not-found', `session ${sessionId} is not attached`)
      // Full surface (the store's 100-candidate window), not the loaded chat window.
      return Response.json({
        ok: true,
        value: { candidates: listRewindCandidates(await agent.session.readEvents(), agent.session.surface.nodes) },
      } satisfies CandidatesResult)
    } catch (error) {
      return failure('rewind/failed', error instanceof Error ? error.message : String(error))
    }
  }
}

/** HTTP status of each stable contract failure. */
const CONTRACT_STATUS: Record<ContractErrorCode, number> = {
  'bad-request': 400,
  'session-not-found': 404,
  'target-missing': 404,
  'head-changed': 409,
  'turn-running': 409,
  'commit-in-flight': 409,
  'internal': 500,
}

/** The stable failure codes the v1 routes can return. */
type ContractErrorCode =
  | 'bad-request'
  | 'session-not-found'
  | 'target-missing'
  | 'head-changed'
  | 'turn-running'
  | 'commit-in-flight'
  | 'internal'

/** Encode one failed contract response. */
function contractFailure(code: ContractErrorCode, message: string): Response {
  return Response.json({ ok: false, error: { code, message } }, { status: CONTRACT_STATUS[code] })
}

/** Encode one successful contract response. */
function contractSuccess(value: unknown): Response {
  return Response.json({ ok: true, value })
}

/** Read a JSON-object request body, or the response refusing it. */
async function readContractPayload(request: Request): Promise<
  { readonly ok: true; readonly payload: Record<string, unknown> } | { readonly ok: false; readonly response: Response }
> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') {
    return { ok: false, response: contractFailure('bad-request', 'content-type must be application/json') }
  }
  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return { ok: false, response: contractFailure('bad-request', 'body is not JSON') }
  }
  if (!isRecord(payload)) {
    return { ok: false, response: contractFailure('bad-request', 'body must be a JSON object') }
  }
  return { ok: true, payload }
}

/** The inputs one mounted contract adapter needs. */
interface ContractRouteDeps {
  readonly engine: RewindEngine
  readonly agents: () => AgentLookup | undefined
  /** Re-sync the observation cache after a committed file restore. */
  readonly syncFiles: (agent: Agent, files: FilesCommit | undefined) => Promise<void>
  readonly logError: (message: string) => void
}

/** Build the three exact route handlers of the public v1 contract. */
function createContractHandlers(deps: ContractRouteDeps): {
  readonly health: RewindFetchHandler
  readonly preview: RewindFetchHandler
  readonly commit: RewindFetchHandler
} {
  /** Resolve one payload's session to its live agent, or the contract failure. */
  const agentOf = (payload: Record<string, unknown>): Agent | Response => {
    const sessionId = payload['sessionId']
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      return contractFailure('bad-request', 'sessionId must be a non-empty string')
    }
    const agents = deps.agents()
    if (agents === undefined) {
      deps.logError('[dsh-rewind] the agent registry is unavailable')
      return contractFailure('internal', 'the agent registry is unavailable')
    }
    const agent = agents.get(sessionId as SessionId)
    if (agent === undefined) {
      return contractFailure('session-not-found', `session ${sessionId} is not attached`)
    }
    return agent
  }

  const health: RewindFetchHandler = async () => contractSuccess({ contract: CONTRACT_VERSION })

  /**
   * Resolve a v1 payload's target: exactly one of `seq` or `messageId`. The
   * official user-action slot addresses a message by identity, so the host
   * owns the id-to-seq lookup.
   */
  const targetSeqOf = async (payload: Record<string, unknown>, session: Session): Promise<number | Response> => {
    const seq = payload['seq']
    const messageId = payload['messageId']
    if (seq !== undefined) {
      if (messageId !== undefined) return contractFailure('bad-request', 'give seq or messageId, not both')
      if (typeof seq !== 'number' || !Number.isSafeInteger(seq)) {
        return contractFailure('bad-request', 'seq must be an integer')
      }
      return seq
    }
    if (typeof messageId !== 'string' || messageId.length === 0) {
      return contractFailure('bad-request', 'either seq or messageId is required')
    }
    const resolved = seqOfUserMessage(await session.readEvents(), messageId)
    return resolved === undefined
      ? contractFailure('target-missing', `no user message with id ${messageId}`)
      : resolved
  }

  const preview: RewindFetchHandler = async (request) => {
    const parsed = await readContractPayload(request)
    if (!parsed.ok) return parsed.response
    const agent = agentOf(parsed.payload)
    if (agent instanceof Response) return agent
    const seq = await targetSeqOf(parsed.payload, agent.session)
    if (seq instanceof Response) return seq
    const result = await deps.engine.preview({ session: agent.session, seq })
    if (!result.ok) {
      if (result.code === 'internal') deps.logError(`[dsh-rewind] preview failed: ${result.message}`)
      return contractFailure(result.code, result.message)
    }
    const { headSeq, withdraw, files } = result.value
    return contractSuccess({
      headSeq,
      withdraw,
      files: files.available
        ? { available: true, changes: files.changes, skipped: files.skipped }
        : { available: false, reason: files.reason },
    })
  }

  const commit: RewindFetchHandler = async (request) => {
    const parsed = await readContractPayload(request)
    if (!parsed.ok) return parsed.response
    const agent = agentOf(parsed.payload)
    if (agent instanceof Response) return agent
    const seq = await targetSeqOf(parsed.payload, agent.session)
    if (seq instanceof Response) return seq
    const headSeq = parsed.payload['headSeq']
    const mode = parsed.payload['mode']
    if (typeof headSeq !== 'number' || !Number.isSafeInteger(headSeq)) {
      return contractFailure('bad-request', 'headSeq must be an integer')
    }
    if (mode !== 'conversation' && mode !== 'files' && mode !== 'both') {
      return contractFailure('bad-request', 'mode must be conversation, files or both')
    }
    const result = await deps.engine.commit({ agent, seq, headSeq, mode })
    if (!result.ok) {
      if (result.code === 'internal') deps.logError(`[dsh-rewind] commit failed: ${result.message}`)
      return contractFailure(result.code, result.message)
    }
    await deps.syncFiles(agent, result.value.files)
    const value: Record<string, unknown> = {}
    if (result.value.conversation !== undefined) value['conversation'] = result.value.conversation
    const files = result.value.files
    if (files !== undefined) {
      value['files'] = files.applied
        ? {
          applied: true,
          restored: files.restored,
          deleted: files.deleted,
          skipped: files.skipped,
          failed: files.failed,
        }
        : { applied: false, reason: files.reason }
    }
    return contractSuccess(value)
  }

  /** Convert an unexpected adapter fault into the contract's `internal`. */
  const guard = (handler: RewindFetchHandler): RewindFetchHandler => async (request) => {
    try {
      return await handler(request)
    } catch (error) {
      deps.logError(`[dsh-rewind] contract route failed: ${error instanceof Error ? error.message : String(error)}`)
      return contractFailure('internal', 'internal error')
    }
  }
  return { health: guard(health), preview: guard(preview), commit: guard(commit) }
}

/**
 * Resolve a restored/deleted display path back into an fs target, or
 * undefined on resolution failure (the sync then skips the file silently).
 */
async function resolveObservationTarget(
  fs: FileSystem,
  path: string,
): Promise<Awaited<ReturnType<FileSystem['resolve']>> | undefined> {
  try {
    return await fs.resolve(path)
  } catch {
    return undefined
  }
}

/**
 * Re-sync the harness fs-observation-policy's per-session observation cache
 * after a both-mode restore. The restore writes/deletes through plain
 * `node:fs`, which the policy layer cannot see — that is about the
 * observation cache, not permission enforcement (the restore still touches
 * only the checkpoint plan's path set). Without this sync, the same
 * session's next write of a restored or rewind-deleted file is judged against
 * the STALE pre-restore observation (the file still "present" at its old
 * version), so the write tool's intent becomes `replaceIfVersion` and
 * `fs-local` refuses the now-missing file with `FS_STALE_VERSION` ("file no
 * longer exists — re-read the file, then retry") — even though the agent is
 * legitimately creating a fresh file after the rewind.
 *
 * Emitting authoritative observations on the same public `fs/observed` event
 * the read/write tools emit tells the policy layer the truth it cannot learn
 * otherwise: deleted files become `{ kind: 'absent' }` (next write uses
 * `createIfAbsent`); restored files become `{ kind: 'present', version }`
 * from a fresh stat (next write CASes against the current version and
 * succeeds). The safety model is unchanged: a LATER external modification
 * after this sync still trips the stale guard exactly as before — only the
 * inconsistency CREATED BY THE RESTORE ITSELF is healed.
 *
 * Per-file failures are silent no-ops: without fs, or when resolve/stat
 * fails, the pre-existing behavior (the write tool's remediated stale error
 * with its re-read hint) remains the fallback.
 *
 * @param ctx - context carrying the `fs/observed` event bus.
 * @param fs - the fs service, or undefined when the deployment has none.
 * @param agent - the rewound agent; its session is the observation owner.
 * @param outcome - the restore outcome (deleted/restored paths to sync).
 */
async function syncRestoreObservations(
  ctx: Context,
  fs: FileSystem | undefined,
  agent: Agent,
  outcome: RestoreOutcome,
): Promise<void> {
  if (fs === undefined) return
  const actor = { agent }
  for (const path of outcome.deleted) {
    const target = await resolveObservationTarget(fs, path)
    if (target === undefined) continue
    ctx.emit('fs/observed', target, { kind: 'absent' }, actor)
  }
  for (const path of outcome.restored) {
    const target = await resolveObservationTarget(fs, path)
    if (target === undefined) continue
    const info = await fs.stat(target).catch(() => undefined)
    if (info === undefined) continue
    ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, actor)
  }
}

/**
 * Re-sync the harness fs-observation policy after a committed file restore. The
 * restore writes through plain `node:fs`, invisible to the observation layer
 * (see `syncRestoreObservations`); an unavailable fs service degrades to a no-op.
 */
async function syncCommittedFiles(
  ctx: Context,
  fs: FileSystem | undefined,
  agent: Agent,
  files: FilesCommit | undefined,
): Promise<void> {
  if (files?.applied !== true) return
  await syncRestoreObservations(ctx, fs, agent, {
    restored: [...files.restored],
    deleted: [...files.deleted],
    skipped: [],
    failed: [],
    noCheckpoint: false,
  })
}

/** One mount's lazy auto-cleanup latch. */
interface CleanupGate {
  checked: boolean
}

/**
 * Lazy auto-cleanup gate. The first session activity of a mount (a user
 * message or a tool call) checks the live policy and, when enabled, runs the
 * sweep. After that the mount does not check again; a restart or remount
 * resets the gate. Runs in the background (voided by callers) and NEVER
 * rejects: an unavailable config fail-closes (deletes nothing) and logs, and a
 * prune failure logs — neither blocks the activity that triggered it. The
 * active `sessionId` is the one directory that must never be pruned.
 *
 * Each `apply` owns its gate, so a live disable → enable round trip gets a
 * fresh check instead of inheriting another mount's "already checked" latch.
 * @param gate - this mount's latch; set before the sweep begins.
 * @param signal - the mount's lifecycle signal; an aborted mount prunes nothing.
 */
async function maybeRunAutoCleanup(
  ctx: Context,
  store: SnapshotStore,
  sessionId: string | undefined,
  config: Config | undefined,
  signal: AbortSignal | undefined,
  gate: CleanupGate,
): Promise<void> {
  if (gate.checked || signal?.aborted === true) return
  gate.checked = true
  try {
    await runAutoCleanupCheck({
      pruner: store,
      readConfig: () => readCleanupPolicy(config),
      log: msg => ctx.logger.warn(msg),
      ...(signal === undefined ? {} : { signal }),
    }, sessionId)
  } catch (error) {
    // The helper is contracted never to reject; this covers the one remaining
    // path — a logger on an already-disposed context — so an unload can never
    // surface as an unhandled rejection.
    try {
      ctx.logger.warn(`[dsh-rewind] snapshot auto-cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
    } catch {
      // The context is disposed and its logger is gone: nothing left to report.
    }
  }
}

/**
 * Read the resolved cleanup policy from this mount's live config. Without a
 * resolved config the read fails closed: an error, deleting nothing.
 */
async function readCleanupPolicy(
  config: Config | undefined,
): Promise<{ ok: true; config: CleanupConfig } | { ok: false; error: string }> {
  if (config === undefined) {
    return { ok: false, error: 'snapshot cleanup policy unavailable' }
  }
  return {
    ok: true,
    config: {
      enabled: config.autoCleanupEnabled.get() ?? DEFAULT_CLEANUP_CONFIG.enabled,
      maxAgeDays: config.autoCleanupMaxAgeDays.get() ?? DEFAULT_CLEANUP_CONFIG.maxAgeDays,
    },
  }
}

/**
 * Mount the checkpoint pipeline and the automatic cleanup trigger: dense
 * manifests at `agent/pre-step` and first-touch rows at `tools/execute`.
 *
 * The checkpoint pipeline mounts through a dynamic
 * `ctx.inject(['fs', 'workingDirectory'])`:
 * it takes effect whenever those services become available and never fails the
 * plugin's load in a deployment without them (without fs, no checkpoints are
 * recorded and `both` restores report no checkpoint).
 *
 * The pre-step listener is prepended so it observes the final decision after
 * every other listener, then `await next()`; a rejected step creates nothing.
 * First touches are staged in `tools/execute` (the around-dispatch stage), NOT
 * in `tools/pre-execute`: a pre-execute `{ kind: 'ask' }` short-circuit from
 * another plugin (e.g. dsh-edit-approval) skips later pre-execute listeners.
 * After the body, only the paths the tracked call reports through `fs/observed`
 * are committed; the rest are discarded.
 *
 * @param ctx - context carrying `tools` and an optional `fs`.
 * @param config - resolved plugin config: the store options (`snapshotDir`,
 *  `maxFileBytes`), the harness-home override that resolves the default store
 *  root, plus the live policy (`fileCheckpointingEnabled`, cleanup
 *  `enabled`/`maxAgeDays`).
 */
export function apply(ctx: Context, config?: Config): void {
  // Fresh per-mount host state: a fired sweep gate would otherwise survive a
  // live disable → enable round trip.
  const cleanupGate: CleanupGate = { checked: false }
  // Cancels this mount's in-flight background work when the fiber disposes: the
  // live plugin manager can unload the plugin at any moment, and neither async
  // listener body may keep writing to disk or reading a disposed service.
  const lifecycle = new AbortController()
  ctx.effect(() => () => { lifecycle.abort() }, 'dsh-rewind lifecycle abort')

  // Own config card, so opt out of the schema-generated page (`autoGenerate`).
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'dsh-rewind page policy')
  })

  const storeRoot = config?.snapshotDir ?? join(resolveDshHome(config?.dshHome), SNAPSHOT_DIR_NAME)
  const store = new SnapshotStore(storeRoot, { maxFileBytes: config?.maxFileBytes })
  if (!store.available) {
    ctx.logger.warn(`[dsh-rewind] native checkpoint store unavailable; file checkpoints and restore are disabled (${store.unavailableReason})`)
  }
  // Host-internal engine: one commit per session, shared by the public contract.
  const engine = new RewindEngine({
    store,
    log: message => ctx.logger.warn(message),
  })
  // The fs service, captured from the dynamic `ctx.inject(['fs'])` scope and
  // handed to the v1 commit route for the post-restore observation sync.
  // Undefined until the service mounts (or in fs-less deployments): the sync
  // then degrades to a no-op and the pre-existing stale-error fallback stays.
  let fsService: FileSystem | undefined

  // Load the session's checkpoint store before queued work runs. This is where
  // the store reconciles meta, drops orphans/corrupt manifests, retains the
  // newest window and GCs; a store from a newer build is marked unavailable
  // (conversation rewind still works). Subagent sessions are skipped: their
  // edits are not tracked and a rewind cannot execute there.
  ctx.on('agent/created', async ({ agent }: { agent: Agent }) => {
    const session = agent.session
    if (isSubagentSession(session)) return
    try {
      if (lifecycle.signal.aborted) return
      const { warnings } = await store.loadSession(await storeSessionOf(session), { force: true })
      for (const warning of warnings) ctx.logger.warn(`[dsh-rewind] ${formatStoreWarning(warning)}`)
    } catch (error) {
      ctx.logger.warn(`[dsh-rewind] checkpoint store load failed for ${session.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }, { global: true })

  // Pre-step is the message boundary: after `next()` so a rejected step or a
  // later listener's rewrite is honored, before `step()` appends the user
  // messages and before any model/tool work. `prepend` makes this the
  // outermost listener, so the decision is final. The boundary only needs the
  // store, so it is registered globally: a missing or remounted fs service
  // cannot silently stop checkpoint creation.
  ctx.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    if (decision.kind !== 'enter' || lifecycle.signal.aborted) return decision
    const session = agent.session
    if (isSubagentSession(session)) return decision
    // Subagents returned above; only a real session may claim the sweep's
    // active-session exemption.
    void maybeRunAutoCleanup(ctx, store, session.id, config, lifecycle.signal, cleanupGate)
    try {
      if (!isFileCheckpointingEnabled(config)) {
        // The off period is a coverage gap: the previous message's manifest
        // must not receive first-touch rows after the switch flips back on.
        await store.abandonCurrent(session.id).catch(() => undefined)
        return decision
      }
      if (engine.isCommitting(session.id)) return decision
      await ensureStoreSession(store, session, message => ctx.logger.warn(message))
      const batch: string[] = []
      const seen = new Set<string>()
      for (const message of decision.messages) {
        if (message.source.kind !== 'user' || seen.has(message.id)) continue
        seen.add(message.id)
        batch.push(message.id)
      }
      if (batch.length === 0) return decision
      const { warnings } = await store.createCheckpoints(session.id, session.header.version, batch)
      for (const warning of warnings) ctx.logger.warn(`[dsh-rewind] ${formatStoreWarning(warning)}`)
    } catch (error) {
      // A checkpoint failure must not consume the user's message. Drop the
      // current reference so this turn's later first touches are skipped, and
      // let the next admitted step retry from the same tracked set.
      await store.abandonCurrent(agent.session.id).catch(() => undefined)
      ctx.logger.warn(`[dsh-rewind] checkpoint creation failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    return decision
  }, { prepend: true, global: true })

  // Read-only queries travel over exact `/api` routes; the Fetch registry does
  // not read `webServer` from Connection's own context. See audit U10.
  ctx.inject(['connection'], (scope) => {
    const connection = (scope as unknown as { readonly connection?: RewindFetchHost }).connection
    if (connection === undefined) return
    const agentsOf = (): AgentLookup | undefined => scope.get('agents') as AgentLookup | undefined
    /** Register one exact route; a failure costs only that route. */
    const registerRoute = (path: string, methods: readonly ('GET' | 'POST')[], handler: RewindFetchHandler): void => {
      try {
        scope.effect(() => connection.fetch.register({
          path,
          methods,
          requestBody: 'buffered',
          fetch: handler,
        }), `dsh-rewind ${path} route`)
      } catch (error) {
        ctx.logger.error(`[dsh-rewind] route registration failed for ${path}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    // The public engine contract.
    const contract = createContractHandlers({
      engine,
      agents: agentsOf,
      syncFiles: (agent, files) => syncCommittedFiles(ctx, fsService, agent, files),
      logError: message => ctx.logger.error(message),
    })
    registerRoute(CONTRACT_HEALTH_PATH, ['GET'], contract.health)
    registerRoute(CONTRACT_PREVIEW_PATH, ['POST'], contract.preview)
    registerRoute(CONTRACT_COMMIT_PATH, ['POST'], contract.commit)
    // Internal picker read: the full host surface, not the contract.
    registerRoute(REWIND_CANDIDATES_PATH, ['POST'], createCandidatesHandler(agentsOf))
  })

  ctx.inject(['fs', 'workingDirectory'], (scope) => {
    const fs = scope.fs
    const workingDirectory = scope.workingDirectory
    // Expose the fs service to the v1 commit route (restore observation sync).
    // Undefined before the service mounts: the sync then degrades to a no-op.
    fsService = fs
    // The scope disposes with either service: drop the captured reference so a
    // route can never hand a released instance to the observation sync.
    scope.effect(() => () => { fsService = undefined }, 'dsh-rewind fs capture')

    const active = new Map<object, StagedCall>()
    scope.on('fs/observed', (target, _observation, actor) => {
      if (actor === undefined) return
      active.get(actor)?.observed.add(target.displayPath)
    })

    scope.on('tools/execute', async (exec: ToolExecution, next): Promise<ToolExecutionResult> => {
      if (lifecycle.signal.aborted) return next()
      const session = exec.agent?.session
      if (session !== undefined && !isSubagentSession(session)) {
        void maybeRunAutoCleanup(ctx, store, session.id, config, lifecycle.signal, cleanupGate)
      }
      let staged: StagedCall | undefined
      try {
        if (!isFileCheckpointingEnabled(config)) {
          if (session !== undefined && !isSubagentSession(session)) {
            await store.abandonCurrent(session.id).catch(() => undefined)
          }
        } else {
          staged = await stageFirstTouch(ctx, fs, workingDirectory, store, exec, active)
        }
      } catch (error) {
        ctx.logger.warn(`[dsh-rewind] first-touch stage failed for ${exec.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
      try {
        return await next()
      } finally {
        if (staged !== undefined) await finishStaged(ctx, store, active, exec, staged)
      }
    })
  })
}
