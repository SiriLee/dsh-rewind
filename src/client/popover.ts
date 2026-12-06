/**
 * The rewind mode-selection popover (plain DOM, no React). Step two of the
 * `/rewind` text flow: the target is already fixed (the picked message); the
 * popover offers the two modes. Choosing "both" fetches the impact list over
 * the v1 contract preview route and shows it before confirming.
 *
 * Keyboard: ↑/↓ move focus across the step's ACTION buttons only (the two
 * modes, or the confirm button on the impact step), Enter activates the
 * focused button (native), Esc is the keyboard twin of the ghost back button
 * (impact step) and of cancel (modes step); the ghosts are never in the arrow
 * cycle. The listener runs in the document capture phase so the keys are
 * stolen from the composer while the popover is open.
 *
 * @module dsh-rewind/client/popover
 */

import type { SessionFace } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  ContractFailure, PreviewCall, PreviewOutcome, RewindTarget, TextPreviewCall, TextPreviewOutcome,
} from './host-api.ts'
import { availabilityKey, contractErrorKey } from './errors.ts'
import type { RewindKey } from './locales.ts'
import { rewindLog } from './log.ts'
import { CLASS } from './styles.ts'

type Translate = (key: RewindKey, params?: Record<string, unknown>) => string

export interface PopoverOptions {
  readonly session: SessionFace
  /** The target message: its log seq, or its durable message id. */
  readonly target?: RewindTarget
  readonly preview: string
  /** The element the popover is positioned against (outside-click ignore target). */
  readonly anchor: HTMLElement
  /** Preferred side of the anchor; defaults to above. */
  readonly placement?: 'above' | 'below'
  readonly t: Translate
  /**
   * Execute one rewind in the given mode. The popover closes itself first;
   * the callback owns the preview/commit + composer-refill lifecycle (see
   * runRewindAndFill in rewind-flow.ts).
   */
  readonly onRewind?: (mode: 'conversation' | 'both') => void
  /** Live file-checkpointing policy, for the incomplete-restore note. */
  readonly checkpointingEnabled?: boolean
  /** Preview transport for this popover; defaults to the unavailable channel. */
  readonly previewCall?: PreviewCall
  /** Split transports: when present, the text and file halves settle independently. */
  readonly previewParts?: {
    readonly text: TextPreviewCall
    readonly all: PreviewCall
  }
  /** Return the keyboard to this session's composer when the popover closes. */
  readonly focusComposer?: (sessionId: string) => void
  /** Pending variant: retract a pre-sent steering message (single-confirm flow). */
  readonly retract?: { readonly itemId: string; readonly text: string | null }
  /** Pending variant: executed after the retract confirm closes the popover. */
  readonly onRetract?: () => void
}

/*
 * The live popover's state. One popover exists at a time; closePopover clears
 * every reference, so an unload cannot retain an element, a session id or a
 * composer callback.
 */

/** The single live popover element, or null when closed. */
let popoverEl: HTMLElement | null = null

/** The trigger of the live popover, so its `aria-expanded` can be cleared. */
let popoverAnchor: HTMLElement | null = null

let disposeOutside: (() => void) | null = null

/** The session whose popover currently holds the keyboard, or null. */
let liveSessionId: string | null = null

/** The live popover's composer focus callback; cleared with the popover. */
let liveComposerFocus: ((sessionId: string) => void) | null = null

/**
 * Monotonic identity for one popover's CSS anchor name. Deliberately not reset
 * on unload: a remount must not recycle a name an old anchor may still carry.
 */
let anchorSequence = 0

/** Announce that `anchor` now owns the popover. */
function markOpen(anchor: HTMLElement): void {
  popoverAnchor = anchor
  anchor.setAttribute('aria-expanded', 'true')
}

/** Clear the trigger's expanded state; safe when nothing is open. */
function markClosed(): void {
  popoverAnchor?.setAttribute('aria-expanded', 'false')
  popoverAnchor = null
}

