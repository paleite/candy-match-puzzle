import type { MatchGroup } from './specials'

type Coord = readonly [x: number, y: number]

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

function expansionRule4Cells(
  pattern: MatchGroup,
  valid: ReadonlySet<number>,
  size: number,
): number[] {
  let seed: number[] | undefined
  outer: for (let x = pattern.west; x < pattern.east; x++) {
    for (let y = pattern.north; y < pattern.south; y++) {
      const block = [y * size + x, y * size + x + 1, (y + 1) * size + x, (y + 1) * size + x + 1]
      if (block.every(cell => valid.has(cell))) {
        seed = block
        break outer
      }
    }
  }
  if (!seed) return []
  const included = new Set(seed)
  for (let pass = 0; pass < 2; pass++) {
    const added: number[] = []
    for (const cell of included) {
      const x = cell % size
      const y = Math.floor(cell / size)
      for (const [nextX, nextY] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nextX < pattern.west || nextX > pattern.east || nextY < pattern.north || nextY > pattern.south) continue
        const next = nextY * size + nextX
        if (valid.has(next) && !included.has(next)) added.push(next)
      }
    }
    if (!added.length) break
    for (const cell of added) included.add(cell)
  }
  return gateIndices([...included].map(cell => [cell % size, Math.floor(cell / size)]), size)
}

/**
 * Native matcher record +0x40 geometry span used by the age gate and swap
 * exemption. For straight and T/L records this is the unfiltered bbox cross;
 * for the 2D-square rule (project Fish) it follows the observed helper
 * dispatch and expansion. APK cell-wall checks and the unresolved irregular
 * bbox adjustment in sub_31bbecc are not modeled; project bbox and member cells
 * are used as the valid neighborhood.
 */
export function matchGateCells(pattern: MatchGroup, size: number): readonly number[] {
  if (pattern.pattern !== 'fish') return gateIndices(crossCells(pattern), size)
  const width = pattern.east - pattern.west + 1
  const height = pattern.south - pattern.north + 1
  const dx = width - 1
  const dy = height - 1
  const valid = new Set<number>()
  for (const cell of pattern.cells) {
    const x = cell % size
    const y = Math.floor(cell / size)
    if (x < pattern.west || x > pattern.east || y < pattern.north || y > pattern.south) continue
    valid.add(cell)
  }
  const invalid = width * height - valid.size
  if ((dx === 3 && dy === 2) || (dx === 4 && dy === 2 && invalid <= 1)) {
    return gateIndices(horizontalRule4Cells(pattern.west, pattern.east, pattern.north, pattern.south), size)
  }
  if ((dx === 2 && dy === 3) || (dx === 2 && dy === 4 && invalid <= 1)) {
    return gateIndices(verticalRule4Cells(pattern.west, pattern.east, pattern.north, pattern.south), size)
  }
  return expansionRule4Cells(pattern, valid, size)
}
