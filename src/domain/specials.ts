import type { Board, SwapDescriptor } from './core'
import { canParticipateInColorMatch } from './eligibility'

export type Special = 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'
export type MatchPatternId = 5 | 'torl' | 4 | 3 | 'fish'

export type MatchGroup = Readonly<{
  cells: number[]
  orderedCells: number[]
  special?: Special
  pattern: MatchPatternId
  x: number
  y: number
  west: number
  east: number
  north: number
  south: number
  intersections: number[]
}>

type Bounds = Readonly<{ west: number; east: number; north: number; south: number; width: number; height: number }>
type PatternRule = Readonly<{ id: 5 | 'torl' | 4 | 3; width: number; height: number; transposable: boolean }>
type Square = Readonly<{ key: string; cells: readonly [number, number, number, number] }>

const FLASH_PATTERNS: readonly PatternRule[] = [
  { id: 5, width: 5, height: 1, transposable: true },
  { id: 'torl', width: 3, height: 3, transposable: false },
  { id: 4, width: 4, height: 1, transposable: true },
]
const THREE_PATTERN: PatternRule = { id: 3, width: 3, height: 1, transposable: true }

function boundsAt(colorAt: (index: number) => string | undefined, size: number, col: number, row: number, color: string): Bounds {
  let west = col
  let east = col
  let north = row
  let south = row
  while (west > 0 && colorAt(row * size + west - 1) === color) west--
  while (east < size - 1 && colorAt(row * size + east + 1) === color) east++
  while (north > 0 && colorAt((north - 1) * size + col) === color) north--
  while (south < size - 1 && colorAt((south + 1) * size + col) === color) south++
  // OrthoPatternMatcher clamps any arm shorter than the minimum match to the
  // anchor cell; match cells never include a shorter perpendicular run.
  const horizontal = east - west + 1 >= 3
  const vertical = south - north + 1 >= 3
  return {
    west: horizontal ? west : col,
    east: horizontal ? east : col,
    north: vertical ? north : row,
    south: vertical ? south : row,
    width: horizontal ? east - west + 1 : 1,
    height: vertical ? south - north + 1 : 1,
  }
}

function isMatch(bounds: Bounds, rule: PatternRule): boolean {
  const direct = bounds.width >= rule.width && bounds.height >= rule.height
  const transposed = rule.transposable && bounds.height >= rule.width && bounds.width >= rule.height
  return direct || transposed
}

function flashMatch(size: number, col: number, row: number, bounds: Bounds, rule: PatternRule): MatchGroup {
  const anchor = row * size + col
  const vertical: number[] = []
  for (let gridRow = bounds.north; gridRow <= bounds.south; gridRow++) vertical.push(gridRow * size + col)
  const horizontal: number[] = []
  for (let gridColumn = bounds.west; gridColumn <= bounds.east; gridColumn++) horizontal.push(row * size + gridColumn)
  const orderedCells = [...vertical, ...horizontal.filter(cell => cell !== anchor)]
  const cells = [...new Set(orderedCells)].sort((first, second) => first - second)
  let special: Special | undefined
  if (rule.id === 5) special = 'bomb'
  else if (rule.id === 'torl') special = 'wrapped'
  else if (rule.id === 4) {
    // Classification metadata only; execution derives stripe orientation from lastSwap.
    const horizontalArm = bounds.width >= 4
    const verticalArm = bounds.height >= 4
    special = verticalArm && !horizontalArm ? 'horizontal' : horizontalArm && !verticalArm ? 'vertical' : bounds.width >= bounds.height ? 'vertical' : 'horizontal'
  }
  return {
    cells,
    orderedCells,
    ...(special ? { special } : {}),
    pattern: rule.id,
    x: col,
    y: row,
    west: bounds.west,
    east: bounds.east,
    north: bounds.north,
    south: bounds.south,
    intersections: [anchor],
  }
}

function markConsumed(consumed: Set<number>, size: number, match: MatchGroup): void {
  for (let column = match.west; column <= match.east; column++) consumed.add(match.y * size + column)
  for (let row = match.north; row <= match.south; row++) consumed.add(row * size + match.x)
}

function squareComponents(size: number, colorAt: (index: number) => string | undefined, consumed: ReadonlySet<number>): readonly (readonly number[])[] {
  const squares: Square[] = []
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const origin = row * size + col
      const color = colorAt(origin)
      if (!color) continue
      const cells = [origin, origin + 1, origin + size, origin + size + 1] as const
      if (!cells.every(cell => colorAt(cell) === color && !consumed.has(cell))) continue
      squares.push({ key: `${color}:${origin}`, cells })
    }
  }
  const byCell = new Map<number, number[]>()
  squares.forEach((square, index) => {
    for (const cell of square.cells) {
      const existing = byCell.get(cell) ?? []
      existing.push(index)
      byCell.set(cell, existing)
    }
  })
  const visited = new Set<number>()
  const components: number[][] = []
  for (let index = 0; index < squares.length; index++) {
    if (visited.has(index)) continue
    const queue = [index]
    visited.add(index)
    const cells = new Set<number>()
    while (queue.length) {
      const current = queue.pop()!
      const square = squares[current]!
      for (const cell of square.cells) {
        cells.add(cell)
        for (const neighbor of byCell.get(cell) ?? []) {
          if (visited.has(neighbor)) continue
          visited.add(neighbor)
          queue.push(neighbor)
        }
      }
    }
    components.push([...cells])
  }
  return components
}

