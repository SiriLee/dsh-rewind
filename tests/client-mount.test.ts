/**
 * @vitest-environment jsdom
 *
 * A2 mount probes: the official user/steering row components are taken over in
 * the slot ledger, the action is appended to the actions row the official
 * renderer constructs, and every structural mismatch degrades to the official
 * row. The last group pins the action itself (copy, aria, click → open).
 *
 * The ledger fake reads `this` exactly like the live service proxy, so a
 * detached method fails here instead of only in the browser. The official row
 * shape comes from `tests/support/chat-row.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, memo, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'

// jsdom + React act: the environment must opt in so act() does not warn.
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { rewindActionRenderer, rewindSlotEntry, type UserActionSlotProps } from '../src/client/action.tsx'
import type { TakeoverSnapshot, TakeoverStore } from '../src/client/claim.ts'
import { installRowAction, type RowAction, type SlotLedger } from '../src/client/mount.tsx'
import { CLASS } from '../src/client/styles.ts'
import { ActionsRow, Bubble, officialRow, ROW_PROPS, ROW_TEXT } from './support/chat-row.ts'

type Props = Record<string, unknown>

/** One fake ledger entry, as the mount reads it. */
interface FakeEntry {
  component: unknown
  options: { key?: string; priority?: number }
}

/**
 * A ledger whose methods read `this`, exactly like the live slot service: its
 * methods are reached through a proxy that re-binds the caller per call, so a
 * detached method (a `const entries = slots.entries`) fails instead of working.
 */
class FakeLedger implements SlotLedger {
  readonly store: FakeEntry[] = []
  readonly tickKeys: string[] = []
  private readonly listeners: (() => void)[] = []

  constructor(initial: FakeEntry[] = []) {
    this.store.push(...initial)
  }

  entries(): readonly FakeEntry[] {
    return this.store
  }

  subscribe(_key: string, fn: () => void): () => void {
    this.listeners.push(fn)
    return () => {
      const at = this.listeners.indexOf(fn)
      if (at >= 0) this.listeners.splice(at, 1)
    }
  }

  register(options: { readonly name: string; readonly key?: string }): () => void {
    this.tickKeys.push(options.key ?? '')
    return () => {}
  }

  /** Fire the registration subscription, as the real ledger does on a change. */
  notify(): void {
    for (const fn of [...this.listeners]) fn()
  }
}

/** A row element with no actions-row constructor at all. */
const rowWithoutActions = (): ReactNode => createElement('div', { 'data-row': '' }, 'plain row')

const t = (key: string): string => key

/** The row props, optionally overridden per probe. */
function rowProps(overrides: Props = {}): Props {
  return { ...ROW_PROPS, ...overrides }
}

const mounted: { root: Root; container: HTMLElement }[] = []

/** Render a component into a fresh container; returns it. */
function render(component: unknown, props: Props = rowProps()): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(component as () => ReactNode, props)) })
  mounted.push({ root, container })
  return container
}

/** A mutable takeover store for render-time claim probes. */
function takeoverStore(initial: TakeoverSnapshot = {
  owner: 'auto',
  claim: undefined,
  claimed: false,
  buttonTaken: false,
  buttonYield: false,
}): TakeoverStore & {
  set(next: TakeoverSnapshot): void
} {
  let snapshot = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** The action classes inside one rendered row, in DOM order. */
function actionOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-actions] > *')).map((node) => {
    if (node.hasAttribute('data-copy')) return 'copy'
    if (node.hasAttribute('data-existing')) return 'existing'
    if (node.classList.contains(CLASS.action)) return 'action'
    return 'other'
  })
}

/** The row's action button, if the mount injected one. */
function rewoundButton(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(`button.${CLASS.action}`)
}

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => { root.unmount() })
    container.remove()
  }
  document.body.innerHTML = ''
})

