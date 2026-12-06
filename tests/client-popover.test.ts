/**
 * @vitest-environment jsdom
 *
 * Modes-step probes for `openPopover` (SiriLee/dsh-rewind#26). The background
 * impact probe resolves the "rewind conversation and files" entry: it must
 * ALWAYS settle the step. A failed host preview has to surface the reason — never
 * leave the step showing "checking file changes…" forever with a permanently
 * disabled entry, which is the invisible failure the issue reported.
 *
 * Compilation: typechecked by `tsconfig.client-test.json` (client surface +
 * JSX), excluded from `tsconfig.json` (host, no JSX) — see the neighbouring
 * `client-dom.test.ts` comment.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionFace } from '@deepseek-ai/dsh-api-session-controller/client'
import type { PreviewOutcome, TextPreviewOutcome } from '../src/client/host-api.ts'
import { closePopover, openPopover, type PopoverOptions } from '../src/client/popover.ts'
import { CLASS } from '../src/client/styles.ts'

/** A session face with the two reads `openPopover` needs at this level. */
function fakeSession(): SessionFace {
  return {
    sessionId: 's1',
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => ({ subagent: null })),
  } as unknown as SessionFace
}

/** Translator stub: embeds params so the host-supplied reason stays readable. */
const t = ((key: string, params?: Record<string, unknown>) =>
  params === undefined ? key : `${key}:${String(params['path'] ?? params['message'] ?? params['preview'])}`) as unknown as PopoverOptions['t']

/** Open the durable popover; `preview`, when given, answers the host query. */
function open(
  preview?: () => Promise<PreviewOutcome>,
  checkpointingEnabled = true,
  focusComposer?: (sessionId: string) => void,
): void {
  openPopover({
    session: fakeSession(),
    target: 5,
    preview: 'hello',
    anchor: document.body,
    t,
    checkpointingEnabled,
    ...(preview === undefined ? {} : { previewCall: () => preview() }),
    ...(focusComposer === undefined ? {} : { focusComposer }),
    onRewind: () => {},
  })
}

/** A successful preview value with one file diff and no skipped paths. */
function previewValue(changes: readonly { path: string; action: 'restore' | 'delete' }[] = []) {
  return { headSeq: 11, withdraw: { text: 'hello', attachments: [] }, files: { available: true as const, changes, skipped: [] } }
}