/**
 * Match detection follows the Flash client's pattern-outer, row-major traversal:
 * five -> T/L -> four -> (project Fish extension) -> three. A pattern consumes
 * its anchor-matching rows and columns before lower-priority anchors are scanned.
 * Match cells retain the vertical-then-horizontal enumeration used by Flash
 * creation-anchor selection.
 */
export function groups(board: Board, size: number): MatchGroup[] {
  const colorAt = (index: number): string | undefined => canParticipateInColorMatch(board[index]) ? board[index]!.color : undefined
  const consumed = new Set<number>()
  const matches: MatchGroup[] = []

  for (const rule of FLASH_PATTERNS) {
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const index = row * size + col
        const color = colorAt(index)
        if (!color || consumed.has(index)) continue
        const bounds = boundsAt(colorAt, size, col, row, color)
        if (!isMatch(bounds, rule)) continue
        const match = flashMatch(size, col, row, bounds, rule)
        matches.push(match)
        markConsumed(consumed, size, match)
      }
    }
  }

  // Fish is a project extension for the current client; it sits below four and
  // above plain threes so square+3 still creates Fish while strip/four/bomb win.
  for (const component of squareComponents(size, colorAt, consumed)) {
    const color = colorAt(component[0]!)
    if (!color) continue
    const cells = new Set(component)
    for (let row = 0; row < size; row++) {
      let col = 0
      while (col < size) {
        const start = row * size + col
        if (colorAt(start) !== color || consumed.has(start)) {
          col++
          continue
        }
        let end = col
        while (end + 1 < size && colorAt(row * size + end + 1) === color && !consumed.has(row * size + end + 1)) end++
        if (end - col + 1 >= 3) {
          const run: number[] = []
          for (let column = col; column <= end; column++) run.push(row * size + column)
          if (run.some(cell => cells.has(cell))) for (const cell of run) cells.add(cell)
        }
        col = end + 1
      }
    }
    for (let col = 0; col < size; col++) {
      let row = 0
      while (row < size) {
        const start = row * size + col
        if (colorAt(start) !== color || consumed.has(start)) {
          row++
          continue
        }
        let end = row
        while (end + 1 < size && colorAt((end + 1) * size + col) === color && !consumed.has((end + 1) * size + col)) end++
        if (end - row + 1 >= 3) {
          const run: number[] = []
          for (let gridRow = row; gridRow <= end; gridRow++) run.push(gridRow * size + col)
          if (run.some(cell => cells.has(cell))) for (const cell of run) cells.add(cell)
        }
        row = end + 1
      }
    }
    const sorted = [...cells].sort((first, second) => first - second)
    const rows = sorted.map(cell => Math.floor(cell / size))
    const columns = sorted.map(cell => cell % size)
    const west = Math.min(...columns)
    const east = Math.max(...columns)
    const north = Math.min(...rows)
    const south = Math.max(...rows)
    const match: MatchGroup = {
      cells: sorted,
      orderedCells: sorted,
      special: 'fish',
      pattern: 'fish',
      x: west,
      y: north,
      west,
      east,
      north,
      south,
      intersections: [],
    }
    matches.push(match)
    for (const cell of sorted) consumed.add(cell)
  }

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const index = row * size + col
      const color = colorAt(index)
      if (!color || consumed.has(index)) continue
      const bounds = boundsAt(colorAt, size, col, row, color)
      if (!isMatch(bounds, THREE_PATTERN)) continue
      const match = flashMatch(size, col, row, bounds, THREE_PATTERN)
      matches.push(match)
      markConsumed(consumed, size, match)
    }
  }
  return matches
}

/** Match groups excluding in-flight occupants; only color-bearing occupants participate. */
export function eligibleGroups(board: Board, excludedIds: ReadonlySet<number>, size: number): MatchGroup[] {
  return groups(board.map(occupant => occupant && !excludedIds.has(occupant.id) ? occupant : null), size)
}

/** Special produced by a match under the verified Flash pattern and swap rules. */
export function creationSpecial(pattern: MatchGroup, lastSwap: SwapDescriptor | null): Special | undefined {
  switch (pattern.pattern) {
    case 5: return 'bomb'
    case 'torl': return 'wrapped'
    case 4: return lastSwap?.axis === 'horizontal' ? 'horizontal' : 'vertical'
    case 'fish': return 'fish'
    case 3: return undefined
  }
}