describe('row takeover', () => {
  it('appends the action to the official actions row and keeps the row intact', () => {
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const opened: { row: RowAction; anchor: HTMLElement }[] = []
    const dispose = installRowAction({
      slots: ledger,
      render: rewindActionRenderer(t, () => true, (row, anchor) => opened.push({ row, anchor }), takeoverStore()),
    })
    // The ledger identity is what the outlets render, so the mount replaced it.
    expect(ledger.store[0]!.component).not.toBe(officialRow)

    const container = render(ledger.store[0]!.component)
    expect(container.querySelector('[data-copy]')).not.toBeNull()
    expect(container.querySelector('[data-bubble]')?.textContent).toBe('message body')
    expect(actionOrder(container)).toEqual(['copy', 'action'])

    const button = rewoundButton(container)
    expect(button).not.toBeNull()
    expect(button?.getAttribute('aria-label')).toBe('button.aria')
    expect(button?.dataset['tooltip']).toBe('button.title')
    act(() => { button!.click() })
    expect(opened).toHaveLength(1)
    expect(opened[0]!.row).toEqual({ sessionId: 's1', seq: 7, text: ROW_TEXT })
    expect(opened[0]!.anchor).toBe(button)
    dispose()
  })

  it('leaves the user entry to the official action slot', () => {
    const ledger = new FakeLedger([
      { component: officialRow, options: { key: 'user' } },
      { component: officialRow, options: { key: 'steering' } },
    ])
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    expect(ledger.store[0]!.component).toBe(officialRow)
    expect(ledger.store[1]!.component).not.toBe(officialRow)
    dispose()
  })

  it('keeps a delegating shadow renderer identifiable and mounts the action on its shipped row', () => {
    const shipped = (props: Props): ReactNode => {
      const chain = props['renderSlotChain'] as () => ReactNode
      chain()
      return officialRow.type()
    }
    const ledger = new FakeLedger()
    function Shadow(props: Props): ReactNode {
      // Mirrors a delegating shadow: the lowest-priority entry that is not this component.
      const inner = ledger.entries()
        .filter(entry => entry.options.key === 'steering' && entry.component !== Shadow)
        .sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0))[0]?.component
      return createElement(inner as (props: Props) => ReactNode, props)
    }
    ledger.store.push(
      { component: Shadow, options: { key: 'steering', priority: -100 } },
      { component: shipped, options: { key: 'steering' } },
    )
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    expect(ledger.store[0]!.component).toBe(Shadow)
    expect(render(Shadow).querySelector('[data-extra]')).not.toBeNull()
    dispose()
  })

  it('keeps a host-supplied chain when the shipped row is rendered directly', () => {
    const chain = (): null => null
    const received: unknown[] = []
    const shipped = (props: Props): ReactNode => {
      received.push(props['renderSlotChain'])
      return officialRow.type()
    }
    const ledger = new FakeLedger([{ component: shipped, options: { key: 'steering' } }])
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    const container = render(ledger.store[0]!.component, rowProps({ renderSlotChain: chain }))
    expect(received).toEqual([chain])
    expect(container.querySelector('[data-extra]')).not.toBeNull()
    dispose()
  })

  it('keeps an already injected extra action ahead of the rewind action', () => {
    const withExtra = memo(function WithExtra(): ReactNode {
      return createElement(Bubble, {
        text: ROW_TEXT,
        actions: () => createElement(ActionsRow, { extraActions: createElement('i', { 'data-existing': '' }) }),
      })
    })
    const ledger = new FakeLedger([{ component: withExtra, options: { key: 'steering' } }])
    const dispose = installRowAction({
      slots: ledger,
      render: rewindActionRenderer(t, () => true, () => {}, takeoverStore()),
    })
    const container = render(ledger.store[0]!.component)
    expect(actionOrder(container)).toEqual(['copy', 'existing', 'action'])
    dispose()
  })

  it('leaves a row without an actions constructor untouched', () => {
    const ledger = new FakeLedger([{ component: rowWithoutActions, options: { key: 'steering' } }])
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    const container = render(ledger.store[0]!.component)
    expect(container.textContent).toContain('plain row')
    expect(container.querySelector('[data-extra]')).toBeNull()
    dispose()
  })

  it('leaves a row alone when the actions constructor returns a non-element', () => {
    const badActions = memo(function BadActions(): ReactNode {
      return createElement(Bubble, { text: ROW_TEXT, actions: () => 'not an element' })
    })
    const ledger = new FakeLedger([{ component: badActions, options: { key: 'steering' } }])
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    const container = render(ledger.store[0]!.component)
    expect(container.textContent).toContain('message body')
    expect(container.querySelector('[data-extra]')).toBeNull()
    dispose()
  })

  it('reports a failed action render, keeping the official actions row', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
    const ours = (): unknown[][] => warn.mock.calls.filter(call => call[0] === '[dsh-rewind:action]')
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({
      slots: ledger,
      render: () => { throw new Error('render boom') },
    })
    const container = render(ledger.store[0]!.component)
    // The official row is intact; only the action is missing, and the fault is
    // not silent.
    expect(actionOrder(container)).toEqual(['copy'])
    expect(ours()).toHaveLength(1)
    expect((ours()[0]?.[2] as Error).message).toBe('render boom')
    warn.mockRestore()
    dispose()
  })

  it('leaves a row alone when the node carries no rewind address', () => {
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    const container = render(ledger.store[0]!.component, { sessionId: 's1', node: { kind: 'user', data: {} } })
    expect(container.querySelector('[data-copy]')).not.toBeNull()
    expect(container.querySelector('[data-extra]')).toBeNull()
    dispose()
  })

  it('skips entries it cannot render and rows of other kinds', () => {
    const ledger = new FakeLedger([
      { component: officialRow, options: { key: 'assistant' } },
      { component: { not: 'callable' }, options: { key: 'steering' } },
    ])
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    expect(ledger.store[0]!.component).toBe(officialRow)
    expect(ledger.store[1]!.component).toEqual({ not: 'callable' })
    dispose()
  })

  it('wraps an entry registered after the mount', () => {
    const ledger = new FakeLedger()
    const dispose = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    ledger.store.push({ component: officialRow, options: { key: 'steering' } })
    ledger.notify()
    expect(ledger.store[0]!.component).not.toBe(officialRow)
    expect(render(ledger.store[0]!.component).querySelector('[data-extra]')).not.toBeNull()
    dispose()
  })

  it('nudges the ledger version once per takeover so a mounted row re-reads its identity', () => {
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({ slots: ledger, render: () => null })
    expect(ledger.tickKeys).toHaveLength(1)
    // A later registration notification takes nothing over, so it must not nudge again.
    ledger.notify()
    expect(ledger.tickKeys).toHaveLength(1)
    dispose()
  })

  it('degrades to a no-op when the ledger exposes no entries', () => {
    expect(() => installRowAction({ slots: {}, render: () => null })()).not.toThrow()
  })
})