/** Close the current popover, if any, handing the keyboard back to its composer. */
export function closePopover(): void {
  if (popoverEl !== null) {
    popoverEl.remove()
    popoverEl = null
  }
  if (disposeOutside !== null) {
    disposeOutside()
    disposeOutside = null
  }
  markClosed()
  const sessionId = liveSessionId
  liveSessionId = null
  const focus = liveComposerFocus
  liveComposerFocus = null
  if (sessionId !== null) {
    try {
      focus?.(sessionId)
    } catch {
      // Focus is presentation; the popover is already gone.
    }
  }
}

/** The preview transport when the caller supplies none. */
const UNAVAILABLE: PreviewCall = () =>
  Promise.resolve({ kind: 'error', code: 'internal', message: 'contract preview is unavailable' })

/** Element factory helpers (kept local so no framework is involved). */
function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function modeOption(label: string, hint: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = CLASS.popoverOption
  const labelEl = el('span', CLASS.popoverOptionLabel, label)
  const hintEl = el('span', CLASS.popoverOptionHint, hint)
  button.append(labelEl, hintEl)
  button.addEventListener('click', onClick)
  return button
}

/**
 * The enabled, focusable buttons of the current popover step, in DOM order.
 * The ghost back button is deliberately excluded: it is Esc-only (never in
 * the ↑/↓ cycle).
 */
function focusableButtons(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
    .filter(button => !button.disabled && !button.classList.contains(CLASS.popoverGhost))
}

/** Focus the first enabled button of the current step (no-op when none). */
function focusFirst(root: HTMLElement): void {
  focusableButtons(root)[0]?.focus()
}

/** Move focus across the step's buttons, wrapping around at the ends. */
function moveFocus(root: HTMLElement, dir: 1 | -1): void {
  const buttons = focusableButtons(root)
  if (buttons.length === 0) return
  const active = document.activeElement
  const index = active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1
  const next = index === -1 ? (dir === 1 ? 0 : buttons.length - 1) : (index + dir + buttons.length) % buttons.length
  buttons[next]?.focus()
}

/**
 * Consume an ↑/↓ press as one focus step; both popover variants share it.
 * @returns whether the key was the focus cycle's.
 */
function moveFocusByKey(root: HTMLElement, event: KeyboardEvent): boolean {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false
  event.preventDefault()
  event.stopPropagation()
  moveFocus(root, event.key === 'ArrowDown' ? 1 : -1)
  return true
}

/** The narrowed popover identity (guarded before the mode flow). */
interface DurablePopoverOptions {
  readonly session: SessionFace
  readonly target: RewindTarget
  readonly anchor: HTMLElement
  readonly t: Translate
  readonly onRewind: (mode: 'conversation' | 'both') => void
  readonly checkpointingEnabled: boolean
  readonly previewCall: PreviewCall
}

/**
 * Render the impact step: show the impact outcome, then confirm/back.
 * Reuses the outcome already fetched when the popover opened — running the
 * probe again here would repeat the disk comparison.
 */
