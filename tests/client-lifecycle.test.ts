/**
 * @vitest-environment jsdom
 *
 * Client-plugin lifecycle wiring: the disposer `apply` yields is exactly what a
 * live disable runs. `tests/client-popover.test.ts` covers `closePopover`
 * itself; this file covers the WIRING — the disposer calling it, the injected
 * `<style>` lifecycle, the Chat-row takeover and its restore, and the action's
 * click → mode-popover path.
 *
 * The client context is a hand fake with exactly the surface `apply` uses; a
 * mount that needs another service fails loudly. The configuration form is
 * served a minimal fake form (the card's own behaviour is covered by
 * `tests/client-settings-card.test.ts`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { SessionFace } from '@deepseek-ai/dsh-api-session-controller/client'

// jsdom + React act: the environment must opt in so act() does not warn.
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { apply, inject, type ClientContext } from '../src/client/index.ts'
import { REWIND, UNDO } from '../src/client/command-names.ts'
import type { RewindFace } from '../src/client/face.ts'
import { closePopover, openPopover, type PopoverOptions } from '../src/client/popover.ts'
import { isRewindInertSession } from '../src/client/rewind-flow.ts'
import { CLASS } from '../src/client/styles.ts'
import { officialRow, ROW_PROPS, ROW_TEXT } from './support/chat-row.ts'

/** A disposer yielded by the plugin's lifecycle generator. */
type Disposer = () => unknown

/** A client command contribution as the fake registry receives it. */
interface FakeContribution {
  readonly name: string
  label?(): string
  description?(): string
  readonly icon?: unknown
  available(session: { readonly sessionId: string }): boolean
  readonly ui: unknown
}

/** What one mounted client plugin registered, plus its teardown. */
interface Mounted {
  readonly ctx: ClientContext
  /** Slot entries registered through `slots.register`, in order. */
  readonly slotEntries: readonly { readonly name: string; readonly id?: string; readonly key?: string }[]
  /** Client command names currently registered in the fake command surface. */
  readonly registered: readonly string[]
  /** The accepted contribution for one command name. */
  contribution(name: string): FakeContribution | undefined
  /** Services the plugin provided on the context (`ctx.provide`). */
  readonly provided: Readonly<Record<string, unknown>>
  /** Subscriptions the cleanup form opened on its configuration scope. */
  readonly formSubscriptions: () => number
  /** Releases of those subscriptions (the model's `dispose`). */
  readonly formUnsubscriptions: () => number
  /** Run every disposer in reverse registration order, as a fiber does. */
  dispose(): void
}

/** Drive one `ctx.effect` callback: a disposer-returning function or a generator. */
function collect(fn: unknown, into: Disposer[]): void {
  if (typeof fn !== 'function') return
  const result = (fn as () => unknown)()
  if (typeof result === 'function') {
    into.push(result as Disposer)
    return
  }
  const next = (result as { next?: unknown } | null)?.next
  if (typeof next !== 'function') return
  const it = result as Iterator<unknown>
  for (;;) {
    const step = it.next()
    if (step.done === true) break
    if (typeof step.value === 'function') into.push(step.value as Disposer)
  }
}

/** One Chat-row ledger entry the mount can take over. */
interface FakeNodeEntry {
  component: unknown
  readonly options: { readonly key?: string }
}

/** Which command surface the mount finds: one that refuses a name, or the shipped one. */
interface MountOptions {
  readonly commandUi?: unknown
  /** Host command names the Session catalog owns (empty when omitted). */
  readonly hostCommands?: readonly string[]
}

