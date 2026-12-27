/**
 * Integration tests against a real dsh-session: build a session log, plan a
 * rewind (withdraw semantics: the target AND everything after it), append the
 * empty `user/message` marker with a surface replace, and verify the surface
 * and the derived model messages — the exact mechanism the engine commit uses.
 *
 * The marker is a `user/message` (v2 reserves surface `replace` to a node
 * that cites the shadowed seqs via `sourceEventSeqs`; `assistant/message` can
 * no longer carry them). A `user/message` marker derives to itself, so it
 * stays as a present user turn at the surface tail — it is not projected to
 * `null` the way the old empty `assistant/message` marker was.
 */
import { describe, expect, it } from 'vitest'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import { planRewind } from '../src/rewind.ts'
import { applyRewind, assistantMessage, assertTurnTailOrdering, newSession, textMessage } from './helpers.ts'

/** A session with two user/assistant pairs but no turn brackets. */
function buildSession(): Session {
  const session = newSession(SessionId('rewind-integration'))
  session.append('user/message', textMessage('first question'), { surfaceOp: 'append' })
  session.append('assistant/message', { turn: 0, step: 0, message: assistantMessage('first answer'), stream: [] }, { surfaceOp: 'append' })
  session.append('user/message', textMessage('second question'), { surfaceOp: 'append' })
  session.append('assistant/message', { turn: 1, step: 0, message: assistantMessage('second answer'), stream: [] }, { surfaceOp: 'append' })
  return session
}

/** A session shaped like a real harness session: two bracketed turns. */
function buildTurnedSession(): Session {
  const session = newSession(SessionId('rewind-turned'))
  session.append('turn/start', { turn: 1 })
  session.append('user/message', textMessage('first question'), { surfaceOp: 'append' })
  session.append('assistant/message', { turn: 1, step: 0, message: assistantMessage('first answer'), stream: [] }, { surfaceOp: 'append' })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  session.append('turn/start', { turn: 2 })
  session.append('user/message', textMessage('second question'), { surfaceOp: 'append' })
  session.append('assistant/message', { turn: 2, step: 0, message: assistantMessage('second answer'), stream: [] }, { surfaceOp: 'append' })
  session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
  return session
}

