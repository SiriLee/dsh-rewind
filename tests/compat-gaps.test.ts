/**
 * Gap-closing probes: surfaces the earlier suites claimed but did not
 * actually assert. Each probe drives a REAL harness consumer over a rewound
 * log; a failure here is a newly discovered incompatibility.
 *
 *   G1 surface classification (`foldSurface`): the rewind marker is a
 *      current surface node, the withdrawn messages are shadowed, and the
 *      ghost-step frame events are log-only — the exact transition the
 *      session-query `current | shadowed | log-only` classification folds.
 *   G2 projection state rows: `getStates()` over a rewound log reports the
 *      correct watermark seq and serializes.
 *   G3 token-meter usage anchor: a rewind marker is a `user/message`, not an
 *      `assistant/message` without usage, so the provider-`usage` baseline anchor
 *      survives the rewind and the next real usage-carrying turn keeps it.
 *      Recorded behavior, not a crash.
 *   G4 token-meter projections: all three registered units fold a marker-bearing
 *      log and publish legal views, and the breakdown / pressure / usage figures
 *      do NOT roll back to the cut surface (an unmetered replacement folds at
 *      zero delta under the compact seam's shadow-price protocol).
 */
import { describe, expect, it } from 'vitest'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import { SessionId, type Session, type SessionEvent, type SessionSeq } from '@deepseek-ai/dsh-session'
import { foldSurface } from '@deepseek-ai/dsh-session-store'
import { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
import { apply as applySessionStats } from '@deepseek-ai/dsh-session-stats'
import { TokenMeter } from '@deepseek-ai/dsh-token-meter'
import { applyRewind, buildTurnedSession, newDataContext, newMeter, newSession, textMessage } from './helpers.ts'

/** A framed turn whose assistant step reports provider usage and a request header. */
function appendUsageTurn(session: Session, turn: number, inputTokens: number, outputTokens: number): void {
  session.append('turn/start', { turn })
  session.append('step/start', { turn, step: 1 })
  session.append('request/header', { header: { config: { provider: 'test', model: 'test-model' } }, reason: 'initial' })
  session.append('user/message', textMessage(`usage question ${turn}`), { surfaceOp: 'append' })
  session.append('assistant/message', {
    turn,
    step: 1,
    message: createAssistantMessage({
      content: [{ type: 'text', text: `usage answer ${turn}` }],
      source: { provider: 'test', model: 'test-model' },
    }),
    stream: [],
    usage: { inputTokens, outputTokens },
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn, step: 1 })
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}

function buildUsageSession(): Session {
  const session = newSession(SessionId('gap-usage'))
  appendUsageTurn(session, 1, 1000, 500)
  appendUsageTurn(session, 2, 2000, 900)
  return session
}

/** First human user-message seq on the surface (rewind target for turn 1). */
function firstUserSeq(session: Session): number {
  const surface = new Set(session.surface.nodes)
  for (const event of session.snapshotEvents()) {
    if (event.type === 'user/message' && event.data.source.kind === 'user' && surface.has(event.seq)) {
      return event.seq
    }
  }
  throw new Error('no human user message on surface')
}

describe('G1 surface classification (probe: foldSurface transitions)', () => {
  it('marker is current, withdrawn messages are shadowed, ghost frame is log-only', () => {
    const session = buildTurnedSession()
    const target = firstUserSeq(session)
    const markerSeq = applyRewind(session, target)

    const { nodes, replacements } = foldSurface(session.snapshotEvents())
    const current = new Set(nodes)
    const shadowed = new Set(replacements.flatMap(r => r.shadowedSeqs))

    // The marker is on the current surface.
    expect(current.has(markerSeq as SessionSeq)).toBe(true)
    // The rewound target and everything after it are shadowed.
    const surface = [...session.surface.nodes]
    for (const seq of surface) {
      if (seq === markerSeq) continue
      expect(shadowed.has(seq)).toBe(true)
    }
    // Ghost-frame events (step/start, step/end) are neither current nor
    // shadowed — they classify as log-only in the session-query vocabulary.
    const ghostEvents = session.snapshotEvents().filter(e =>
      (e.type === 'step/start' || e.type === 'step/end') && e.seq > markerSeq - 3)
    expect(ghostEvents.length).toBeGreaterThan(0)
    for (const event of ghostEvents) {
      expect(current.has(event.seq)).toBe(false)
      expect(shadowed.has(event.seq)).toBe(false)
    }
  })
})

describe('G2 projection state rows (probe: SessionData.getStates)', () => {
  it('state rows over a rewound log report the watermark', async () => {
    const session = buildTurnedSession()
    applyRewind(session, firstUserSeq(session))

    const ctx = newDataContext()
    new SessionProjectionRegistry(ctx)
    await applySessionStats(ctx)
    // Rebuild from the log so the registry folds a fresh cell (as a resume
    // or persisted-cache restore would). A seeded rebuild appends its own
    // `session/end-seed` marker, so the watermark is measured on the rebuilt
    // log.
    const rebuilt = newSession(session.id, session.snapshotEvents(), undefined, undefined, undefined, ctx.sessionData)
    const states = rebuilt.readonlyView().getStates()
    const meta = states.meta.sessionStats
    expect(states.states.sessionStats).toBeDefined()
    expect(meta?.stateVersion).toBeGreaterThanOrEqual(0)
    expect(meta?.seq).toBe(rebuilt.snapshotEvents().length - 1)
    // The state is plain JSON per the unit contract.
    expect(() => JSON.stringify(states)).not.toThrow()
  })
})

describe('G3 token-meter usage anchor (probe: baseline behavior around rewind)', () => {
  it('baseline stays usage around a rewind (the user/message marker leaves the anchor intact)', () => {
    const session = buildUsageSession()
    const meter = newMeter()

    expect(meter.measure(session).baseline.kind).toBe('usage')

    applyRewind(session, firstUserSeq(session))
    // The marker is a `user/message`, not an `assistant/message` without
    // usage — so the meter's baseline anchor is NOT reset to a heuristic
    // estimate. It stays 'usage' across the rewind, and the next real
    // usage-carrying turn keeps it there.
    expect(meter.measure(session).baseline.kind).toBe('usage')

    appendUsageTurn(session, 3, 3000, 1200)
    expect(meter.measure(session).baseline.kind).toBe('usage')
  })
})

describe('G4 token-meter projections (probe: registry fold over a rewound log)', () => {
  it('folds the marker log and does not roll the figures back to the cut surface', async () => {
    const session = buildUsageSession()
    const markerSeq = applyRewind(session, firstUserSeq(session))
    const events = session.snapshotEvents()

    // Fold the log WITH the marker and the same log WITHOUT it (the marker is
    // appended last), as a resume would from the durable log.
    const ctx = newDataContext()
    new SessionProjectionRegistry(ctx)
    await ctx.plugin(TokenMeter)
    const rebuilt = (log: readonly SessionEvent[]): Session =>
      newSession(session.id, log, undefined, undefined, undefined, ctx.sessionData)
    const after = ctx.sessionProjections.snapshot(rebuilt(events))
    const before = ctx.sessionProjections.snapshot(rebuilt(events.slice(0, markerSeq)))

    // Every registered unit folds a marker-bearing log and publishes a legal view.
    for (const key of ['contextBreakdown', 'contextPressure', 'tokenUsage'] as const) {
      expect(after.values[key]).toBeDefined()
    }
    expect(() => JSON.stringify(rebuilt(events).readonlyView().getStates())).not.toThrow()

    // Recorded behavior: a surface `replace` with no adjacent compaction claim
    // folds at zero delta, so none of the three figures shrinks when the rewind
    // shadows the messages it withdrew. The breakdown joined this protocol in
    // 0.2.1-alpha.3 (stateVersion 6); the pressure unit has always folded so.
    expect(after.values.contextBreakdown).toEqual(before.values.contextBreakdown)
    expect(after.values.contextPressure).toEqual(before.values.contextPressure)
    expect(after.values.tokenUsage).toEqual(before.values.tokenUsage)
  })
})
