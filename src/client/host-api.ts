/**
 * The browser half of the v1 engine contract: preview and commit over the
 * plugin's exact `/api/dsh-rewind/v1` routes.
 *
 * The transport decodes envelopes and stable error codes; it never invents
 * localized copy. Callers branch on `code` and localize through their own
 * dictionaries (`./errors.ts`), and must ignore unknown fields.
 *
 * @module dsh-rewind/client/host-api
 */

import type { RewindCandidate } from './candidates.ts'
import { rewindLog } from './log.ts'

const TIMEOUT_MS = 8000

/** Stable failure codes the v1 routes can return. */
export type ContractErrorCode =
  | 'bad-request'
  | 'session-not-found'
  | 'target-missing'
  | 'head-changed'
  | 'turn-running'
  | 'commit-in-flight'
  | 'internal'

/** Why the file effect cannot run for a target. */
export type AvailabilityReason = 'no-checkpoint' | 'checkpointing-disabled' | 'store-unsupported'

/** Contract vocabulary for a path the file effect leaves alone. */
export type ContractSkipReason = 'oversized' | 'parent-changed' | 'unsafe' | 'missing'

/** The content a rewind withdraws. */
export interface Withdraw {
  readonly text: string
  /** Non-text content blocks, passed through from the host message. */
  readonly attachments: readonly unknown[]
}

/** One disk change the file effect would apply. */
export interface PreviewFileChange {
  readonly path: string
  readonly action: 'restore' | 'delete'
}

/** One path the file effect leaves alone. */
export interface PreviewSkipped {
  readonly path: string
  readonly reason: ContractSkipReason
}

/** File effect description: the diff, or why it cannot run. */
export type FilesPreview =
  | { readonly available: true; readonly changes: readonly PreviewFileChange[]; readonly skipped: readonly PreviewSkipped[] }
  | { readonly available: false; readonly reason: AvailabilityReason }

/** Result of the log-only `preview` part. */
export interface PreviewTextValue {
  readonly headSeq: number
  readonly withdraw: Withdraw
}

/** Result of the default `preview`: the text part plus the file effect. */
export interface PreviewValue extends PreviewTextValue {
  readonly files: FilesPreview
}

/** File effect result after a commit. */
export type FilesCommit =
  | {
    readonly applied: true
    readonly restored: readonly string[]
    readonly deleted: readonly string[]
    readonly skipped: readonly PreviewSkipped[]
    readonly failed: readonly { readonly path: string; readonly message: string }[]
  }
  | { readonly applied: false; readonly reason: AvailabilityReason }

/** Result of `commit`: only the requested effects are present. */
export interface CommitValue {
  readonly conversation?: { readonly rewound: true }
  readonly files?: FilesCommit
}

/** One decoded contract failure; `code` is kept raw for forward compatibility. */
export interface ContractFailure {
  readonly kind: 'error'
  readonly code: string
  readonly message: string
}

/** One settled preview call; `null` is a timeout/transport failure. */
export type PreviewOutcomeOf<T> = { readonly kind: 'success'; readonly value: T } | ContractFailure | null
export type PreviewOutcome = PreviewOutcomeOf<PreviewValue>
export type TextPreviewOutcome = PreviewOutcomeOf<PreviewTextValue>

/** A settled commit call; `null` is a timeout/transport failure. */
export type CommitOutcome = { readonly kind: 'success'; readonly value: CommitValue } | ContractFailure | null

/**
 * One rewind target: the log seq (commands and the steering row) or the
 * durable message id (the official `conversation.chat.user-actions` slot,
 * whose owner props carry no seq). The host resolves the id.
 */
export type RewindTarget = number | string

/** Fetch one target's preview; the popover's registered transport. */
export type PreviewCall = (sessionId: string, target: RewindTarget) => Promise<PreviewOutcome>

/** Fetch one target's log-only preview. */
export type TextPreviewCall = (sessionId: string, target: RewindTarget) => Promise<TextPreviewOutcome>

type QueryRoute = 'preview' | 'commit' | 'candidates'

type Result =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

/** A settled preview request at the transport boundary. */
type PreviewResult = { readonly ok: true; readonly value: unknown } | ContractFailure | null

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isResult(value: unknown): value is Result {
  if (!isRecord(value)) return false
  if (value['ok'] === true) return true
  if (value['ok'] !== false || !isRecord(value['error'])) return false
  const error = value['error']
  return typeof error['code'] === 'string' && typeof error['message'] === 'string'
}

