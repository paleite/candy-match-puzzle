import { type Game, isCandy } from '../domain/core'
import { canParticipateInColorMatch } from '../domain/eligibility'
import { geometryOfTopology } from '../domain/geometry'
import { type SwapCommand, validateCommand } from '../domain/interaction'
import { groups } from '../domain/specials'

const NO_IN_FLIGHT: ReadonlySet<number> = new Set()

function createsMatchAfterSwap(game: Game, first: number, second: number): boolean {
  const { rows, columns } = geometryOfTopology(game.level.topology)
  const left = game.board[first]
  const right = game.board[second]
  if (!left || !right) return false
  const colorAt = (index: number): string | undefined => {
    if (index === first) return isCandy(right) && canParticipateInColorMatch(right) ? right.color : undefined
    if (index === second) return isCandy(left) && canParticipateInColorMatch(left) ? left.color : undefined
    const occupant = game.board[index]
    return isCandy(occupant) && canParticipateInColorMatch(occupant) ? occupant.color : undefined
  }
  const hasMatchShape = (cell: number, color: string): boolean => {
    const row = Math.floor(cell / columns)
    const column = cell % columns
    let horizontal = 1
    for (let x = column - 1; x >= 0 && colorAt(row * columns + x) === color; x--) horizontal++
    for (let x = column + 1; x < columns && colorAt(row * columns + x) === color; x++) horizontal++
    if (horizontal >= 3) return true
    let vertical = 1
    for (let y = row - 1; y >= 0 && colorAt(y * columns + column) === color; y--) vertical++
    for (let y = row + 1; y < rows && colorAt(y * columns + column) === color; y++) vertical++
    if (vertical >= 3) return true
    for (let top = Math.max(0, row - 1); top <= Math.min(rows - 2, row); top++) {
      for (let leftColumn = Math.max(0, column - 1); leftColumn <= Math.min(columns - 2, column); leftColumn++) {
        const block = [top * columns + leftColumn, top * columns + leftColumn + 1, (top + 1) * columns + leftColumn, (top + 1) * columns + leftColumn + 1]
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
  const { rows, columns } = geometryOfTopology(game.level.topology)
  const commands: SwapCommand[] = []
  const settledBoard = groups(game.board, columns, rows).length === 0
  for (let index = 0; index < game.board.length; index++) {
    const occupant = game.board[index]
    if (!occupant || (game.overlay[index] ?? 0) > 0) continue
    const column = index % columns
    const neighbors: number[] = []
    if (column + 1 < columns) neighbors.push(index + 1)
    if (index + columns < game.board.length) neighbors.push(index + columns)
    for (const neighbor of neighbors) {
      const other = game.board[neighbor]
      if (!other || (game.overlay[neighbor] ?? 0) > 0) continue
      const occupantSpecial = isCandy(occupant) ? occupant.special : undefined
      const otherSpecial = isCandy(other) ? other.special : undefined
      const specialInteraction = (occupantSpecial !== undefined && otherSpecial !== undefined)
        || occupantSpecial === 'bomb' || otherSpecial === 'bomb'
        || occupantSpecial === 'fish' || otherSpecial === 'fish'
      if (settledBoard && !specialInteraction && !createsMatchAfterSwap(game, index, neighbor)) continue
      const forward: SwapCommand = {
        first: { index, id: occupant.id },
        second: { index: neighbor, id: other.id },
      }
      // validateCommand is symmetric over the swapped pair (combination origin may differ), so
      // one authoritative validation per undirected pair covers both directed commands.
      if (!validateCommand(game, NO_IN_FLIGHT, forward, columns, rows)) continue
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
