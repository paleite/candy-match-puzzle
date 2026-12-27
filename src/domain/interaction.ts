import type { Game } from './core'
import { objectivesComplete,objectiveState } from './scoring'
import { groups } from './specials'

export type OccupantReference = Readonly<{ index: number; id: number }>
export type SwapCommand = Readonly<{ first: OccupantReference; second: OccupantReference }>

/** Validate against current logical occupancy, never against a rendered snapshot. */
export function validateCommand(game: Game, movingIds: ReadonlySet<number>, command: SwapCommand, size: number): boolean {
  if (game.status !== 'playing' || game.moves <= 0 || objectivesComplete(objectiveState(game))) return false
  const { first, second } = command
  for (const reference of [first, second]) {
    if (!Number.isInteger(reference.index) || reference.index < 0 || reference.index >= game.board.length || game.overlay[reference.index] || game.board[reference.index]?.armed || movingIds.has(reference.id) || game.board[reference.index]?.id !== reference.id) return false
  }
  const left = game.board[first.index]!
  const right = game.board[second.index]!
  if (first.index === second.index) return false
  if (Math.abs(first.index % size - second.index % size) + Math.abs(Math.floor(first.index / size) - Math.floor(second.index / size)) !== 1) return false
  // Two specials always combine. A Color Bomb may be swapped with a normal candy
  // to target its color. Every other special swap must create a match.
  if (left.special && right.special) return true
  if (left.special === 'bomb' || right.special === 'bomb') {
    const partner = left.special === 'bomb' ? right : left
    if (!partner.special && !partner.licorice && !partner.armed) return true
  }
  // Modern Fish activates by swapping with an adjacent ordinary candy, even
  // when the swap does not create a match.
  if (left.special === 'fish' || right.special === 'fish') {
    const partner = left.special === 'fish' ? right : left
    if (!partner.special && !partner.licorice && !partner.armed) return true
  }
  const candidate = game.board.map(occupant => occupant && !movingIds.has(occupant.id) ? occupant : null)
  candidate[first.index] = right
  candidate[second.index] = left
  return groups(candidate, size).some(group => group.cells.includes(first.index) || group.cells.includes(second.index))
}