/** Flush the microtask chain of the background impact probe. */
async function settle(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

/** The rendered option hints (mode entries) of the current popover step. */
function optionHints(): (string | null | undefined)[] {
  return [...document.querySelectorAll(`.${CLASS.popoverOptionHint}`)].map(node => node.textContent)
}

afterEach(() => {
  closePopover()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('openPopover (a failed impact probe settles the modes step)', () => {
  it('shows the host reason when the preview request fails', async () => {
    open(async () => ({ kind: 'error', code: 'target-missing', message: 'owned by subagent routing' }))
    await settle()
    expect(document.querySelector(`.${CLASS.popoverImpact}`)?.textContent)
      .toContain('popover.impact.failed:error.internal')
    // The step resolved: the code-restore entry is hidden, not left "checking…".
    expect(optionHints()).not.toContain('popover.checking')
  })

  it('keeps the pending entry disabled while the probe is still in flight', () => {
    open(() => new Promise(() => {}))
    expect(optionHints()).toContain('popover.checking')
  })

  it('settles with the unavailable default when no preview call is registered', async () => {
    open()
    await settle()
    expect(document.querySelector(`.${CLASS.popoverImpact}`)?.textContent)
      .toContain('popover.impact.failed:error.internal')
    expect(optionHints()).not.toContain('popover.checking')
  })

  it('reports an unexpected probe fault and still settles the modes step', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined)
    open(() => { throw new Error('probe boom') })
    await settle()
    const ours = error.mock.calls.filter(call => call[0] === '[dsh-rewind:preview]')
    expect(ours).toHaveLength(1)
    expect((ours[0]?.[2] as Error).message).toBe('probe boom')
    expect(document.querySelector(`.${CLASS.popoverImpact}`)?.textContent)
      .toContain('unexpected error')
    expect(optionHints()).not.toContain('popover.checking')
  })
})

describe('openPopover (split preview)', () => {
  it('shows the target text before the file half settles', async () => {
    let resolveText: (outcome: TextPreviewOutcome) => void = () => {}
    let resolveFiles: (outcome: PreviewOutcome) => void = () => {}
    openPopover({
      session: fakeSession(),
      target: 5,
      preview: '',
      anchor: document.body,
      t,
      previewParts: {
        text: () => new Promise<TextPreviewOutcome>((resolve) => { resolveText = resolve }),
        all: () => new Promise<PreviewOutcome>((resolve) => { resolveFiles = resolve }),
      },
      onRewind: () => {},
    })
    expect(document.querySelector(`.${CLASS.popoverTarget}`)?.textContent).toBe('popover.noText')
    resolveText({ kind: 'success', value: { headSeq: 11, withdraw: { text: 'hello', attachments: [] } } })
    await settle()
    expect(document.querySelector(`.${CLASS.popoverTarget}`)?.textContent).toBe('hello')
    expect(optionHints()).toContain('popover.checking')
    resolveFiles({ kind: 'success', value: previewValue() })
    await settle()
    expect(optionHints()).not.toContain('popover.checking')
    expect(document.querySelector(`.${CLASS.popoverImpact}`)?.textContent).toBe('popover.noChanges')
  })
})

describe('openPopover (the impact step reports checkpointing-off)', () => {
  /** Open, settle a successful preview, then enter the both-mode impact step. */
  async function impactText(
    changes: readonly { path: string; action: 'restore' | 'delete' }[],
    checkpointingEnabled: boolean,
  ): Promise<string> {
    open(async () => ({ kind: 'success', value: previewValue(changes) }), checkpointingEnabled)
    await settle()
    const both = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent?.includes('popover.both'))
    both?.click()
    await settle()
    return document.querySelector(`.${CLASS.popoverImpact}`)?.textContent ?? ''
  }

  it('appends the note while file snapshots are off', async () => {
    const impact = await impactText([{ path: '/a', action: 'restore' }], false)
    expect(impact).toContain('popover.impact.restore:/a')
    expect(impact).toContain('popover.backupDisabled')
    const note = document.querySelector(`.${CLASS.popoverNote}`)
    expect(note?.textContent).toBe('popover.backupDisabled')
    expect(note?.closest(`.${CLASS.popoverImpact}`)).not.toBeNull()
  })

  it('omits the note while file snapshots are on', async () => {
    const impact = await impactText([{ path: '/a', action: 'restore' }], true)
    expect(impact).toContain('popover.impact.restore:/a')
    expect(impact).not.toContain('popover.backupDisabled')
    expect(document.querySelector(`.${CLASS.popoverNote}`)).toBeNull()
  })

  it('hides the both entry and explains an unavailable file effect', async () => {
    open(async () => ({
      kind: 'success',
      value: {
        headSeq: 11,
        withdraw: { text: 'hello', attachments: [] },
        files: { available: false, reason: 'no-checkpoint' },
      },
    }))
    await settle()
    expect(document.querySelector(`.${CLASS.popoverImpact}`)?.textContent)
      .toContain('popover.impact.failed:files.unavailable')
    expect(optionHints()).not.toContain('popover.checking')
  })
})

describe('openPopover (CSS anchor placement)', () => {
  it('names the trigger and the panel', () => {
    const anchor = document.createElement('button')
    document.body.append(anchor)
    const setAnchorName = vi.spyOn(anchor.style, 'setProperty')
    openPopover({
      session: fakeSession(),
      target: 5,
      preview: 'hello',
      anchor,
      t,
      onRewind: () => {},
    })
    const generated = setAnchorName.mock.calls
      .find(([property]) => property === 'anchor-name')?.[1]
    expect(generated).toMatch(/^--dsh-rewind-popover-/)
    const panel = document.querySelector<HTMLElement>(`.${CLASS.popover}`)
    expect(panel?.style.getPropertyValue('position-anchor')).toBe(generated)
  })

  it('marks a below-side placement', () => {
    const anchor = document.createElement('button')
    document.body.append(anchor)
    openPopover({
      session: fakeSession(),
      target: 5,
      preview: 'hello',
      anchor,
      placement: 'below',
      t,
      onRewind: () => {},
    })
    expect(document.querySelector(`.${CLASS.popover}`)?.classList.contains(CLASS.popoverBelow)).toBe(true)
  })
})

