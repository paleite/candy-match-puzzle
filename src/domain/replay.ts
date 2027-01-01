import type { BoosterCommand } from './boosters'
import type { SwapCommand } from './interaction'

/** One accepted human turn in the order it was applied to the game. */
export type ReplayMove =
  | Readonly<{ kind: 'swap'; command: SwapCommand }>
  | Readonly<{ kind: 'booster'; command: BoosterCommand }>