describe('teardown', () => {
  it('restores the official component identity and removes the action', () => {
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const disposal = installRowAction({ slots: ledger, render: () => createElement('i', { 'data-extra': '' }) })
    const wrapped = ledger.store[0]!.component
    const container = render(wrapped)
    expect(container.querySelector('[data-extra]')).not.toBeNull()

    disposal()
    expect(ledger.store[0]!.component).toBe(officialRow)
    const rerendered = render(officialRow)
    expect(rerendered.querySelector('[data-extra]')).toBeNull()
    expect(rerendered.querySelector('[data-copy]')).not.toBeNull()
  })

  it('restores only the identity it still owns', () => {
    // A later takeover of the same entry is not ours to undo.
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const disposal = installRowAction({ slots: ledger, render: () => null })
    const later = (): null => null
    ledger.store[0]!.component = later
    disposal()
    expect(ledger.store[0]!.component).toBe(later)
  })
})

describe('action eligibility', () => {
  it('renders nothing for a row whose session cannot rewind', () => {
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({
      slots: ledger,
      render: rewindActionRenderer(t, () => false, () => { throw new Error('must not open') }, takeoverStore()),
    })
    const container = render(ledger.store[0]!.component)
    expect(container.querySelector('[data-copy]')).not.toBeNull()
    expect(rewoundButton(container)).toBeNull()
    dispose()
  })
})