describe('openPopover (target text fallback)', () => {
  it('fills the target line from the withdrawal when the caller gave none', async () => {
    openPopover({
      session: fakeSession(),
      target: 5,
      preview: '',
      anchor: document.body,
      t,
      previewCall: (): Promise<PreviewOutcome> => Promise.resolve({
        kind: 'success',
        value: { ...previewValue(), withdraw: { text: 'withdrawn text', attachments: [] } },
      }),
      onRewind: () => {},
    })
    await settle()
    expect(document.querySelector(`.${CLASS.popoverTarget}`)?.textContent).toBe('withdrawn text')
  })
})

describe('openPopover (the pending retract confirmation)', () => {
  /** Open the pending variant against a button; returns its callback spy. */
  function openRetract(): { readonly anchor: HTMLButtonElement; readonly onRetract: ReturnType<typeof vi.fn> } {
    const anchor = document.createElement('button')
    document.body.append(anchor)
    const onRetract = vi.fn()
    openPopover({
      session: fakeSession(),
      preview: 'pending text',
      anchor,
      t,
      retract: { itemId: 'item-1', text: 'pending text' },
      onRetract,
    })
    return { anchor, onRetract }
  }

  /** Click the popover button whose label matches `label`. */
  function click(label: string): void {
    [...document.querySelectorAll<HTMLButtonElement>(`button`)]
      .find(button => button.textContent === label)?.click()
  }

  it('renders one confirmation step instead of the rewind modes', () => {
    const { anchor } = openRetract()
    const popover = document.querySelector(`.${CLASS.popover}`)
    expect(popover?.getAttribute('aria-label')).toBe('popover.retract.title')
    expect(popover?.textContent).toContain('popover.retract.hint')
    expect(popover?.textContent).toContain('popover.retract.target:pending text')
    expect(optionHints()).toEqual([])
    expect(anchor.getAttribute('aria-expanded')).toBe('true')
  })

  it('confirm closes the popover, then hands off to the retract lifecycle', () => {
    const { onRetract } = openRetract()
    click('popover.confirm')
    expect(document.querySelector(`.${CLASS.popover}`)).toBeNull()
    expect(onRetract).toHaveBeenCalledTimes(1)
  })

  it('cancel and Escape close without retracting', async () => {
    const nextTick = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0) })
    const cancelled = openRetract()
    click('popover.cancel')
    expect(document.querySelector(`.${CLASS.popover}`)).toBeNull()
    expect(cancelled.onRetract).not.toHaveBeenCalled()

    // Escape is the keyboard twin of cancel; the capture-phase handler attaches
    // on the deferred (0ms) tick.
    await nextTick()
    const escaped = openRetract()
    await nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(document.querySelector(`.${CLASS.popover}`)).toBeNull()
    expect(escaped.onRetract).not.toHaveBeenCalled()
  })
})

describe('closePopover (the unload teardown)', () => {
  /** Let the popover's deferred (0ms) listener attachment actually run. */
  const nextTick = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0) })

  /** Whether a document-level ArrowDown is still intercepted by the popover. */
  function stealsArrowDown(): boolean {
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    document.dispatchEvent(event)
    return event.defaultPrevented
  }

  it('removes the DOM and stops stealing keys', async () => {
    open()
    await settle()
    await nextTick()
    // Open: the capture-phase handler owns ↑/↓/Esc away from the composer.
    expect(document.querySelector(`.${CLASS.popover}`)).not.toBeNull()
    expect(stealsArrowDown()).toBe(true)

    // The plugin's fiber disposer calls exactly this on unload.
    closePopover()
    expect(document.querySelector(`.${CLASS.popover}`)).toBeNull()
    expect(stealsArrowDown()).toBe(false)
  })

  it('marks the trigger expanded while open and clears it on close', () => {
    open()
    expect(document.body.getAttribute('aria-expanded')).toBe('true')
    closePopover()
    expect(document.body.getAttribute('aria-expanded')).toBe('false')
  })

  it('hands the keyboard back to the composer it took it from', async () => {
    const focus = vi.fn()
    open(undefined, true, focus)
    await settle()
    await nextTick()
    expect(focus).not.toHaveBeenCalled()
    closePopover()
    expect(focus).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledWith('s1')
  })

  it('does not retain the previous popover focuser', async () => {
    const first = vi.fn()
    const second = vi.fn()
    open(undefined, true, first)
    await settle()
    await nextTick()
    open(undefined, true, second)
    await settle()
    await nextTick()
    closePopover()
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('is safe with nothing open and does not throw on a repeat call', () => {
    closePopover()
    closePopover()
    expect(stealsArrowDown()).toBe(false)
  })
})
