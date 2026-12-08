import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { resolveLiveTarget } from '../src/rewind.ts'

const append = (seq: number): SessionEvent =>
  ({ seq, type: 'user/message', surfaceOp: 'append' }) as unknown as SessionEvent

const replace = (seq: number, startSeq: number, endSeq: number): SessionEvent =>
  ({ seq, type: 'user/message', surfaceOp: { op: 'replace', startSeq, endSeq } }) as unknown as SessionEvent

describe('resolveLiveTarget', () => {
  it('resolves an edited prompt row to its live carrier', () => {
    const events = [append(0), append(1), replace(2, 1, 1)]
    expect(resolveLiveTarget(events, 1)).toEqual({ nodes: [0, 2], seq: 2 })
  })

  it('keeps a live seq untouched', () => {
    const events = [append(0), append(1)]
    expect(resolveLiveTarget(events, 0)).toEqual({ nodes: [0, 1], seq: 0 })
  })

  it('follows a chain and reports a vanished row', () => {
    const events = [append(0), replace(1, 0, 0), replace(2, 1, 1)]
    expect(resolveLiveTarget(events, 0).seq).toBe(2)
    expect(resolveLiveTarget(events, 9).seq).toBeUndefined()
  })

  it('treats replace as an index range, not a numeric one', () => {
    // The edit at 76 replaced 59, so 76 sits in 59's slot (index 0) while 71
    // sits at index 1: replace(77, 76, 71) is valid even though 76 > 71.
    const events = [append(59), append(71), replace(76, 59, 59), replace(77, 76, 71)]
    expect(resolveLiveTarget(events, 59)).toEqual({ nodes: [77], seq: 77 })
  })
})
