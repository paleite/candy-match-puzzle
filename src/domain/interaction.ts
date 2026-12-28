import type { Game, SwapDescriptor } from './core'
import { isSelectableOccupant, isTemporaryWrapped } from './eligibility'
import { objectivesComplete, objectiveState } from './scoring'
import { eligibleGroups } from './specials'

export type OccupantReference = Readonly<{ index: number; id: number }>
export type SwapCommand = Readonly<{ first: OccupantReference; second: OccupantReference }>

export function createSwapDescriptor(command: SwapCommand, failed = false): SwapDescriptor {
  const firstRow = Math.floor(command.first.index / 8)
  const secondRow = Math.floor(command.second.index / 8)
  const from = { index: command.first.index, occupantId: failed ? command.second.id : command.first.id, x: command.first.index % 8, y: firstRow }
  const to = { index: command.second.index, occupantId: failed ? command.first.id : command.second.id, x: command.second.index % 8, y: secondRow }
  return { from, to, axis: firstRow === secondRow ? 'horizontal' : 'vertical', failed }
}

/** A stable, adjacent, identity-matching swap attempt that was undone without a match. */
export function isFailedSwapAttempt(game: Game, inFlight: ReadonlySet<number>, command: SwapCommand, size: number): boolean {
  if (game.status !== 'playing' || game.moves <= 0 || objectivesComplete(objectiveState(game))) return false
  const { first, second } = command
  if (first.index === second.index) return false
  if (Math.abs(first.index % size - second.index % size) + Math.abs(Math.floor(first.index / size) - Math.floor(second.index / size)) !== 1) return false
  return isSelectableOccupant(game, first.index, first.id, inFlight) && isSelectableOccupant(game, second.index, second.id, inFlight)
}

/** Validate against current logical occupancy, never against a rendered snapshot. */
export function validateCommand(game: Game, inFlightIds: ReadonlySet<number>, command: SwapCommand, size: number): boolean {
  if (game.status !== 'playing' || game.moves <= 0 || objectivesComplete(objectiveState(game))) return false
  const { first, second } = command
  for (const reference of [first, second]) {
    if (!isSelectableOccupant(game, reference.index, reference.id, inFlightIds)) return false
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
    if (!partner.special && !partner.licorice && !isTemporaryWrapped(partner)) return true
  }
  // Fish activates by swapping with an adjacent ordinary candy, even
  // when the swap does not create a match.
  if (left.special === 'fish' || right.special === 'fish') {
    const partner = left.special === 'fish' ? right : left
    if (!partner.special && !partner.licorice && !isTemporaryWrapped(partner)) return true
  }
  const candidate = [...game.board]
  candidate[first.index] = right
  candidate[second.index] = left
  return eligibleGroups(candidate, inFlightIds, size).some(group => group.cells.includes(first.index) || group.cells.includes(second.index))
}
