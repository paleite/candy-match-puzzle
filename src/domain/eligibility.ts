import type { Candy, Game } from './core'

/** Occupants currently in transport or awaiting the transport phase. */
export function inFlightIds(moving: ReadonlySet<number>, settling: ReadonlySet<number>): ReadonlySet<number> {
  if (!settling.size) return moving
  return new Set([...moving, ...settling])
}

export function isInFlight(moving: ReadonlySet<number>, settling: ReadonlySet<number>, occupantId: number): boolean {
  return moving.has(occupantId) || settling.has(occupantId)
}

export function isTemporaryWrapped(occupant: Candy | null | undefined): boolean {
  return !!occupant && 'temporary' in occupant && occupant.temporary?.kind === 'wrapped'
}

/**
 * Eligibility to participate in a color match. Wrapped, striped, fish and
 * temporary wrapped occupants contribute their color; licorice and Color Bomb
 * do not. Pending/removal state is represented by absent board occupants or
 * transport exclusion, not by mutating this predicate.
 */
export function canParticipateInColorMatch(occupant: Candy | null | undefined): boolean {
  if (!occupant) return false
  if (occupant.licorice) return false
  if (occupant.special === 'bomb') return false
  return true
}

/** Eligibility to become a newly created special: ordinary, unlocked, non-special candy only. */
export function canBecomeCreationAnchor(occupant: Candy | null | undefined, overlayLayers = 0): boolean {
  if (!occupant || overlayLayers > 0) return false
  if (occupant.special) return false
  if (occupant.licorice) return false
  if (isTemporaryWrapped(occupant)) return false
  return true
}

/** Eligibility to be selected for a swap. Match/combination rules still validate the resulting move. */
export function canBeSwapped(occupant: Candy | null | undefined, overlayLayers = 0): boolean {
  return !!occupant && overlayLayers === 0
}

/** Eligibility to be removed by an ordinary effect. Temporary wrapped is pending its own explosion. */
export function canBeRemovedByEffect(occupant: Candy | null | undefined): boolean {
  return !!occupant && !isTemporaryWrapped(occupant)
}

/** Eligibility to activate a destruction effect when hit. */
export function canActivateDestructionEffect(occupant: Candy | null | undefined): occupant is Candy & { special: NonNullable<Candy['special']> } {
  return !!occupant && !!occupant.special && !isTemporaryWrapped(occupant)
}

/** An occupant is directly selectable only when settled, unlocked and present at the expected identity. */
export function isSelectableOccupant(game: Game, index: number, id: number, inFlight: ReadonlySet<number>): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= game.board.length) return false
  const occupant = game.board[index]
  return !!occupant && occupant.id === id && canBeSwapped(occupant, game.overlay[index] ?? 0) && !inFlight.has(id)
}
