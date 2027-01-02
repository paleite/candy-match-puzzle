export type Rule4Bounds = Readonly<{
  west: number
  north: number
  east: number
  south: number
}>

/**
 * Native sub_31bbecc two-pass boundary expansion. It scans rows from the
 * current top downward, which permits dynamic right/bottom expansion but only
 * one top row per pass and one left column per row/pass. A second pass runs
 * only when the first pass changed any bound.
 */
export function expandRule4Bounds(
  initial: Rule4Bounds,
  columns: number,
  validUnclaimed: (x: number, y: number) => boolean,
  rows = columns,
): Rule4Bounds {
  let { west, north, east, south } = initial
  if (east <= west || south <= north) return initial

  const pass = (): void => {
    let y = north
    for (;;) {
      if (west <= east) {
        let x = west
        for (;;) {
          const current = x
          if (current <= west && current > 0 && validUnclaimed(current - 1, y)) west = current - 1
          if (current >= east && current + 1 < columns && validUnclaimed(current + 1, y)) east = current + 1
          if (y <= north && y > 0 && validUnclaimed(current, y - 1)) north = y - 1
          if (y >= south && y + 1 < rows && validUnclaimed(current, y + 1)) south = y + 1
          if (current >= east) break
          x = current + 1
        }
      }
      if (y < south) y += 1
      else break
    }
  }

  const before = `${west},${north},${east},${south}`
  pass()
  if (`${west},${north},${east},${south}` !== before) pass()
  return { west, north, east, south }
}

/** Native sub_31bbecc +0x10 flag: a 2x2 block of valid unclaimed cells exists in the bounds. */
export function hasRule4Seed(
  bounds: Rule4Bounds,
  validUnclaimed: (x: number, y: number) => boolean,
): boolean {
  if (bounds.east <= bounds.west || bounds.south <= bounds.north) return false
  for (let y = bounds.north; y < bounds.south; y++) {
    for (let x = bounds.west; x < bounds.east; x++) {
      if (
        validUnclaimed(x, y)
        && validUnclaimed(x + 1, y)
        && validUnclaimed(x, y + 1)
        && validUnclaimed(x + 1, y + 1)
      ) return true
    }
  }
  return false
}