describe('takeover claim', () => {
  it('removes the row action while a claim is present and restores it on release', () => {
    const takeover = takeoverStore()
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({
      slots: ledger,
      render: rewindActionRenderer(t, () => true, () => {}, takeover),
    })
    const container = render(ledger.store[0]!.component)
    expect(rewoundButton(container)).not.toBeNull()

    act(() => { takeover.set({ owner: 'auto', claim: 'my-theme', claimed: true, buttonTaken: false, buttonYield: true }) })
    expect(rewoundButton(container)).toBeNull()

    act(() => { takeover.set({ owner: 'auto', claim: undefined, claimed: false, buttonTaken: false, buttonYield: false }) })
    expect(rewoundButton(container)).not.toBeNull()
    dispose()
  })

  it('keeps the action under uiOwner self even while a claim is present', () => {
    const takeover = takeoverStore({ owner: 'self', claim: 'my-theme', claimed: false, buttonTaken: false, buttonYield: false })
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({
      slots: ledger,
      render: rewindActionRenderer(t, () => true, () => {}, takeover),
    })
    const container = render(ledger.store[0]!.component)
    expect(rewoundButton(container)).not.toBeNull()
    dispose()
  })

  it('removes the row action under a button takeover and restores it on release', () => {
    const takeover = takeoverStore()
    const ledger = new FakeLedger([{ component: officialRow, options: { key: 'steering' } }])
    const dispose = installRowAction({
      slots: ledger,
      render: rewindActionRenderer(t, () => true, () => {}, takeover),
    })
    const container = render(ledger.store[0]!.component)
    expect(rewoundButton(container)).not.toBeNull()

    act(() => { takeover.set({ owner: 'auto', claim: undefined, claimed: false, buttonTaken: true, buttonYield: true }) })
    expect(rewoundButton(container)).toBeNull()

    act(() => { takeover.set({ owner: 'auto', claim: undefined, claimed: false, buttonTaken: false, buttonYield: false }) })
    expect(rewoundButton(container)).not.toBeNull()
    dispose()
  })
})

describe('user-action slot entry', () => {
  /** One chat-node fixture the slot's `useChat` selector reads. */
  type NodeFixture = {
    readonly kind: string
    readonly data: {
      readonly messageId?: string
      readonly content?: readonly { readonly type: string; readonly text?: string }[]
    }
  }

  /** A `useChat` stub over one fixed node list. */
  function useChatOver(nodes: readonly NodeFixture[]): UserActionSlotProps['useChat'] {
    return ((selector: (snapshot: { nodes: { values(): readonly NodeFixture[] } }) => unknown) =>
      selector({ nodes: { values: () => nodes } })) as unknown as UserActionSlotProps['useChat']
  }

  it('renders the gated button and opens the message by identity', () => {
    const opened: { target: { sessionId: string; messageId: string }; anchor: HTMLElement; text: string }[] = []
    const Entry = rewindSlotEntry(() => true, (target, anchor, text) => opened.push({ target, anchor, text }), takeoverStore())
    const container = render(Entry, { sessionId: 's1', messageId: 'm-1', useChat: useChatOver([]), t })
    const button = rewoundButton(container)
    act(() => { button!.click() })
    expect(opened[0]!.target).toEqual({ sessionId: 's1', messageId: 'm-1' })
    expect(opened[0]!.anchor).toBe(button)
    expect(opened[0]!.text).toBe('')
  })

  it('seeds the clicked message text from the chat store', () => {
    const opened: { text: string }[] = []
    const Entry = rewindSlotEntry(() => true, (_target, _anchor, text) => opened.push({ text }), takeoverStore())
    const container = render(Entry, {
      sessionId: 's1',
      messageId: 'm-1',
      t,
      useChat: useChatOver([{
        kind: 'user',
        data: {
          messageId: 'm-1',
          content: [{ type: 'text', text: 'hello ' }, { type: 'text', text: 'world' }],
        },
      }]),
    })
    act(() => { rewoundButton(container)!.click() })
    expect(opened[0]!.text).toBe('hello world')
  })
})
