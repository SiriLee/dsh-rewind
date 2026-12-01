/**
 * The client button face: a third-party UI owns the row action's trigger while
 * the engine keeps the panel and the rewind flow.
 *
 * `takeover()` hides the engine's inline action (and closes an open panel); the
 * claimant renders its own button and calls `open()` to run the engine's panel
 * for one target. `takeover()` is optional: `open()` without it adds a trigger
 * while the native button stays. The full `data-dsh-rewind-claim` takeover
 * outranks this face and keeps its own semantics.
 *
 * @module dsh-rewind/client/button-face
 */

import type { UiOwner } from './claim.ts'
import { rewindLog } from './log.ts'

/** One target the engine panel can be opened for. */
export interface RewindOpenInput {
  /** Session rendering the target message. */
  readonly sessionId: string
  /** Durable log seq of the target user message. */
  readonly seq: number
  /** The caller's trigger; the panel is positioned against it. */
  readonly anchor: HTMLElement
  /** Target text for the panel's preview line; the engine falls back to the withdrawal text. */
  readonly text?: string
  /** Preferred side of the anchor; defaults to below. */
  readonly placement?: 'above' | 'below'
}

/** The handle a successful button takeover returns. */
export interface ButtonTakeoverPermission {
  /** Restore the engine's inline action; idempotent and inert after unload. */
  dispose(): void
}

/** The button-face service exposed as `ctx.dshRewind.buttons`. */
export interface RewindButtons {
  /**
   * Hide the engine's inline rewind action and return the restore handle.
   * @returns the permission, or `null` when refused (native owner, a full
   *   claim, another button claimant, or an unloaded client half).
   */
  takeover(): ButtonTakeoverPermission | null
  /**
   * Open the engine's rewind panel for one target.
   * @returns whether the panel opened; a false result means no session, an
   *   inert session, or an unusable anchor.
   */
  open(input: RewindOpenInput): boolean
  /** Whether the session may offer a rewind at all (bound, not a subagent). */
  available(sessionId: string): boolean
}

/** Why a takeover was refused; diagnostic only, never part of the API. */
type TakeoverRefusal = 'native-owner' | 'full-claim' | 'already-taken' | 'unloaded'

/** Log one refused takeover. Callers branch on `null`, not on this reason. */
function logRefusal(reason: TakeoverRefusal): void {
  rewindLog.warn('button', `the button takeover was not granted: ${reason}`)
}

/** Inputs the face needs from the client plugin. */
export interface ButtonFaceOptions {
  /** Open the engine panel; the engine-side callback owns target validation. */
  open(input: RewindOpenInput): boolean
  /** Whether the session may offer a rewind. */
  available(sessionId: string): boolean
  /** Read the live `uiOwner` setting (checked only when a takeover is requested). */
  readOwner(): UiOwner
  /** Whether the full action claim currently owns the interface. */
  isFullClaimed(): boolean
  /** Publish the button-takeover render gate. */
  setButtonTaken(taken: boolean): void
  /** Close the engine's open panel while the native trigger yields. */
  closePopover(): void
}

/** The engine-owned face plus the teardown the client fiber runs on unload. */
export interface ButtonFace {
  readonly service: RewindButtons
  dispose(): void
}

/**
 * Build the button-face service.
 *
 * The face is a thin lifecycle over the render gate: `takeover()` sets the
 * flag, `dispose()` clears it, and an engine unload invalidates both. `open()`
 * is independent so a plugin can add a trigger without replacing the native
 * button.
 * @param options - open/available callbacks, the owner policy, the full-claim
 *   read, the render gate and the panel closer.
 * @returns the exposed service and its unload hook.
 */
export function createButtonFace(options: ButtonFaceOptions): ButtonFace {
  let taken = false
  let disposed = false

  const service: RewindButtons = {
    takeover(): ButtonTakeoverPermission | null {
      if (disposed) {
        logRefusal('unloaded')
        return null
      }
      if (options.readOwner() === 'self') {
        logRefusal('native-owner')
        return null
      }
      if (options.isFullClaimed()) {
        logRefusal('full-claim')
        return null
      }
      if (taken) {
        logRefusal('already-taken')
        return null
      }
      taken = true
      options.setButtonTaken(true)
      options.closePopover()
      let released = false
      return {
        dispose: () => {
          if (released) return
          released = true
          if (disposed || !taken) return
          taken = false
          options.setButtonTaken(false)
        },
      }
    },
    open(input: RewindOpenInput): boolean {
      if (disposed) return false
      return options.open(input)
    },
    available(sessionId: string): boolean {
      return !disposed && options.available(sessionId)
    },
  }

  return {
    service,
    dispose(): void {
      if (disposed) return
      disposed = true
      if (taken) {
        taken = false
        options.setButtonTaken(false)
      }
    },
  }
}
