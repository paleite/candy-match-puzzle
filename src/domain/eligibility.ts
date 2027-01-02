import { type Board, type BoardOccupant, type Candy, type Game, isCandy, isIngredient } from './core'
import { isFeatureHardBlocked, isFeatureHeld, isFeatureMarmaladeBlocked } from './feature-state'

/** Occupants currently in transport or awaiting the transport phase. */
export function inFlightIds(moving: ReadonlySet<number>, settling: ReadonlySet<number>): ReadonlySet<number> {
  if (!settling.size) return moving
  return new Set([...moving, ...settling])
}

export function isInFlight(moving: ReadonlySet<number>, settling: ReadonlySet<number>, occupantId: number): boolean {
  return moving.has(occupantId) || settling.has(occupantId)
}

export function isTemporaryWrapped(occupant: BoardOccupant | null | undefined): occupant is Candy & { temporary: NonNullable<Candy['temporary']> } {
  return isCandy(occupant) && occupant.temporary?.kind === 'wrapped'
}

/**
 * Eligibility to participate in a color match. Wrapped, striped, fish and
 * temporary wrapped occupants contribute their color; licorice, Color Bomb
 * and ingredients do not. Pending/removal state is represented by absent board
 * occupants or transport exclusion, not by mutating this predicate.
 */
export function canParticipateInColorMatch(occupant: BoardOccupant | null | undefined): boolean {
  if (!occupant || !isCandy(occupant)) return false
  if (occupant.licorice) return false
  if (occupant.special === 'bomb') return false
  return true
}

/** Eligibility to become a newly created special: ordinary, unlocked, non-special candy only. */
export function canBecomeCreationAnchor(occupant: BoardOccupant | null | undefined, overlayLayers = 0): boolean {
  if (!occupant || !isCandy(occupant) || overlayLayers > 0) return false
  if (occupant.special) return false
  if (occupant.licorice) return false
  if (isTemporaryWrapped(occupant)) return false
  return true
}

/** Eligibility to be selected for a swap. Match/combination rules still validate the resulting move. */
export function canBeSwapped(occupant: BoardOccupant | null | undefined, overlayLayers = 0): boolean {
  return !!occupant && isCandy(occupant) && overlayLayers === 0
}

/** Eligibility to be removed by an ordinary effect. Temporary wrapped is pending its own explosion; ingredients are immune. */
export function canBeRemovedByEffect(occupant: BoardOccupant | null | undefined): boolean {
  return !!occupant && isCandy(occupant) && !isTemporaryWrapped(occupant)
}

/** Eligibility to activate a destruction effect when hit. */
export function canActivateDestructionEffect(occupant: BoardOccupant | null | undefined): occupant is Candy & { special: NonNullable<Candy['special']> } {
  return isCandy(occupant) && !!occupant.special && !isTemporaryWrapped(occupant)
}

/** Whether a cell's candy currently participates in color matching. */
export function isMatchableCell(game: Game, index: number): boolean {
  if (isFeatureHeld(game.features, index)) return false
  if (isFeatureMarmaladeBlocked(game.features, index)) return false
  return game.board[index] !== null
}

/** Mask out occupants that cannot participate in matching due to locks/overlays. */
export function matchableBoard(game: Game, board: Board = game.board): Board {
  return board.map((occupant, index) => occupant && isMatchableCell(game, index) ? occupant : null)
}

/** An occupant is directly selectable only when settled, unlocked and present at the expected identity. */
export function isSelectableOccupant(game: Game, index: number, id: number, inFlight: ReadonlySet<number>): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= game.board.length) return false
  const occupant = game.board[index]
  if (!occupant || isIngredient(occupant)) return false
  if (isFeatureHardBlocked(game.features, index) || isFeatureHeld(game.features, index) || isFeatureMarmaladeBlocked(game.features, index)) return false
  return occupant.id === id && canBeSwapped(occupant, game.overlay[index] ?? 0) && !inFlight.has(occupant.id)
}
