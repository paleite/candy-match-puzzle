/** Mulberry32: explicit state transition, independent of wall-clock time. */
export function nextRandom(seed: number): readonly [value: number, seed: number] {
  const nextSeed = (seed + 0x6D2B79F5) >>> 0
  let value = Math.imul(nextSeed ^ (nextSeed >>> 15), nextSeed | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return [((value ^ (value >>> 14)) >>> 0) / 4294967296, nextSeed]
}
