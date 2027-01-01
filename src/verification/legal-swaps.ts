import { type Game, size } from '../domain/core'
import { canParticipateInColorMatch } from '../domain/eligibility'
import { type SwapCommand, validateCommand } from '../domain/interaction'
import { groups } from '../domain/specials'

const NO_IN_FLIGHT: ReadonlySet<number> = new Set()

function createsMatchAfterSwap(game: Game, first: number, second: number): boolean {
  const left = game.board[first]
  const right = game.board[second]
  if (!left || !right) return false
  const colorAt = (index: number): string | undefined => {
    if (index === first) return canParticipateInColorMatch(right) ? right.color : undefined
    if (index === second) return canParticipateInColorMatch(left) ? left.color : undefined
    const occupant = game.board[index]
    return occupant && canParticipateInColorMatch(occupant) ? occupant.color : undefined
  }
  const hasMatchShape = (cell: number, color: string): boolean => {
    const row = Math.floor(cell / size)
    const column = cell % size
    let horizontal = 1
    for (let x = column - 1; x >= 0 && colorAt(row * size + x) === color; x--) horizontal++
    for (let x = column + 1; x < size && colorAt(row * size + x) === color; x++) horizontal++
    if (horizontal >= 3) return true
    let vertical = 1
    for (let y = row - 1; y >= 0 && colorAt(y * size + column) === color; y--) vertical++
    for (let y = row + 1; y < size && colorAt(y * size + column) === color; y++) vertical++
    if (vertical >= 3) return true
    for (let top = Math.max(0, row - 1); top <= Math.min(size - 2, row); top++) {
      for (let leftColumn = Math.max(0, column - 1); leftColumn <= Math.min(size - 2, column); leftColumn++) {
        const block = [top * size + leftColumn, top * size + leftColumn + 1, (top + 1) * size + leftColumn, (top + 1) * size + leftColumn + 1]
        if (block.every(index => colorAt(index) === color)) return true
      }
    }
    return false
  }
  for (const cell of [first, second]) {
    const color = colorAt(cell)
    if (color !== undefined && hasMatchShape(cell, color)) return true
  }
  return false
}

/** Enumerate every adjacent directed swap that the authoritative command validator accepts. */
export function legalSwapCommands(game: Game): SwapCommand[] {
  if (game.status !== 'playing' || game.moves <= 0) return []
  const commands: SwapCommand[] = []
  const settledBoard = groups(game.board, size).length === 0
  for (let index = 0; index < game.board.length; index++) {
    const occupant = game.board[index]
    if (!occupant || (game.overlay[index] ?? 0) > 0) continue
    const column = index % size
    const neighbors: number[] = []
    if (column + 1 < size) neighbors.push(index + 1)
    if (index + size < game.board.length) neighbors.push(index + size)
    for (const neighbor of neighbors) {
      const other = game.board[neighbor]
      if (!other || (game.overlay[neighbor] ?? 0) > 0) continue
      const specialInteraction = (occupant.special !== undefined && other.special !== undefined)
        || occupant.special === 'bomb' || other.special === 'bomb'
        || occupant.special === 'fish' || other.special === 'fish'
      if (settledBoard && !specialInteraction && !createsMatchAfterSwap(game, index, neighbor)) continue
      const forward: SwapCommand = {
        first: { index, id: occupant.id },
        second: { index: neighbor, id: other.id },
      }
      // validateCommand is symmetric over the swapped pair (combination origin may differ), so
      // one authoritative validation per undirected pair covers both directed commands.
      if (!validateCommand(game, NO_IN_FLIGHT, forward, size)) continue
      commands.push(forward)
      commands.push({
        first: { index: neighbor, id: other.id },
        second: { index, id: occupant.id },
      })
    }
  }
  return commands
}

export function hasLegalSwap(game: Game): boolean {
  return legalSwapCommands(game).length > 0
}
