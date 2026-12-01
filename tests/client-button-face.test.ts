/**
 * @vitest-environment jsdom
 *
 * Button-face lifecycle probes: the takeover gate, its refusal reasons, the
 * release/unload paths, and the panel entry being independent of the gate.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createButtonFace,
  type ButtonFace,
  type ButtonFaceOptions,
  type RewindOpenInput,
} from '../src/client/button-face.ts'

let faces: ButtonFace[] = []

afterEach(() => {
  for (const face of faces.splice(0)) face.dispose()
})

/** A face over controllable policy/claim reads and spy callbacks. */
function makeFace(overrides: Partial<ButtonFaceOptions> = {}) {
  const setButtonTaken = vi.fn()
  const closePopover = vi.fn()
  const open = vi.fn(() => true)
  const available = vi.fn(() => true)
  let owner: 'auto' | 'self' = 'auto'
  let fullClaimed = false
  const face = createButtonFace({
    open,
    available,
    readOwner: () => owner,
    isFullClaimed: () => fullClaimed,
    setButtonTaken,
    closePopover,
    ...overrides,
  })
  faces.push(face)
  return {
    face,
    setButtonTaken,
    closePopover,
    open,
    available,
    setOwner(next: 'auto' | 'self') { owner = next },
    setFullClaimed(next: boolean) { fullClaimed = next },
  }
}

const input: RewindOpenInput = { sessionId: 's1', seq: 5, anchor: document.createElement('button') }

describe('button-face takeover', () => {
  it('hides the trigger once and restores it through the permission', () => {
    const { face, setButtonTaken, closePopover } = makeFace()
    const permission = face.service.takeover()
    expect(permission).not.toBeNull()
    expect(setButtonTaken).toHaveBeenCalledWith(true)
    expect(closePopover).toHaveBeenCalledTimes(1)

    expect(face.service.takeover()).toBeNull()
    permission!.dispose()
    expect(setButtonTaken).toHaveBeenLastCalledWith(false)

    permission!.dispose()
    expect(setButtonTaken).toHaveBeenCalledTimes(2)
  })

  it('refuses under uiOwner self and does not touch the gate', () => {
    const { face, setButtonTaken, setOwner } = makeFace()
    setOwner('self')
    expect(face.service.takeover()).toBeNull()
    expect(setButtonTaken).not.toHaveBeenCalled()
  })

  it('refuses while the full action claim is present', () => {
    const { face, setButtonTaken, setFullClaimed } = makeFace()
    setFullClaimed(true)
    expect(face.service.takeover()).toBeNull()
    expect(setButtonTaken).not.toHaveBeenCalled()
  })

  it('invalidates a held permission when the engine unloads', () => {
    const { face, setButtonTaken } = makeFace()
    const permission = face.service.takeover()!
    face.dispose()
    permission.dispose()
    expect(setButtonTaken).toHaveBeenLastCalledWith(false)
    expect(setButtonTaken).toHaveBeenCalledTimes(2)

    expect(face.service.takeover()).toBeNull()
    expect(face.service.open(input)).toBe(false)
    expect(face.service.available('s1')).toBe(false)
  })

  it('opens the panel without a takeover', () => {
    const { face, open } = makeFace()
    expect(face.service.open(input)).toBe(true)
    expect(open).toHaveBeenCalledWith(input)
    expect(face.service.available('s1')).toBe(true)
  })
})
