/**
 * Live-unload lifecycle probes for the host half: each one mounts the REAL
 * `apply` on a minimal fake context (the service surface the harness provides),
 * drives one listener, then runs every registered disposer — the host half must
 * leave nothing behind, because a live disable is the only teardown it gets.
 *
 * The fake exists because `verify-host.mjs` drives routes and listeners, not
 * unloads; a mount that needs another service fails loudly.
 *
 * @module tests/lifecycle-roundtrip
 */
import { existsSync } from 'node:fs'
import { chmod, mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { createVolatile, updateVolatile } from '@deepseek-ai/cosmokit'
import { SESSION_FORMAT_VERSION, SessionId, type Session, type UserMessage } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { apply, Config, inject } from '../src/index.ts'
import { newSession, testConfig, textMessage } from './helpers.ts'

/** A function a mount yielded; its return value is awaited on dispose. */
type Disposer = () => unknown

/** The recorded surface of one mounted plugin. */
interface Mounted {
  readonly ctx: Context
  readonly logger: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }
  /** `ctx.on` handlers, by event name. */
  readonly handlers: ReadonlyMap<string, (...args: never[]) => unknown>
  /** `tools/*` handlers registered by the nested `fs` scope, by event name. */
  readonly toolHandlers: ReadonlyMap<string, (...args: never[]) => unknown>
  /** Run every disposer (depth-first) and await the async ones. */
  dispose(): Promise<void>
}

/** One fake fs service, only the members `captureBefore` reads. */
const fakeFs = (resolveFault?: Error) => ({
  resolve: async (path: string) => {
    if (resolveFault !== undefined) throw resolveFault
    return { displayPath: path }
  },
  // Every path this double names is a host path (the local backend).
  processPathFromHostPath: (hostPath: string) => hostPath,
  stat: async () => ({ type: 'file', size: 3, mode: 0o644 }),
})

/** Drive one `ctx.effect` callback: a disposer-returning function or a generator. */
function collect(fn: unknown, into: Disposer[]): void {
  if (typeof fn !== 'function') return
  const result = (fn as () => unknown)()
  if (typeof result === 'function') {
    into.push(result as Disposer)
    return
  }
  const iterator = (result as { next?: unknown } | null)?.next
  if (typeof iterator !== 'function') return
  const it = result as Iterator<unknown>
  for (;;) {
    const step = it.next()
    if (step.done === true) break
    if (typeof step.value === 'function') into.push(step.value as Disposer)
  }
}

/**
 * Mount the plugin on a minimal fake context.
 * @param options - the optional services the mount may reach (a real fs).
 * @returns the mount's recorded surface plus its disposer.
 */
function mount(options: { fs?: boolean; resolveFault?: Error } = {}): Mounted {
  const disposers: Disposer[] = []
  const handlers = new Map<string, (...args: never[]) => unknown>()
  const toolHandlers = new Map<string, (...args: never[]) => unknown>()
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

  const ctx = {
    effect: (fn: unknown) => { collect(fn, disposers); return () => {} },
    on: (event: string, handler: (...args: never[]) => unknown) => { handlers.set(event, handler); return () => {} },
    logger,
    inject: (services: readonly string[], callback: (scoped: unknown) => void) => {
      if (services.includes('fs') && options.fs === true) {
        callback({
          fs: fakeFs(options.resolveFault),
          // Absolute file_paths here: the base value only has to exist.
          workingDirectory: { ensure: async () => root },
          // The injected scope is a real Context: it carries `effect` for the
          // registrations the plugin owns on it.
          effect: (fn: unknown) => { collect(fn, disposers); return () => {} },
          on: (event: string, handler: (...args: never[]) => unknown) => { toolHandlers.set(event, handler); return () => {} },
        })
      }
    },
  } as unknown as Context

  return {
    ctx,
    logger,
    handlers,
    toolHandlers,
    dispose: async () => {
      // Reverse order, like a real fiber teardown; await async disposers so the
      // assertions can rely on their effects having landed.
      const pending = disposers.splice(0).reverse()
      for (const dispose of pending) await dispose()
    },
  }
}

let root: string
let snapRoot: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-rewind-lifecycle-'))
  snapRoot = join(root, 'snapshots')
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

/** Read one session's checkpoint manifests. */
async function readCheckpoints(session: Session): Promise<Record<string, unknown>[]> {
  const dir = join(snapRoot, session.id, 'checkpoints')
  const names = (await readdir(dir).catch(() => [] as string[])).filter(name => name.endsWith('.json')).sort()
  return await Promise.all(names.map(async name => JSON.parse(await readFile(join(dir, name), 'utf8')) as Record<string, unknown>))
}