function renderImpactStep(root: HTMLElement, opts: DurablePopoverOptions, back: () => void, recheck: () => void, cached?: PreviewOutcome): void {
  const { session, target, t } = opts
  const impact = el('div', CLASS.popoverImpact, t('popover.impact.loading'))
  const actions = el('div', CLASS.popoverActions)
  const backButton = document.createElement('button')
  backButton.type = 'button'
  backButton.className = CLASS.popoverGhost
  backButton.textContent = t('popover.back')
  backButton.addEventListener('click', back)
  actions.append(backButton)

  const confirm = document.createElement('button')
  confirm.type = 'button'
  confirm.className = CLASS.popoverPrimary
  confirm.textContent = t('popover.confirm')
  confirm.disabled = true
  actions.append(confirm)
  root.replaceChildren(impact, actions)
  focusFirst(root)
  recheck()

  void (async () => {
    const outcome = cached ?? await opts.previewCall(session.sessionId, target)
    if (outcome === null) {
      impact.textContent = t('popover.impact.failed', { message: 'preview request timed out' })
      return
    }
    if (outcome.kind === 'error') {
      impact.textContent = t('popover.impact.failed', { message: t(contractErrorKey(outcome.code)) })
      return
    }
    const files = outcome.value.files
    if (!files.available) {
      impact.textContent = t('popover.impact.failed', { message: t(availabilityKey(files.reason)) })
      return
    }
    const restores = files.changes.filter(file => file.action === 'restore').map(file => file.path)
    const deletes = files.changes.filter(file => file.action === 'delete').map(file => file.path)
    if (restores.length === 0 && deletes.length === 0) {
      impact.textContent = t('popover.impact.none')
    } else {
      const lines = [
        ...restores.map(path => t('popover.impact.restore', { path })),
        ...deletes.map(path => t('popover.impact.delete', { path })),
      ]
      if (!opts.checkpointingEnabled) {
        const list = document.createElement('div')
        list.textContent = lines.join('\n')
        impact.replaceChildren(list, el('div', CLASS.popoverNote, t('popover.backupDisabled')))
      } else {
        impact.textContent = lines.join('\n')
      }
    }
    confirm.disabled = false
    // The confirm is the step's only action; focus it as it becomes enabled
    // so a direct Enter confirms (native button activation).
    confirm.focus()
    confirm.addEventListener('click', () => {
      closePopover()
      opts.onRewind('both')
    })
  })().catch((error: unknown) => {
    // The step still has to settle, but an unexpected fault is the only trace a
    // report can carry — never swallow it.
    rewindLog.error('preview', `impact step failed for ${target}`, error)
    impact.textContent = t('popover.impact.failed', { message: 'unexpected error' })
  }).finally(() => { recheck() })
}

/**
 * One mounted popover shell: append, CSS-anchor placement, outside-click close,
 * and the capture-phase ↑/↓/Esc keys (Esc is delegated to the caller's handler
 * so the mode flow keeps its step-aware back/cancel behavior).
 */
interface PopoverShell {
  /** Re-check the anchor after a content render; CSS owns placement. */
  readonly recheck: () => void
  /** Remove the popover and its listeners (closePopover also does this). */
  readonly dispose: () => void
}

/**
 * Mount the popover chrome around `root`.
 *
 * Placement belongs to CSS Anchor Positioning: the trigger carries this
 * open's `anchor-name` and the panel names it in `position-anchor`, so the
 * browser keeps the panel tied to the trigger through scrolling, zooming,
 * resizing and content reflow. The shell only owns dismissal and the
 * anchor-name lifecycle.
 */
function mountShell(root: HTMLElement, anchor: HTMLElement, onKeyDown: (event: KeyboardEvent) => void, placement: 'above' | 'below' = 'above'): PopoverShell {
  if (placement === 'below') {
    root.classList.add(CLASS.popoverBelow)
    // The below side shifts the above geometry down by the panel's own height.
    // Its trigger height plus both 4px gaps position the shifted panel.
    root.style.setProperty('--dsh-rewind-below-shift', `${Math.round(anchor.getBoundingClientRect().height) + 8}px`)
  }
  const anchorName = `--dsh-rewind-popover-${++anchorSequence}`
  const previousAnchorName = anchor.style.getPropertyValue('anchor-name')
  const previousPriority = anchor.style.getPropertyPriority('anchor-name')
  const previousList = previousAnchorName.trim()
  const ownAnchorName = previousList === '' || previousList === 'none'
    ? anchorName
    : `${previousList} ${anchorName}`
  anchor.style.setProperty('anchor-name', ownAnchorName)
  root.style.setProperty('position-anchor', anchorName)

  /** Re-check the anchor after a content render; CSS owns placement. */
  const recheck = (): void => {
    if (!root.isConnected) return
    if (!anchor.isConnected && popoverEl === root) closePopover()
  }

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target as Node | null
    if (root.contains(target) || anchor.contains(target)) return
    closePopover()
  }
  // Capture phase on document: fires before the harness's React handlers, so
  // ↑/↓/Esc are stolen from the composer while the popover is open (ArrowUp
  // is input-history recall). Enter needs no handling: a focused button
  // activates natively.
  const deferred = setTimeout(() => {
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
  }, 0)

  document.body.append(root)
  recheck()

  const dispose = (): void => {
    clearTimeout(deferred)
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onKeyDown, true)
    if (anchor.style.getPropertyValue('anchor-name') === ownAnchorName) {
      anchor.style.setProperty('anchor-name', previousAnchorName, previousPriority)
    }
  }
  return { recheck, dispose }
}