describe('in-place rewind over a real session', () => {
  it('withdraws the target and everything after it; the user/message marker sits at the tail', () => {
    const session = buildSession()
    expect([...session.surface.nodes]).toEqual([0, 1, 2, 3])

    const plan = planRewind(session.snapshotEvents(), session.surface.nodes, 2)
    expect(plan.targetSeq).toBe(2)
    expect(plan.shadowedSeqs).toEqual([2, 3])

    const markerSeq = applyRewind(session, plan.targetSeq)

    // One event replaces the range — no ghost step frame.
    expect(session.snapshotEvents()).toHaveLength(5)
    expect(markerSeq).toBe(4)
    const marker = session.snapshotEvents().find(event => event.seq === markerSeq)!
    expect(marker.type).toBe('user/message')

    // The surface ends at the marker.
    expect([...session.surface.nodes]).toEqual([0, 1, 4])

    // The model context is the pre-rewind messages plus the marker as a
    // present user turn (a `user/message` marker derives to itself).
    const messages = session.deriveMessages()
    expect(messages.length).toBe(3)
    expect((messages[0]!.content[0] as { text: string }).text).toBe('first question')
    expect((messages[1]!.content[0] as { text: string }).text).toBe('first answer')
    expect(messages[2]!.role).toBe('user')
    expect(messages[2]!.content).toEqual([{ type: 'text', text: '(empty message)' }])
  })

  it('regression: a rewind followed by the harness next turn never violates turn-tail ordering', () => {
    const session = buildTurnedSession()
    const plan = planRewind(session.snapshotEvents(), session.surface.nodes, 1)
    const markerSeq = applyRewind(session, plan.targetSeq)
    const marker = session.snapshotEvents().find(event => event.seq === markerSeq)!
    expect(marker.type).toBe('user/message')

    // The harness continues with its next real turn (last turn/start + 1).
    session.append('turn/start', { turn: 3 })
    session.append('step/start', { turn: 3, step: 1 })
    session.append('user/message', textMessage('follow-up after rewind'), { surfaceOp: 'append' })
    session.append('assistant/message', { turn: 3, step: 1, message: assistantMessage('follow-up answer'), stream: [] }, { surfaceOp: 'append' })
    session.append('step/end', { turn: 3, step: 1 })
    session.append('turn/end', { turn: 3, reason: { kind: 'completed' } })

    // The marker is a turn-less user/message, so it never collides with a
    // later turn number — the ordering replay must pass.
    expect(() => assertTurnTailOrdering(session.snapshotEvents())).not.toThrow()

    // The rewind cut holds on the model-visible surface: marker, then the
    // follow-up turn. The marker content is the `(empty message)` placeholder.
    const messages = session.deriveMessages()
    expect(messages.length).toBe(3)
    expect(messages[0]!.content).toEqual([{ type: 'text', text: '(empty message)' }])
    expect((messages[1]!.content[0] as { text: string }).text).toBe('follow-up after rewind')
    expect((messages[2]!.content[0] as { text: string }).text).toBe('follow-up answer')
  })

  it('keeps rewinding after a rewind (rewind can itself be rewound)', () => {
    const session = buildSession()
    const first = planRewind(session.snapshotEvents(), session.surface.nodes, 2)
    applyRewind(session, first.targetSeq)
    expect([...session.surface.nodes]).toEqual([0, 1, 4])

    const second = planRewind(session.snapshotEvents(), session.surface.nodes, 0)
    expect(second.targetSeq).toBe(0)
    expect(second.shadowedSeqs).toEqual([0, 1, 4])
    const markerSeq = applyRewind(session, second.targetSeq)
    expect([...session.surface.nodes]).toEqual([markerSeq])
    const messages = session.deriveMessages()
    expect(messages.length).toBe(1)
    expect(messages[0]!.content).toEqual([{ type: 'text', text: '(empty message)' }])
  })

  it('withdraws the latest message end to end, then re-sends', () => {
    const open = newSession(SessionId('rewind-open'))
    open.append('user/message', textMessage('first question'), { surfaceOp: 'append' })
    open.append('user/message', textMessage('oops, sent by mistake'), { surfaceOp: 'append' })
    expect([...open.surface.nodes]).toEqual([0, 1])

    const withdraw = planRewind(open.snapshotEvents(), open.surface.nodes, 1)
    expect(withdraw.shadowedSeqs).toEqual([1])
    applyRewind(open, withdraw.targetSeq)
    expect([...open.surface.nodes]).toEqual([0, 2])

    open.append('user/message', textMessage('the corrected question'), { surfaceOp: 'append' })
    const messages = open.deriveMessages()
    expect(messages.length).toBe(3)
    expect((messages[0]!.content[0] as { text: string }).text).toBe('first question')
    expect(messages[1]!.content).toEqual([{ type: 'text', text: '(empty message)' }])
    expect((messages[2]!.content[0] as { text: string }).text).toBe('the corrected question')
  })

  it('survives a rewind followed by new user traffic', () => {
    const session = buildSession()
    const plan = planRewind(session.snapshotEvents(), session.surface.nodes, 0)
    const markerSeq = applyRewind(session, plan.targetSeq)
    session.append('user/message', textMessage('follow-up question'), { surfaceOp: 'append' })
    const messages = session.deriveMessages()
    expect(messages.length).toBe(2)
    expect(messages[0]!.content).toEqual([{ type: 'text', text: '(empty message)' }])
    expect((messages[1]!.content[0] as { text: string }).text).toBe('follow-up question')
    // marker at seq 4, follow-up at seq 5.
    expect([...session.surface.nodes]).toEqual([markerSeq, 5])
  })
})
