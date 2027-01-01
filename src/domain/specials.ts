import type { Board, SwapDescriptor } from './core'
import { canParticipateInColorMatch } from './eligibility'
import { expandRule4Bounds, hasRule4Seed, type Rule4Bounds } from './rule4-bounds'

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

type NativeRule = Readonly<{
  id: 0 | 1 | 2 | 3 | 4
  pattern: MatchPatternId
  width: number
  height: number
  transposable: boolean
}>

/**
 * Native COrthoPatternMatcher descriptor order (0x31ba430 constructor):
 * straight-5, 2-D cross/T-L, straight-4, 2-D square, straight-3.
 */
const NATIVE_RULES: readonly NativeRule[] = [
  { id: 2, pattern: 5, width: 5, height: 1, transposable: true },
  { id: 3, pattern: 'torl', width: 3, height: 3, transposable: false },
  { id: 1, pattern: 4, width: 4, height: 1, transposable: true },
  { id: 4, pattern: 'fish', width: 2, height: 2, transposable: false },
  { id: 0, pattern: 3, width: 3, height: 1, transposable: true },
]

function fitsRule(rule: NativeRule, width: number, height: number): boolean {
  if (rule.id === 4) {
    // Native sub_31bec9c rule-4 branch requires width and height to satisfy both descriptor dimensions.
    const minimum = Math.max(rule.width, rule.height)
    return width >= minimum && height >= minimum
  }
  const direct = width >= rule.width && height >= rule.height
  const transposed = rule.transposable && height >= rule.width && width >= rule.height
  return direct || transposed
}

function ruleSpecial(rule: NativeRule, bounds: Rule4Bounds): Special | undefined {
  switch (rule.id) {
    case 2: return 'bomb'
    case 3: return 'wrapped'
    case 4: return 'fish'
    case 1: {
      const width = bounds.east - bounds.west + 1
      const height = bounds.south - bounds.north + 1
      const horizontalArm = width >= 4
      const verticalArm = height >= 4
      return verticalArm && !horizontalArm
        ? 'horizontal'
        : horizontalArm && !verticalArm
          ? 'vertical'
          : width >= height ? 'vertical' : 'horizontal'
    }
    default: return undefined
  }
}

/**
 * Match detection follows the native ARM64 COrthoPatternMatcher rebuild
 * (sub_31ba430) over its per-build claimed bitmap:
 * - rules scan in descriptor order and row-major anchor order;
 * - a claimed anchor is skipped, and claimed same-color cells are hard
 *   boundaries for both straight/cross arm expansion and rule-4 expansion;
 * - arms expand in all four directions; inactive dimensions (arm total <= 1)
 *   clamp to the anchor unless rule 4 reports a valid 2x2 seed;
 * - accepted records update the claimed bitmap: anchor row+column cross for
 *   non-square rules, or the full record bounds for rule 4 (setting matching
 *   color cells and clearing invalid/different-color bits).
 * Record member vectors (+0x28) are color-filtered; project arrays canonicalize
 * membership in row-major index order while preserving the vertical-then-
 * horizontal Flash creation-anchor enumeration for non-square records.
 */
export function groups(board: Board, size: number): MatchGroup[] {
  const colorAt = (index: number): string | undefined => canParticipateInColorMatch(board[index]) ? board[index]!.color : undefined
  const colorAtCoord = (x: number, y: number): string | undefined => (
    x < 0 || y < 0 || x >= size || y >= size ? undefined : colorAt(y * size + x)
  )
  const claimed = new Set<number>()
  const matches: MatchGroup[] = []

  for (const rule of NATIVE_RULES) {
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const anchorIndex = row * size + col
        if (claimed.has(anchorIndex)) continue
        const color = colorAt(anchorIndex)
        if (!color) continue

        const armOpen = (x: number, y: number): boolean => (
          colorAtCoord(x, y) === color && !claimed.has(y * size + x)
        )
        let left = 0
        while (armOpen(col - left - 1, row)) left++
        let right = 0
        while (armOpen(col + right + 1, row)) right++
        let up = 0
        while (armOpen(col, row - up - 1)) up++
        let down = 0
        while (armOpen(col, row + down + 1)) down++

        const horizontalArms = left + right
        const verticalArms = up + down
        let west = col - left
        let east = col + right
        let north = row - up
        let south = row + down

        let seed = false
        if (rule.id === 4 && west < east && north < south) {
          const validUnclaimed = (x: number, y: number): boolean => {
            if (x < 0 || y < 0 || x >= size || y >= size) return false
            const cell = y * size + x
            return !claimed.has(cell) && colorAt(cell) === color
          }
          const expanded = expandRule4Bounds({ west, north, east, south }, size, validUnclaimed)
          west = expanded.west
          north = expanded.north
          east = expanded.east
          south = expanded.south
          seed = hasRule4Seed(expanded, validUnclaimed)
        }

        if (!(horizontalArms > 1 || verticalArms > 1 || seed)) continue
        const activeX = seed || horizontalArms > 1
        const activeY = seed || verticalArms > 1
        if (!activeX) west = col
        if (!activeX) east = col
        if (!activeY) north = row
        if (!activeY) south = row

        const bounds: Rule4Bounds = { west, north, east, south }
        const width = east - west + 1
        const height = south - north + 1
        if (!fitsRule(rule, width, height)) continue

        // Native record +0x28 member coordinates: color-filtered bbox cross for
        // straight/T-L rules; full expanded/clamped bbox for the 2-D square rule.
        const members = new Set<number>()
        if (rule.id === 4) {
          for (let y = north; y <= south; y++) {
            for (let x = west; x <= east; x++) {
              const cell = y * size + x
              if (colorAt(cell) === color) members.add(cell)
            }
          }
        } else {
          for (let x = west; x <= east; x++) {
            const cell = row * size + x
            if (colorAt(cell) === color) members.add(cell)
          }
          for (let y = north; y <= south; y++) {
            const cell = y * size + col
            if (colorAt(cell) === color) members.add(cell)
          }
        }
        const cells = [...members].sort((first, second) => first - second)

        let orderedCells: number[]
        if (rule.id === 4) {
          orderedCells = [...cells]
        } else {
          const vertical: number[] = []
          for (let y = north; y <= south; y++) {
            const cell = y * size + col
            if (members.has(cell)) vertical.push(cell)
          }
          const horizontal: number[] = []
          for (let x = west; x <= east; x++) {
            const cell = row * size + x
            if (members.has(cell)) horizontal.push(cell)
          }
          orderedCells = [...vertical, ...horizontal.filter(cell => cell !== anchorIndex)]
        }

        const special = ruleSpecial(rule, bounds)
        const match: MatchGroup = {
          cells,
          orderedCells,
          ...(special ? { special } : {}),
          pattern: rule.pattern,
          x: col,
          y: row,
          west,
          east,
          north,
          south,
          intersections: rule.pattern === 'fish' ? [] : [anchorIndex],
        }

        // Native sub_31bec9c claimed-bitmap propagation.
        if (rule.id === 4) {
          for (let y = north; y <= south; y++) {
            for (let x = west; x <= east; x++) {
              const cell = y * size + x
              if (colorAt(cell) === color) claimed.add(cell)
              else claimed.delete(cell)
            }
          }
        } else {
          for (let x = west; x <= east; x++) {
            const cell = row * size + x
            if (colorAt(cell) === color) claimed.add(cell)
            else claimed.delete(cell)
          }
          for (let y = north; y <= south; y++) {
            const cell = y * size + col
            if (colorAt(cell) === color) claimed.add(cell)
            else claimed.delete(cell)
          }
        }
        matches.push(match)
      }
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
