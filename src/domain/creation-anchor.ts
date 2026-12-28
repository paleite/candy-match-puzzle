import type { Board, SwapDescriptor } from './core'
import { canBecomeCreationAnchor } from './eligibility'
import { type MtRandomState, shuffleMt } from './random'
import type { MatchGroup } from './specials'

export type AnchorSelection = Readonly<{ index: number | undefined; rng: MtRandomState }>

/**
 * Flash ItemFactory.getPowerupCoord: scan matched cells in Flash's vertical-then-
 * horizontal order for an eligible swapped coordinate; otherwise shuffle all
 * matched cells with the explicit ItemFactory MT stream and take the first
 * eligible cell. The shuffle consumes randomness even when no cell is eligible.
 */
export function chooseCreationAnchor(
  pattern: Pick<MatchGroup, 'orderedCells'>,
  board: Board,
  overlay: readonly number[],
  lastSwap: SwapDescriptor | null,
  reserved: ReadonlySet<number>,
  rng: MtRandomState,
): AnchorSelection {
  const eligible = (index: number): boolean => !reserved.has(index) && canBecomeCreationAnchor(board[index], overlay[index] ?? 0)
  if (lastSwap) {
    const swapped = new Set([lastSwap.from.index, lastSwap.to.index])
    for (const cell of pattern.orderedCells) {
      if (swapped.has(cell) && eligible(cell)) return { index: cell, rng }
    }
  }
  const [shuffled, nextRng] = shuffleMt(pattern.orderedCells, rng)
  for (const cell of shuffled) {
    if (eligible(cell)) return { index: cell, rng: nextRng }
  }
  return { index: undefined, rng: nextRng }
}