/**
 * Open the pending-retract popover: a single-confirm dialog for one pre-sent
 * steering message. No mode selection and no impact preview — the message has
 * never been processed, so there are no files to restore and nothing to choose.
 * Confirm closes the popover and hands off to `onRetract` (the queue removal +
 * composer refill in retract.ts).
 */
function openRetractPopover(opts: PopoverOptions): void {
  const { preview, anchor, t, retract, onRetract } = opts
  if (retract === undefined || onRetract === undefined) return
  markOpen(anchor)

  const root = el('div', CLASS.popover)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', t('popover.retract.title'))

  const onKeyDown = (event: KeyboardEvent): void => {
    if (moveFocusByKey(root, event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closePopover()
    }
  }

  const previewText = preview.length > 0 ? preview : t('popover.noText')
  const actions = el('div', CLASS.popoverActions)
  const confirm = document.createElement('button')
  confirm.type = 'button'
  confirm.className = CLASS.popoverPrimary
  confirm.textContent = t('popover.confirm')
  confirm.addEventListener('click', () => {
    closePopover()
    onRetract()
  })
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = CLASS.popoverGhost
  cancel.textContent = t('popover.cancel')
  cancel.addEventListener('click', closePopover)
  actions.append(confirm, cancel)
  root.replaceChildren(
    el('div', CLASS.popoverTitle, t('popover.retract.title')),
    el('div', CLASS.popoverTarget, t('popover.retract.target', { preview: previewText })),
    el('div', CLASS.popoverImpact, t('popover.retract.hint')),
    actions,
  )

  const shell = mountShell(root, anchor, onKeyDown, opts.placement ?? 'above')
  popoverEl = root
  disposeOutside = shell.dispose
  focusFirst(root)
}

/** Open the mode-selection popover anchored near the given anchor. */
export function openPopover(opts: PopoverOptions): void {
  closePopover()
  // Pending retract variant: a single-confirm dialog, no rewind modes.
  if (opts.retract !== undefined) {
    if (opts.onRetract === undefined) return
    liveSessionId = opts.session.sessionId
    liveComposerFocus = opts.focusComposer ?? null
    openRetractPopover(opts)
    return
  }
  const { session, target, preview, anchor, t } = opts
  const onRewind = opts.onRewind
  if (target === undefined || onRewind === undefined) return
  liveSessionId = opts.session.sessionId
  liveComposerFocus = opts.focusComposer ?? null
  markOpen(anchor)
  const durableOpts: DurablePopoverOptions = {
    session,
    target,
    anchor,
    t,
    onRewind,
    checkpointingEnabled: opts.checkpointingEnabled !== false,
    previewCall: opts.previewCall ?? UNAVAILABLE,
  }

  const root = el('div', CLASS.popover)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', t('popover.title'))

  /** Availability of the "rewind conversation and files" mode, resolved from a preview. */
  type BothState =
    | { state: 'loading' }
    | { state: 'hasChanges' }
    | { state: 'noChanges' }
    | { state: 'error'; message: string }
  let bothState: BothState = { state: 'loading' }
  /** File-effect outcome fetched at open; reused by the both-step. */
  let impactOutcome: PreviewOutcome = null

  /** Current step: Esc acts as cancel on the modes step, as back on impact. */
  let step: 'modes' | 'impact' = 'modes'
  /** The panel's target line: the caller's text, or the withdrawal once preview answers. */
  let targetText = preview
  /** Close if the anchor left the document; assigned once the shell mounts. */
  let recheck = (): void => {}

  const renderModes = (): void => {
    step = 'modes'
    const previewText = targetText.length > 0 ? targetText : t('popover.noText')
    const children: HTMLElement[] = [
      el('div', CLASS.popoverTitle, t('popover.title')),
      el('div', CLASS.popoverTarget, previewText),
      modeOption(t('popover.chat'), t('popover.chat.hint'), () => {
        closePopover()
        durableOpts.onRewind('conversation')
      }),
    ]
    if (bothState.state === 'noChanges') {
      // Claude Code shows the code-restore options only when the checkpoint has
      // tracked file changes; a muted note keeps the layout stable.
      children.push(el('div', CLASS.popoverImpact, t('popover.noChanges')))
    } else if (bothState.state === 'error') {
      // The preview failed (e.g. the target was shadowed by compaction): show
      // the host's reason instead of hanging on "checking…" forever, and keep
      // the both-mode entry hidden — it can never succeed for an unreachable
      // target.
      children.push(el('div', CLASS.popoverImpact, t('popover.impact.failed', { message: bothState.message })))
    } else {
      const option = modeOption(
        t('popover.both'),
        bothState.state === 'loading' ? t('popover.checking') : t('popover.both.hint'),
        renderImpact,
      )
      if (bothState.state === 'loading') option.disabled = true
      children.push(option)
    }
    root.replaceChildren(...children)
    focusFirst(root)
    recheck()
  }

  /** Move to the impact step (its back/Esc returns to the modes step). */
  const renderImpact = (): void => {
    step = 'impact'
    renderImpactStep(root, durableOpts, renderModes, recheck, impactOutcome)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (moveFocusByKey(root, event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      // Esc is the keyboard twin of the step's ghost button: cancel on the
      // modes step, back on the impact step.
      if (step === 'impact') renderModes()
      else closePopover()
    }
  }

  renderModes()
  const shell = mountShell(root, anchor, onKeyDown, opts.placement ?? 'above')
  recheck = shell.recheck
  popoverEl = root
  disposeOutside = shell.dispose

  // The default transport settles both halves in one response; the split
  // transports settle independently, so the text never waits on the checkpoint
  // store. Each settled half updates the modes step.
  /** One settled part's failure copy. */
  const failureText = (outcome: ContractFailure | null): string =>
    outcome?.kind === 'error' ? t(contractErrorKey(outcome.code)) : 'preview request timed out'

  /** Apply one settled text part: fill the target line, or report the failure. */
  const applyText = (outcome: TextPreviewOutcome): void => {
    if (outcome?.kind !== 'success') {
      bothState = { state: 'error', message: failureText(outcome) }
      return
    }
    if (targetText === '') targetText = outcome.value.withdraw.text
  }

  /** Apply one settled file part: the both-mode availability. */
  const applyFiles = (outcome: PreviewOutcome): void => {
    impactOutcome = outcome
    if (outcome?.kind !== 'success') {
      bothState = { state: 'error', message: failureText(outcome) }
      return
    }
    const files = outcome.value.files
    if (!files.available) {
      bothState = { state: 'error', message: t(availabilityKey(files.reason)) }
    } else {
      bothState = { state: files.changes.length > 0 ? 'hasChanges' : 'noChanges' }
    }
  }

  /** An unexpected fault must settle the step AND leave a console trace. */
  const fault = (error: unknown): void => {
    rewindLog.error('preview', 'mode probe failed', error)
    bothState = { state: 'error', message: 'unexpected error' }
    renderModes()
  }

  const split = opts.previewParts
  if (split !== undefined) {
    void (async () => {
      applyText(await split.text(session.sessionId, target))
      renderModes()
    })().catch(fault)
    void (async () => {
      applyFiles(await split.all(session.sessionId, target))
      renderModes()
    })().catch(fault)
  } else {
    void (async () => {
      const outcome = await durableOpts.previewCall(session.sessionId, target)
      if (outcome !== null && outcome.kind === 'success') {
        applyText(outcome)
        applyFiles(outcome)
      } else {
        impactOutcome = outcome
        applyText(outcome)
      }
      renderModes()
    })().catch(fault)
  }
}
