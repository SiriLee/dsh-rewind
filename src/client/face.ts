/**
 * The page-level client face exposed as `ctx.dshRewind`: the command and button
 * takeover services.
 *
 * @module dsh-rewind/client/face
 */

import type { RewindCommands } from './command-takeover.ts'
import type { RewindButtons } from './button-face.ts'

/** The `ctx.dshRewind` service face (client half only). */
export interface RewindFace {
  /** The client command face: `/rewind` and `/undo`. */
  readonly commands: RewindCommands
  /** The row-action button face: hide the trigger, open the engine panel. */
  readonly buttons: RewindButtons
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The page-level command- and button-face takeover services (client half only). */
    dshRewind: RewindFace
  }
}