function isAbort(error: unknown): boolean {
  const name = (error as { readonly name?: unknown } | null)?.name
  return name === 'AbortError' || name === 'TimeoutError'
}

function isAvailability(value: unknown): value is AvailabilityReason {
  return value === 'no-checkpoint' || value === 'checkpointing-disabled' || value === 'store-unsupported'
}

function isSkipReason(value: unknown): value is ContractSkipReason {
  return value === 'oversized' || value === 'parent-changed' || value === 'unsafe' || value === 'missing'
}

function isChange(value: unknown): value is PreviewFileChange {
  return isRecord(value)
    && typeof value['path'] === 'string'
    && (value['action'] === 'restore' || value['action'] === 'delete')
}

function isSkipped(value: unknown): value is PreviewSkipped {
  return isRecord(value) && typeof value['path'] === 'string' && isSkipReason(value['reason'])
}

function isWithdraw(value: unknown): value is Withdraw {
  return isRecord(value) && typeof value['text'] === 'string' && Array.isArray(value['attachments'])
}

function isFilesPreview(value: unknown): value is FilesPreview {
  if (!isRecord(value)) return false
  if (value['available'] === false) return isAvailability(value['reason'])
  return value['available'] === true
    && Array.isArray(value['changes']) && value['changes'].every(isChange)
    && Array.isArray(value['skipped']) && value['skipped'].every(isSkipped)
}

function isFilesCommit(value: unknown): value is FilesCommit {
  if (!isRecord(value)) return false
  if (value['applied'] === false) return isAvailability(value['reason'])
  return value['applied'] === true
    && Array.isArray(value['restored']) && value['restored'].every(path => typeof path === 'string')
    && Array.isArray(value['deleted']) && value['deleted'].every(path => typeof path === 'string')
    && Array.isArray(value['skipped']) && value['skipped'].every(isSkipped)
    && Array.isArray(value['failed'])
    && value['failed'].every(failed => isRecord(failed) && typeof failed['path'] === 'string' && typeof failed['message'] === 'string')
}

function isPreviewTextValue(value: unknown): value is PreviewTextValue {
  return isRecord(value)
    && typeof value['headSeq'] === 'number' && Number.isSafeInteger(value['headSeq'])
    && isWithdraw(value['withdraw'])
}

function isPreviewValue(value: unknown): value is PreviewValue {
  return isRecord(value) && isPreviewTextValue(value) && isFilesPreview(value['files'])
}

function isCommitValue(value: unknown): value is CommitValue {
  if (!isRecord(value)) return false
  const conversation = value['conversation']
  if (conversation !== undefined) {
    if (!isRecord(conversation) || conversation['rewound'] !== true) return false
  }
  const files = value['files']
  return files === undefined ? conversation !== undefined : isFilesCommit(files)
}

/** Build one JSON request for a contract payload. */
function init(signal: AbortSignal): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal,
  }
}

/** Decode one contract envelope; transport faults throw. */
async function settle(response: Response, route: QueryRoute): Promise<Result> {
  const result: unknown = await response.json().catch(() => undefined)
  if (!isResult(result)) throw new Error(`invalid response for ${route}`)
  return result
}

/** Decode one failure envelope without inventing a code. */
function failure(result: Extract<Result, { ok: false }>): ContractFailure {
  return { kind: 'error', code: result.error.code, message: result.error.message }
}

/** Narrow one internal candidate row. */
function isCandidate(value: unknown): value is RewindCandidate {
  if (!isRecord(value)) return false
  return typeof value['seq'] === 'number' && Number.isSafeInteger(value['seq'])
    && typeof value['time'] === 'number' && Number.isFinite(value['time'])
    && typeof value['preview'] === 'string'
}

/**
 * Read the `/rewind` picker candidates from the Host's internal route.
 * NOT part of the v1 contract and not covered by its stability promise; the
 * picker covers the full surface (the store's 100-candidate window) rather than
 * only the loaded chat window.
 * @param sessionId - the session whose surface to list.
 * @returns candidates, or undefined when the internal read is unavailable.
 */
