import type { Game } from './core'

/** Occupants currently in transport or awaiting the transport phase. */
export function inFlightIds(moving: ReadonlySet<number>, settling: ReadonlySet<number>): ReadonlySet<number> {
  if (!settling.size) return moving
  return new Set([...moving, ...settling])
}

export function isInFlight(moving: ReadonlySet<number>, settling: ReadonlySet<number>, occupantId: number): boolean {
  return moving.has(occupantId) || settling.has(occupantId)
}

/** An occupant is directly selectable only when it is settled, unlocked and not armed. */
export function isSelectableOccupant(game: Game, index: number, id: number, inFlight: ReadonlySet<number>): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= game.board.length) return false
  const occupant = game.board[index]
  return !!occupant && occupant.id === id && !occupant.armed && !game.overlay[index] && !inFlight.has(id)
}
