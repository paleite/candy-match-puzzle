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

function gateIndices(coords: readonly Coord[], size: number): number[] {
  const unique = new Set<number>()
  for (const [x, y] of coords) {
    if (x < 0 || y < 0 || x >= size || y >= size) continue
    unique.add(y * size + x)
  }
  // Native record vectors are ordered sets by (x ascending, y ascending).
  return [...unique].sort((first, second) =>
    (first % size) - (second % size) || Math.floor(first / size) - Math.floor(second / size),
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
    // sub_31bc8a0 4x3 base: two middle columns, top two rows.
    coords.push([west + 1, north], [west + 1, north + 1], [west + 2, north], [west + 2, north + 1])
  } else if (dx === 4) {
    // sub_31bc8a0 5x3 (at most one invalid bbox cell) base.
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
    // sub_31bd134 3x4 base: symmetric to the 4x3 helper.
    coords.push([west, north + 1], [west + 1, north + 1], [west, north + 2], [west + 1, north + 2])
  } else if (dy === 4) {
    // sub_31bd134 3x5 (at most one invalid bbox cell) base.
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
    return !!occupant && occupant.color === color && canParticipateInColorMatch(occupant)
  }
}

function invalidCellCount(bounds: Rule4Bounds, size: number, validCell: (cell: number) => boolean): number {
  let count = 0
  for (let y = bounds.north; y <= bounds.south; y++) {
    for (let x = bounds.west; x <= bounds.east; x++) {
      if (!validCell(y * size + x)) count += 1
    }
  }
  return count
}

/**
 * Native sub_31bdce0 fallback: search the expanded bbox in x-outer/y-inner
 * order, keeping the last x that has a valid 2x2 seed (and its first valid y),
 * then run up to two synchronous four-neighbor expansion passes inside the
 * expanded bbox.
 */
function expansionRule4Cells(
  bounds: Rule4Bounds,
  validCell: (cell: number) => boolean,
  size: number,
): number[] {
  let seed: number[] | undefined
  for (let x = bounds.west; x < bounds.east; x++) {
    for (let y = bounds.north; y < bounds.south; y++) {
      const block = [y * size + x, y * size + x + 1, (y + 1) * size + x, (y + 1) * size + x + 1]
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
      const x = cell % size
      const y = Math.floor(cell / size)
      for (const [nextX, nextY] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nextX < bounds.west || nextX > bounds.east || nextY < bounds.north || nextY > bounds.south) continue
        const next = nextY * size + nextX
        if (validCell(next) && !included.has(next)) added.add(next)
      }
    }
    if (!added.size) break
    for (const cell of added) included.add(cell)
  }
  return gateIndices([...included].map(cell => [cell % size, Math.floor(cell / size)]), size)
}

/**
 * Native matcher record +0x40 geometry span used by the age gate and swap
 * exemption. For straight and T/L records this is the unfiltered bbox cross;
 * for the 2D-square rule (project Fish) it follows the native helper dispatch:
 * canonical 4x3/3x4 and <=1-invalid 5x3/3x5 helper spans, or the 2x2-seed
 * fallback with up to two four-neighbor expansion passes. Native record
 * construction has already expanded the bounds; sub_31bba50 does not call
 * sub_31bbecc again, so native callers pass expanded: true to avoid a second
 * expansion and use the record's final bbox. APK cell-wall checks cannot be
 * represented because the project has no wall-layer data, so they are modeled
 * wall-free.
 */
export function matchGateCells(
  pattern: MatchGroup,
  size: number,
  context: MatchGateContext = {},
): readonly number[] {
  if (pattern.pattern !== 'fish') return gateIndices(crossCells(pattern), size)
  const validCell = cellValidator(pattern, context.board)
  const claimed = context.claimed ?? new Set<number>()
  const validUnclaimed = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false
    const cell = y * size + x
    return validCell(cell) && !claimed.has(cell)
  }
  const initial: Rule4Bounds = { west: pattern.west, north: pattern.north, east: pattern.east, south: pattern.south }
  const bounds = context.expanded ? initial : expandRule4Bounds(initial, size, validUnclaimed)
  const dx = bounds.east - bounds.west
  const dy = bounds.south - bounds.north
  if ((dx === 3 && dy === 2) || (dx === 4 && dy === 2 && invalidCellCount(bounds, size, validCell) <= 1)) {
    return gateIndices(horizontalRule4Cells(bounds.west, bounds.east, bounds.north, bounds.south), size)
  }
  if ((dx === 2 && dy === 3) || (dx === 2 && dy === 4 && invalidCellCount(bounds, size, validCell) <= 1)) {
    return gateIndices(verticalRule4Cells(bounds.west, bounds.east, bounds.north, bounds.south), size)
  }
  return expansionRule4Cells(bounds, validCell, size)
}
