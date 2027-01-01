import { type Game,size } from './core'
import { type SwapCommand, validateCommand } from './interaction'

/**
 * Visible settled state needed to decide command legality. Hidden fields such
 * as seed, itemRng, nextId, result and shuffle count are structurally absent.
 */
export type LegalCommandState = Pick<Game,
  'board' | 'level' | 'jelly' | 'frosting' | 'overlay' | 'moves' | 'remaining' | 'status'>

const NO_IN_FLIGHT: ReadonlySet<number> = new Set()

/** Deterministic command order used for ties and enumeration stability. */
export function compareCommands(left: SwapCommand, right: SwapCommand): number {
  return left.first.index - right.first.index || left.second.index - right.second.index
}

type LegalPair = Readonly<{ canonical: SwapCommand; reverse: SwapCommand }>

/**
 * Enumerate every legal adjacent pair once, in row-major order (right then
 * down), yielding canonical (lower-index-first) and reverse directional
 * commands. Legality itself is direction-symmetric, but combination origins
 * are not: the second command cell is the combination destination anchor.
 */
function* legalPairs(state: LegalCommandState, inFlightIds: ReadonlySet<number>): Generator<LegalPair> {
  const board = state.board
  // validateCommand reads only the visible fields above; it never touches RNG,
  // attempt, or identity-allocation state. Keep that cast confined here.
  const game = state as Game
  for (let index = 0; index < board.length; index++) {
    const first = board[index]
    if (!first) continue
    const column = index % size
    const neighbors = [column + 1 < size ? index + 1 : -1, index + size < board.length ? index + size : -1]
    for (const neighbor of neighbors) {
      if (neighbor < 0) continue
      const second = board[neighbor]
      if (!second) continue
      const canonical: SwapCommand = {
        first: { index, id: first.id },
        second: { index: neighbor, id: second.id },
      }
      if (!validateCommand(game, inFlightIds, canonical, size)) continue
      yield {
        canonical,
        reverse: {
          first: { index: neighbor, id: second.id },
          second: { index, id: first.id },
        },
      }
    }
  }
}

/** All legal directional commands (both orderings per adjacent pair). */
export function* legalCommands(
  state: LegalCommandState,
  inFlightIds: ReadonlySet<number> = NO_IN_FLIGHT,
): Generator<SwapCommand> {
  for (const pair of legalPairs(state, inFlightIds)) {
    yield pair.canonical
    yield pair.reverse
  }
}

/** First legal command in canonical scan order; early-exits without scanning further pairs. */
export function findLegalCommand(
  state: LegalCommandState,
  inFlightIds: ReadonlySet<number> = NO_IN_FLIGHT,
): SwapCommand | undefined {
  for (const pair of legalPairs(state, inFlightIds)) return pair.canonical
  return undefined
}

/** Existence check with early exit on the first legal adjacent pair. */
export function hasLegalCommand(
  state: LegalCommandState,
  inFlightIds: ReadonlySet<number> = NO_IN_FLIGHT,
): boolean {
  return !legalPairs(state, inFlightIds).next().done
}