/** Mount the client half on a minimal fake context. */
function mountClient(nodes: FakeNodeEntry[] = [], options: MountOptions = {}): Mounted {
  const disposers: Disposer[] = []
  const slotEntries: { name: string; id?: string; key?: string }[] = []
  const registered: string[] = []
  const contributions = new Map<string, FakeContribution>()
  const provided: Record<string, unknown> = {}
  // The cleanup form's subscription to its configuration scope: the plugin must
  // release it on unload, so both ends are counted.
  const subscribeScope = vi.fn(() => () => {})
  const unsubscribeScope = vi.fn(() => {})
  const locale = {
    register: () => () => {},
    bind: () => (key: string) => key,
    subscribe: () => () => {},
  }
  const slots = {
    inject: (_name: string, install: () => () => void) => {
      const off = install()
      if (typeof off === 'function') disposers.push(off)
      return off
    },
    register: (entry: { name: string; id?: string; key?: string }) => {
      slotEntries.push(entry)
      return () => {}
    },
    // The Chat-row ledger the A2 mount reads and ticks. Empty by default, so
    // the baseline mount stays button-free and registers nothing extra.
    entries: (key: string) => (key === 'conversation.chat.node' ? nodes : []),
    subscribe: () => () => {},
  }
  // The shipped command surface: it records every contribution it accepts.
  const shippedCommandUi = {
    register: (contribution: FakeContribution) => {
      if (contributions.has(contribution.name)) {
        throw new Error(`duplicate contribution for /${contribution.name}`)
      }
      contributions.set(contribution.name, contribution)
      registered.push(contribution.name)
      return () => {
        contributions.delete(contribution.name)
        const index = registered.indexOf(contribution.name)
        if (index >= 0) registered.splice(index, 1)
      }
    },
    dismiss: () => {},
  }
  // `commandUi` is a required inject, so the fake always provides it; a probe
  // can swap in a surface that refuses one name.
  const commandUi = options.commandUi ?? shippedCommandUi
  const remote = {
    commands: { list: async () => ({ ok: true as const, value: (options.hostCommands ?? []).map(name => ({ name })) }) },
    $on: () => () => {},
  }
  const ctx = {
    effect: (fn: unknown) => { collect(fn, disposers); return () => {} },
    on: () => () => {},
    locale,
    slots,
    sessions: {
      binding: () => undefined,
      list: { getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready' }), subscribe: () => () => {} },
      using: async (_target: unknown, _options: unknown, operation: (reference: unknown) => unknown) => operation({}),
    },
    get: (name: string) => name === 'commandUi' ? commandUi : name === 'remote' ? remote : undefined,
    provide: (name: string, value?: unknown) => {
      provided[name] = value
      const off = () => { delete provided[name] }
      disposers.push(off)
      return off
    },
    // The per-entry configuration form the cleanup card stages over. A minimal
    // read/write face is enough for the registration probe; the card's own
    // behaviour is covered by tests/client-settings-card.test.ts.
    configForms: {
      get: () => ({
        getSnapshot: () => ({ status: 'ready', value: undefined, base: {}, user: {}, writable: true, revision: 0 }),
        subscribe: (cb: () => void) => {
          subscribeScope()
          return () => { unsubscribeScope(); void cb }
        },
        mutate: async () => true,
      }),
    },
    inject: () => {},
  } as unknown as ClientContext

  return {
    ctx,
    slotEntries,
    registered,
    contribution: name => contributions.get(name),
    provided,
    formSubscriptions: () => subscribeScope.mock.calls.length,
    formUnsubscriptions: () => unsubscribeScope.mock.calls.length,
    dispose: () => {
      for (const dispose of disposers.splice(0).reverse()) void dispose()
    },
  }
}

/** A session face the popover's background preview probe can settle against. */
function fakeSession(): SessionFace {
  return {
    sessionId: 's1',
    command: vi.fn(async () => ({ ok: true, value: { matched: false } })),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => ({ subagent: null })),
  } as unknown as SessionFace
}

/** Open the durable mode popover against `session` (no DOM rows needed). */
function open(session: SessionFace, t: PopoverOptions['t']): void {
  openPopover({
    session,
    target: 5,
    preview: 'hello',
    anchor: document.body,
    t,
    onRewind: () => {},
  })
}

afterEach(() => {
  closePopover()
  document.body.innerHTML = ''
  document.head.querySelectorAll('style[data-plugin]').forEach(node => { node.remove() })
  vi.restoreAllMocks()
})