/** Drive the plugin's pre-step listener as the agent loop would. */
async function preStep(mounted: Mounted, session: Session, messages: readonly UserMessage[], decision: 'enter' | 'reject' = 'enter'): Promise<unknown> {
  const handler = mounted.handlers.get('agent/pre-step') as unknown as (
    payload: unknown,
    next: () => Promise<unknown>,
  ) => Promise<unknown>
  return await handler(
    { agent: { id: 'agent-1', session }, messages },
    async () => decision === 'enter' ? { kind: 'enter', messages } : { kind: 'reject' },
  )
}

/** One write dispatch: the plugin stages before, then the fake body writes and reports it. */
async function dispatchWrite(mounted: Mounted, session: Session, path: string, content: string | Buffer): Promise<void> {
  const exec = { name: 'write', callId: `call-${Date.now()}-${Math.random()}`, arguments: { file_path: path }, agent: { id: 'agent-1', session }, signal: undefined }
  await mounted.toolHandlers.get('tools/execute')!(
    exec as never,
    (async () => {
      await writeFile(path, content)
      mounted.toolHandlers.get('fs/observed')!({ displayPath: path } as never, { kind: 'present' } as never, exec as never)
      return { isError: false, content: [] }
    }) as never,
  )
}

describe('host mount lifecycle', () => {
  it('registers the pre-step boundary and the first-touch hook, not the old post-execute pipeline', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    expect(typeof mounted.handlers.get('agent/pre-step')).toBe('function')
    expect(typeof mounted.toolHandlers.get('tools/execute')).toBe('function')
    expect(mounted.toolHandlers.get('tools/post-execute')).toBeUndefined()
    expect(mounted.toolHandlers.get('tools/result')).toBeUndefined()
    await mounted.dispose()
  })

  it('creates checkpoints without the fs service', async () => {
    const mounted = mount()
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('no-fs-session'))
    const message = textMessage('first')
    expect(await preStep(mounted, session, [message])).toMatchObject({ kind: 'enter' })
    session.append('user/message', message, { surfaceOp: 'append' })
    expect(await readCheckpoints(session)).toHaveLength(1)
    await mounted.dispose()
  })

  it('creates one checkpoint per user message and adds the first-touch row to current', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('pipeline-session'))
    const target = join(root, 'a.txt')
    await writeFile(target, 'one', 'utf8')
    const message = textMessage('first')
    expect(await preStep(mounted, session, [message])).toMatchObject({ kind: 'enter' })
    session.append('user/message', message, { surfaceOp: 'append' })

    let checkpoints = await readCheckpoints(session)
    expect(checkpoints).toHaveLength(1)
    expect(checkpoints[0]!['files']).toEqual({})

    await dispatchWrite(mounted, session, target, 'two')
    checkpoints = await readCheckpoints(session)
    expect((checkpoints[0]!['files'] as Record<string, unknown>)[target]).toMatchObject({ v: 1, size: 3 })
    await mounted.dispose()
  })

  it('warns (and records nothing) when a first-touch resolve fails', async () => {
    const mounted = mount({ fs: true, resolveFault: new Error('resolve failed') })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('resolve-fault-session'))
    const message = textMessage('first')
    expect(await preStep(mounted, session, [message])).toMatchObject({ kind: 'enter' })
    session.append('user/message', message, { surfaceOp: 'append' })

    await dispatchWrite(mounted, session, join(root, 'a.txt'), 'two')

    expect(mounted.logger.warn).toHaveBeenCalledWith(expect.stringContaining('first-touch resolve failed'))
    const checkpoints = await readCheckpoints(session)
    expect(checkpoints).toHaveLength(1)
    expect(checkpoints[0]!['files']).toEqual({})
    await mounted.dispose()
  })

  it('records no first touch for a call bound to a remote host', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('remote-host-session'))
    const target = join(root, 'remote.txt')
    const message = textMessage('remote')
    expect(await preStep(mounted, session, [message])).toMatchObject({ kind: 'enter' })
    session.append('user/message', message, { surfaceOp: 'append' })

    let bodyRan = false
    await mounted.toolHandlers.get('tools/execute')!(
      {
        name: 'write',
        callId: 'call-remote',
        arguments: { file_path: target },
        agent: { id: 'agent-1', session },
        signal: undefined,
        host: { id: 'ssh', cwd: '/remote' },
      } as never,
      (async () => {
        bodyRan = true
        return { isError: false, content: [] }
      }) as never,
    )

    expect(bodyRan).toBe(true)
    const checkpoints = await readCheckpoints(session)
    expect((checkpoints[0]!['files'] as Record<string, unknown>)[target]).toBeUndefined()
    await mounted.dispose()
  })

  it('deduplicates repeated message ids in one batch', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('dedupe-session'))
    const message = textMessage('first')
    expect(await preStep(mounted, session, [message, message])).toMatchObject({ kind: 'enter' })
    session.append('user/message', message, { surfaceOp: 'append' })
    expect(await readCheckpoints(session)).toHaveLength(1)
    await mounted.dispose()
  })

  it('creates two checkpoints for a two-message batch with identical files', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('batch-session'))
    const first = textMessage('first')
    const second = textMessage('second')
    expect(await preStep(mounted, session, [first, second])).toMatchObject({ kind: 'enter' })
    session.append('user/message', first, { surfaceOp: 'append' })
    session.append('user/message', second, { surfaceOp: 'append' })

    const checkpoints = await readCheckpoints(session)
    expect(checkpoints).toHaveLength(2)
    expect(checkpoints[0]!['files']).toEqual(checkpoints[1]!['files'])
    await mounted.dispose()
  })

  it('ignores runtime-context and subagent messages', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))

    const contextSession = newSession(SessionId('context-session'))
    const context = createUserMessage({ content: [{ type: 'text', text: 'context' }], source: { kind: 'runtime-context' } as never })
    expect(await preStep(mounted, contextSession, [context])).toMatchObject({ kind: 'enter' })
    contextSession.append('user/message', context, { surfaceOp: 'append' })
    expect(await readCheckpoints(contextSession)).toEqual([])

    const sub = newSession(SessionId('subagent-session'), undefined, {
      version: SESSION_FORMAT_VERSION,
      id: SessionId('subagent-session'),
      createdAt: Date.now(),
      isSeeded: false,
      origin: 'subagent',
    })
    const message = textMessage('delegated')
    expect(await preStep(mounted, sub, [message])).toMatchObject({ kind: 'enter' })
    sub.append('user/message', message, { surfaceOp: 'append' })
    expect(await readCheckpoints(sub)).toEqual([])
    await mounted.dispose()
  })

  it('creates no checkpoint when another listener rejects the step', async () => {
    const mounted = mount({ fs: true })
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const session = newSession(SessionId('reject-session'))
    const message = textMessage('first')
    expect(await preStep(mounted, session, [message], 'reject')).toMatchObject({ kind: 'reject' })
    expect(await readCheckpoints(session)).toEqual([])
    await mounted.dispose()
  })

  it('does not carry a current checkpoint across a switch-off gap', async () => {
    const mounted = mount({ fs: true })
    const enabled = createVolatile(true)
    apply(mounted.ctx, { ...testConfig({ snapshotDir: snapRoot }), fileCheckpointingEnabled: enabled })
    const session = newSession(SessionId('switch-session'))
    const first = textMessage('first')
    await preStep(mounted, session, [first])
    session.append('user/message', first, { surfaceOp: 'append' })
    const one = join(root, 'one.txt')
    await writeFile(one, 'one', 'utf8')
    await dispatchWrite(mounted, session, one, 'one')

    updateVolatile(enabled, createVolatile(false))
    const second = textMessage('second')
    await preStep(mounted, session, [second])
    session.append('user/message', second, { surfaceOp: 'append' })
    const two = join(root, 'two.txt')
    await writeFile(two, 'two', 'utf8')
    await dispatchWrite(mounted, session, two, 'two')

    updateVolatile(enabled, createVolatile(true))
    const third = textMessage('third')
    await preStep(mounted, session, [third])
    session.append('user/message', third, { surfaceOp: 'append' })
    await dispatchWrite(mounted, session, two, 'three')

    const checkpoints = await readCheckpoints(session)
    expect(checkpoints).toHaveLength(2)
    const thirdCheckpoint = checkpoints.find(cp => cp['messageId'] === third.id)!
    expect(Object.keys(thirdCheckpoint['files'] as Record<string, unknown>)).toContain(one)
    expect(Object.keys(thirdCheckpoint['files'] as Record<string, unknown>)).toContain(two)
    await mounted.dispose()
  })

  it('ignores legacy snapshot options without failing the mount', () => {
    const resolved = Config({ snapshotDir: snapRoot, dedup: true, maxAnchorGroups: 5 })
    expect(resolved.snapshotDir).toBe(snapRoot)
  })
})

