import type { Board } from './core'
import { canParticipateInColorMatch } from './eligibility'
import { expandRule4Bounds, type Rule4Bounds } from './rule4-bounds'
import type { MatchGroup } from './specials'

type Coord = readonly [x: number, y: number]

export type MatchGateContext = Readonly<{
  board?: Board
  claimed?: ReadonlySet<number>
  /** Bounds already expanded by native record construction (sub_31ba430). */
  expanded?: boolean
}>

function gateIndices(coords: readonly Coord[], columns: number, rows: number): number[] {
  const unique = new Set<number>()
  for (const [x, y] of coords) {
    if (x < 0 || y < 0 || x >= columns || y >= rows) continue
    unique.add(y * columns + x)
  }
  // Native record vectors are ordered sets by (x ascending, y ascending).
  return [...unique].sort((first, second) =>
    (first % columns) - (second % columns) || Math.floor(first / columns) - Math.floor(second / columns),
  )
}

function crossCells(pattern: MatchGroup): Coord[] {
  const coords: Coord[] = []
  if (pattern.north < pattern.south) {
    for (let y = pattern.north; y <= pattern.south; y++) coords.push([pattern.x, y])
  }
  if (pattern.west < pattern.east) {
    for (let x = pattern.west; x <= pattern.east; x++) coords.push([x, pattern.y])
  }
  return coords
}

function horizontalRule4Cells(west: number, east: number, north: number, south: number): Coord[] {
  const coords: Coord[] = [
    [west, north],
    [west, south],
    [east, north],
    [east, south],
  ]
  const dx = east - west
  if (dx === 3) {
    coords.push([west + 1, north], [west + 1, north + 1], [west + 2, north], [west + 2, north + 1])
  } else if (dx === 4) {
    coords.push([west + 1, north], [west + 1, north + 1], [west + 2, north + 1])
  }
  return coords
}

function verticalRule4Cells(west: number, east: number, north: number, south: number): Coord[] {
  const coords: Coord[] = [
    [west, north],
    [west, south],
    [east, north],
    [east, south],
  ]
  const dy = south - north
  if (dy === 3) {
    coords.push([west, north + 1], [west + 1, north + 1], [west, north + 2], [west + 1, north + 2])
  } else if (dy === 4) {
    coords.push([west, north + 1], [west + 1, north + 1], [west + 1, north + 2])
  }
  return coords
}

function cellValidator(
  pattern: MatchGroup,
  board: Board | undefined,
): (cell: number) => boolean {
  if (!board) {
    const cells = new Set(pattern.cells)
    return cell => cells.has(cell)
  }
  const anchor = pattern.cells.find(cell => board[cell])
  const color = anchor === undefined ? undefined : board[anchor]?.color
  if (color === undefined) return () => false
  return (cell) => {
    const occupant = board[cell]
    return !!occupant && 'color' in occupant && occupant.color === color && canParticipateInColorMatch(occupant)
  }
}

function invalidCellCount(bounds: Rule4Bounds, columns: number, validCell: (cell: number) => boolean): number {
  let count = 0
  for (let y = bounds.north; y <= bounds.south; y++) {
    for (let x = bounds.west; x <= bounds.east; x++) {
      if (!validCell(y * columns + x)) count += 1
    }
  }
  return count
}

function expansionRule4Cells(
  bounds: Rule4Bounds,
  validCell: (cell: number) => boolean,
  columns: number,
  rows: number,
): number[] {
  let seed: number[] | undefined
  for (let x = bounds.west; x < bounds.east; x++) {
    for (let y = bounds.north; y < bounds.south; y++) {
      const block = [y * columns + x, y * columns + x + 1, (y + 1) * columns + x, (y + 1) * columns + x + 1]
      if (block.every(validCell)) {
        seed = block
        break
      }
    }
  }
  if (!seed) return []
  const included = new Set(seed)
  for (let pass = 0; pass < 2; pass++) {
    const added = new Set<number>()
    for (const cell of included) {
      const x = cell % columns
      const y = Math.floor(cell / columns)
      for (const [nextX, nextY] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nextX < bounds.west || nextX > bounds.east || nextY < bounds.north || nextY > bounds.south) continue
        const next = nextY * columns + nextX
        if (validCell(next) && !included.has(next)) added.add(next)
      }
    }
    if (!added.size) break
    for (const cell of added) included.add(cell)
  }
  return gateIndices([...included].map(cell => [cell % columns, Math.floor(cell / columns)]), columns, rows)
}

/**
 * Native matcher record +0x40 geometry span used by the age gate and swap
 * exemption. Non-square and non-8x8 boards supply their actual geometry.
 */
export function matchGateCells(
  pattern: MatchGroup,
  columns: number,
  context: MatchGateContext = {},
  rows = columns,
): readonly number[] {
  if (pattern.pattern !== 'fish') return gateIndices(crossCells(pattern), columns, rows)
  const validCell = cellValidator(pattern, context.board)
  const claimed = context.claimed ?? new Set<number>()
  const validUnclaimed = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= columns || y >= rows) return false
    const cell = y * columns + x
    return validCell(cell) && !claimed.has(cell)
  }
  const initial: Rule4Bounds = { west: pattern.west, north: pattern.north, east: pattern.east, south: pattern.south }
  const bounds = context.expanded ? initial : expandRule4Bounds(initial, columns, validUnclaimed, rows)
  const dx = bounds.east - bounds.west
  const dy = bounds.south - bounds.north
  if ((dx === 3 && dy === 2) || (dx === 4 && dy === 2 && invalidCellCount(bounds, columns, validCell) <= 1)) {
    return gateIndices(horizontalRule4Cells(bounds.west, bounds.east, bounds.north, bounds.south), columns, rows)
  }
  if ((dx === 2 && dy === 3) || (dx === 2 && dy === 4 && invalidCellCount(bounds, columns, validCell) <= 1)) {
    return gateIndices(verticalRule4Cells(bounds.west, bounds.east, bounds.north, bounds.south), columns, rows)
  }
  return expansionRule4Cells(bounds, validCell, columns, rows)
}