describe('client plugin lifecycle', () => {
  it('declares the remote namespaces the command gate reads', () => {
    expect(inject).toContain('remote')
    expect(inject).toContain('remote:commands')
  })

  it('registers the configuration card, the pending bridge and both client commands', () => {
    const mounted = mountClient()
    apply(mounted.ctx)
    // The durable user action is the official slot entry; the steering row is
    // still a component takeover, and the zero-UI bridge mounts the pending
    // retract layer.
    expect(mounted.slotEntries.map(entry => entry.name))
      .toEqual(['plugins.bundle.config', 'conversation.chat.user-actions', 'conversation.session.header.actions'])
    expect(mounted.slotEntries[0]?.key).toBe('dsh-rewind-plugin')
    expect(mounted.slotEntries[1]?.id).toBe('dsh-rewind')
    expect(mounted.slotEntries[2]?.id).toBe('dsh-rewind-pending')
    expect([...mounted.registered].sort()).toEqual(['rewind', 'undo'])
    mounted.dispose()
  })

  it('exposes the takeover service over the commands apply registered', async () => {
    const mounted = mountClient()
    apply(mounted.ctx)
    const face = mounted.provided['dshRewind'] as RewindFace
    const permission = await face.commands.takeover()
    expect(permission).not.toBeNull()
    expect(mounted.registered).toEqual([])
    permission!.dispose()
    expect([...mounted.registered].sort()).toEqual(['rewind', 'undo'])
    mounted.dispose()
  })

  it('exposes the button takeover service and restores the trigger', () => {
    const mounted = mountClient()
    apply(mounted.ctx)
    const face = mounted.provided['dshRewind'] as RewindFace

    const permission = face.buttons.takeover()
    expect(permission).not.toBeNull()
    permission!.dispose()

    const again = face.buttons.takeover()
    expect(again).not.toBeNull()
    again!.dispose()

    // No session is bound in this harness, so the panel entry refuses.
    expect(face.buttons.open({ sessionId: 's1', seq: 1, anchor: document.body })).toBe(false)
    mounted.dispose()
  })

  it('keeps the command available for a bound session with no candidates', () => {
    const mounted = mountClient()
    const sessions = mounted.ctx.sessions as unknown as { binding: (id: string) => unknown }
    sessions.binding = id => id === 's1' ? { session: fakeSession() } : undefined
    apply(mounted.ctx)
    const rewind = mounted.contribution('rewind')!
    // No candidates is not "unavailable": the picker opens its empty panel.
    expect(rewind.available({ sessionId: 's1' })).toBe(true)
    expect(rewind.available({ sessionId: 'missing' })).toBe(false)
    sessions.binding = () => ({ session: { sessionId: 's1', getSnapshot: () => ({ subagent: { address: { mode: 'continuable' } } }) } })
    expect(rewind.available({ sessionId: 's1' })).toBe(false)
    mounted.dispose()
  })

  it('keeps a side conversation eligible for the rewind command', () => {
    const mounted = mountClient()
    const sessions = mounted.ctx.sessions as unknown as {
      binding: (id: string) => unknown
      list: { getSnapshot: () => unknown }
    }
    sessions.binding = id => id === 's1' ? { session: fakeSession() } : undefined
    sessions.list.getSnapshot = () => ({
      ids: ['s1'],
      byId: { s1: { origin: 'side', retainedBy: { mainView: 0 } } },
      phase: 'ready',
    })
    apply(mounted.ctx)
    const rewind = mounted.contribution(REWIND)!
    expect(rewind.available({ sessionId: 's1' })).toBe(true)
    mounted.dispose()
  })

  it('hides a host-owned name after the session check', async () => {
    const mounted = mountClient([], { hostCommands: [REWIND] })
    const sessions = mounted.ctx.sessions as unknown as {
      binding: (id: string) => unknown
      list: { getSnapshot: () => unknown }
    }
    sessions.binding = id => id === 's1' ? { session: fakeSession() } : undefined
    sessions.list.getSnapshot = () => ({ ids: ['s1'], byId: { s1: { retainedBy: { mainView: 1 } } }, phase: 'ready' })
    apply(mounted.ctx)
    const rewind = mounted.contribution(REWIND)!
    const undo = mounted.contribution(UNDO)!
    await new Promise(resolve => { setTimeout(resolve, 0) })
    expect(rewind.available({ sessionId: 's1' })).toBe(false)
    expect(undo.available({ sessionId: 's1' })).toBe(true)
    mounted.dispose()
  })

  it('keeps mounting when one client command registration is refused', () => {
    // `register` throws when the name is already owned — another plugin may have
    // registered a `/rewind` contribution — so the refused name must cost that
    // picker only, never the other name, and never the row action.
    const attempted: string[] = []
    const accepted: string[] = []
    const conflict = {
      register: (contribution: FakeContribution) => {
        attempted.push(contribution.name)
        if (contribution.name === 'rewind') throw new Error('command already registered')
        accepted.push(contribution.name)
        return () => {}
      },
      dismiss: () => {},
    }
    const officialSteering = (): null => null
    const nodes: FakeNodeEntry[] = [{ component: officialSteering, options: { key: 'steering' } }]
    const mounted = mountClient(nodes, { commandUi: conflict })
    expect(() => { apply(mounted.ctx) }).not.toThrow()
    expect([...attempted].sort()).toEqual(['rewind', 'undo'])
    expect(accepted).toEqual(['undo'])
    // One refused registration must not stop the row takeover that follows.
    expect(nodes[0]!.component).not.toBe(officialSteering)
    expect(mounted.slotEntries.map(entry => entry.name)).toEqual(
      expect.arrayContaining([
        'plugins.bundle.config',
        'conversation.chat.node',
        'conversation.session.header.actions',
      ]),
    )
    mounted.dispose()
  })

  it('takes over only the steering row renderer and restores it on unload', () => {
    // Durable user rows use the official action slot; the steering row still
    // needs the component takeover, which must be given back exactly.
    const officialUser = (): null => null
    const officialSteering = (): null => null
    const assistant = (): null => null
    const nodes: FakeNodeEntry[] = [
      { component: officialUser, options: { key: 'user' } },
      { component: assistant, options: { key: 'assistant-step' } },
      { component: officialSteering, options: { key: 'steering' } },
    ]
    const mounted = mountClient(nodes)
    apply(mounted.ctx)
    expect(nodes[2]!.component).not.toBe(officialSteering)
    expect(nodes[1]!.component).toBe(assistant)
    mounted.dispose()
    expect(nodes[0]!.component).toBe(officialUser)
    expect(nodes[2]!.component).toBe(officialSteering)
  })

  it('keeps the rest of the plugin alive when the Chat-row ledger throws', () => {
    // The action mount is the only surface allowed to fail on its own: a ledger
    // whose shape drifted must cost the button, not the commands or the
    // visibility layer.
    const mounted = mountClient()
    ;(mounted.ctx.slots as { entries: () => never }).entries = () => {
      throw new Error('ledger shape drift')
    }
    vi.spyOn(console, 'error').mockReturnValue(undefined)
    expect(() => { apply(mounted.ctx) }).not.toThrow()
    expect([...mounted.registered].sort()).toEqual(['rewind', 'undo'])
    expect(document.head.querySelector('style[data-plugin="dsh-rewind-plugin"]')).not.toBeNull()
    mounted.dispose()
  })

  it('opens the mode popover for the row that owns the clicked action', () => {
    // The end-to-end wiring of the new surface: takeover -> render -> click ->
    // the same popover the `/rewind` flow opens, carrying this row's target.
    vi.spyOn(console, 'warn').mockReturnValue(undefined)
    const nodes: FakeNodeEntry[] = [{ component: officialRow, options: { key: 'steering' } }]
    const mounted = mountClient(nodes)
    // The row's props name its session; the action resolves the live face.
    ;(mounted.ctx.sessions as unknown as { binding: (id: string) => unknown }).binding =
      () => ({ session: fakeSession() })
    apply(mounted.ctx)

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(nodes[0]!.component as () => ReactNode, ROW_PROPS)) })
    const button = container.querySelector<HTMLButtonElement>('button.dsh-rewind-action')
    expect(button?.getAttribute('aria-label')).toBe('button.aria')

    act(() => { button!.click() })
    expect(document.querySelector(`.${CLASS.popover}`)).not.toBeNull()
    expect(document.querySelector(`.${CLASS.popoverTarget}`)?.textContent).toBe(ROW_TEXT)
    expect(button?.getAttribute('aria-expanded')).toBe('true')

    act(() => { root.unmount() })
    mounted.dispose()
  })

  it('releases the configuration form subscription on unload', () => {
    // The staged form model subscribes to its entry's shared form on
    // construction; a fiber that unmounts must release it instead of leaving the
    // card's listener reachable through the scope.
    const mounted = mountClient()
    apply(mounted.ctx)
    // One subscription feeds the staged settings card; one feeds the live
    // takeover policy (uiOwner). Both must be released on unload.
    expect(mounted.formSubscriptions()).toBe(2)
    expect(mounted.formUnsubscriptions()).toBe(0)
    mounted.dispose()
    expect(mounted.formUnsubscriptions()).toBe(2)
  })

  it('installs and removes its style on unload', () => {
    const mounted = mountClient()
    apply(mounted.ctx)
    expect(document.head.querySelector('style[data-plugin="dsh-rewind-plugin"]')).not.toBeNull()
    mounted.dispose()
    expect(document.head.querySelector('style[data-plugin="dsh-rewind-plugin"]')).toBeNull()
  })

  it('closes an open mode popover when the plugin is unloaded', () => {
    vi.spyOn(console, 'warn').mockReturnValue(undefined)
    const mounted = mountClient()
    apply(mounted.ctx)
    const t = ((key: string) => key) as unknown as PopoverOptions['t']
    open(fakeSession(), t)
    expect(document.querySelector(`.${CLASS.popover}`)).not.toBeNull()

    // Exactly what a live disable runs.
    mounted.dispose()
    expect(document.querySelector(`.${CLASS.popover}`)).toBeNull()
  })
})

describe('rewind-inert gate', () => {
  it('treats a direct-subagent session as inert and a plain session as usable', () => {
    expect(isRewindInertSession({ subagent: null })).toBe(false)
    expect(isRewindInertSession({ subagent: undefined })).toBe(false)
    expect(isRewindInertSession({ subagent: { address: { mode: 'continuable' } } })).toBe(true)
  })
})