describe('live disable → enable round trip', () => {
  it('declares every service the mount reaches, so cordis can inject it', () => {
    // Cordis refuses an undeclared service access ("cannot get property …
    // without inject") — a runtime-only failure a direct `apply(ctx)` probe
    // cannot see, because the fake context hands over every service. The
    // declared list is the pin.
    expect([...inject].sort()).toEqual(['settings', 'tools'])
  })

  /** One `user/message` event, the practical auto-cleanup trigger. */
  const userMessage = (): [Session, { type: string; seq: number }] => {
    const session = newSession(SessionId('lifecycle-session'))
    const event = session.append('user/message', textMessage('hello'), { surfaceOp: 'append' })
    return [session, event]
  }

  /** Poll until `check` holds; the auto-cleanup path is voided, not awaited. */
  async function waitUntil(check: () => boolean): Promise<boolean> {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (check()) return true
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return check()
  }

  it('re-arms the auto-cleanup check on every mount', async () => {
    // The first activity of each mount performs the single check. A stale
    // session directory is the observable proof; a directory appearing after
    // that check waits for the next mount, then is swept.
    const seedStale = async (sessionId: string): Promise<string> => {
      const dir = join(snapRoot, sessionId)
      const checkpoints = join(dir, 'checkpoints')
      await mkdir(checkpoints, { recursive: true })
      const file = join(checkpoints, 'm1.json')
      await writeFile(file, '{}', 'utf8')
      const t = new Date(Date.now() - 40 * 86_400_000)
      await utimes(file, t, t)
      await utimes(checkpoints, t, t)
      await utimes(dir, t, t)
      return dir
    }

    const first = mount({ fs: true })
    apply(first.ctx, testConfig({ snapshotDir: snapRoot, dshHome: root, autoCleanupEnabled: true }))
    const [firstSession] = userMessage()
    const firstStale = await seedStale('stale-first')
    await preStep(first, firstSession, [])
    expect(await waitUntil(() => !existsSync(firstStale))).toBe(true)

    // A later activity in the same mount does not check again: this directory
    // waits for the next mount, then is swept.
    const secondStale = await seedStale('stale-second')
    await preStep(first, firstSession, [])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(existsSync(secondStale)).toBe(true)
    await first.dispose()

    // A fresh mount re-arms the gate.
    const second = mount({ fs: true })
    apply(second.ctx, testConfig({ snapshotDir: snapRoot, dshHome: root, autoCleanupEnabled: true }))
    const [secondSession] = userMessage()
    await preStep(second, secondSession, [])
    expect(await waitUntil(() => !existsSync(secondStale))).toBe(true)
    await second.dispose()
  })
})