export async function candidatesOverApi(sessionId: string): Promise<readonly RewindCandidate[] | undefined> {
  try {
    const response = await fetch('./api/dsh-rewind/candidates', {
      ...init(AbortSignal.timeout(TIMEOUT_MS)),
      body: JSON.stringify({ sessionId }),
    })
    if (!response.ok) return undefined
    const result = await settle(response, 'candidates')
    if (!result.ok) {
      rewindLog.warn('preview', 'candidates request rejected', result.error)
      return undefined
    }
    if (!isRecord(result.value) || !Array.isArray(result.value['candidates'])) {
      throw new Error('invalid candidates response')
    }
    return result.value['candidates'].filter(isCandidate)
  } catch (error) {
    if (!isAbort(error)) rewindLog.warn('preview', 'candidates request threw', error)
    return undefined
  }
}

/** One target's wire field: `seq` for a log position, `messageId` for identity. */
function targetBody(target: RewindTarget): { readonly seq: number } | { readonly messageId: string } {
  return typeof target === 'number' ? { seq: target } : { messageId: target }
}

/** One target's log label (`@seq` or `#messageId`). */
function targetLabel(target: RewindTarget): string {
  return typeof target === 'number' ? `@${target}` : `#${target}`
}

/** One preview request; `parts` selects the half the host returns. */
async function previewPart(
  sessionId: string,
  target: RewindTarget,
  parts: 'text' | 'all',
): Promise<PreviewResult> {
  const label = targetLabel(target)
  try {
    const request = init(AbortSignal.timeout(TIMEOUT_MS))
    request.body = JSON.stringify({
      sessionId,
      ...targetBody(target),
      ...(parts === 'text' ? { parts } : {}),
    })
    const response = await fetch('./api/dsh-rewind/v1/preview', request)
    const result = await settle(response, 'preview')
    if (!result.ok) {
      rewindLog.warn('preview', `preview request failed for ${label}`, result.error)
      return failure(result)
    }
    return result
  } catch (error) {
    if (isAbort(error)) {
      rewindLog.warn('preview', `preview request timed out for ${label}`)
      return null
    }
    rewindLog.warn('preview', `preview request threw for ${label}`, error)
    return { kind: 'error', code: 'internal', message: error instanceof Error ? error.message : String(error) }
  }
}

/** Validate one settled preview part. */
function acceptPreview<T>(
  result: PreviewResult,
  valid: (value: unknown) => value is T,
  target: RewindTarget,
): PreviewOutcomeOf<T> {
  if (result === null) return null
  if (!('ok' in result)) return result
  if (!valid(result.value)) {
    rewindLog.warn('preview', `preview request returned an invalid result for ${targetLabel(target)}`)
    return { kind: 'error', code: 'internal', message: 'invalid preview response' }
  }
  return { kind: 'success', value: result.value }
}

/** Describe what a commit would do. */
export async function previewOverApi(sessionId: string, target: RewindTarget): Promise<PreviewOutcome> {
  return acceptPreview(await previewPart(sessionId, target, 'all'), isPreviewValue, target)
}

/** Describe the target text and head binding only. */
export async function previewTextOverApi(sessionId: string, target: RewindTarget): Promise<TextPreviewOutcome> {
  return acceptPreview(await previewPart(sessionId, target, 'text'), isPreviewTextValue, target)
}

/** Execute the requested effects against the previewed head. */
export async function commitOverApi(
  sessionId: string,
  target: RewindTarget,
  headSeq: number,
  mode: 'conversation' | 'files' | 'both',
): Promise<CommitOutcome> {
  const label = targetLabel(target)
  try {
    const request = init(AbortSignal.timeout(TIMEOUT_MS))
    request.body = JSON.stringify({ sessionId, ...targetBody(target), headSeq, mode })
    const response = await fetch('./api/dsh-rewind/v1/commit', request)
    const result = await settle(response, 'commit')
    if (!result.ok) {
      rewindLog.warn('commit', `commit request failed for ${label}`, result.error)
      return failure(result)
    }
    if (!isCommitValue(result.value)) {
      rewindLog.warn('commit', `commit request returned an invalid result for ${label}`)
      return { kind: 'error', code: 'internal', message: 'invalid commit response' }
    }
    return { kind: 'success', value: result.value }
  } catch (error) {
    if (isAbort(error)) {
      rewindLog.warn('commit', `commit request timed out for ${label}`)
      return null
    }
    rewindLog.warn('commit', `commit request threw for ${label}`, error)
    return { kind: 'error', code: 'internal', message: error instanceof Error ? error.message : String(error) }
  }
}