describe('permanent session deletion cleanup', () => {
  const seedSnapshots = async (sessionId: string): Promise<string> => {
    const dir = join(snapRoot, sessionId)
    await mkdir(join(dir, 'checkpoints'), { recursive: true })
    await writeFile(join(dir, 'checkpoints', 'm1.json'), '{}', 'utf8')
    return dir
  }

  const announceDeletion = async (mounted: Mounted, sessionIds: readonly string[]): Promise<void> => {
    const handler = mounted.handlers.get('workspace/session-deleted') as unknown as (
      payload: { sessionIds: readonly string[] },
    ) => Promise<void>
    await handler({ sessionIds })
  }

  it('deletes listed snapshots independently of cleanup and checkpointing settings', async () => {
    const mounted = mount()
    apply(mounted.ctx, testConfig({
      snapshotDir: snapRoot,
      autoCleanupEnabled: false,
      fileCheckpointingEnabled: false,
    }))
    const removed = await seedSnapshots('deleted-session')
    const kept = await seedSnapshots('kept-session')

    await announceDeletion(mounted, ['deleted-session', 'missing-session'])

    expect(existsSync(removed)).toBe(false)
    expect(existsSync(kept)).toBe(true)
    expect(mounted.logger.warn).not.toHaveBeenCalled()
    await mounted.dispose()
  })

  it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)('logs a failed deletion and continues with the other ids', async () => {
    const mounted = mount()
    apply(mounted.ctx, testConfig({ snapshotDir: snapRoot }))
    const blocked = await seedSnapshots('blocked-session')
    const lockedChild = join(blocked, 'checkpoints')
    await chmod(lockedChild, 0o500)
    const removed = await seedSnapshots('removable-session')
    try {
      await announceDeletion(mounted, ['blocked-session', 'removable-session'])
      expect(existsSync(removed)).toBe(false)
      expect(existsSync(blocked)).toBe(true)
      expect(mounted.logger.warn).toHaveBeenCalledWith(expect.stringContaining('blocked-session'))
    } finally {
      await chmod(lockedChild, 0o700)
      await mounted.dispose()
    }
  })
})
