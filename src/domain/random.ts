/** Mulberry32: explicit state transition, independent of wall-clock time. */
export function nextRandom(seed: number): readonly [value: number, seed: number] {
  const nextSeed = (seed + 0x6D2B79F5) >>> 0
  let value = Math.imul(nextSeed ^ (nextSeed >>> 15), nextSeed | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return [((value ^ (value >>> 14)) >>> 0) / 4294967296, nextSeed]
}

/**
 * Flash reference MT19937 state for the authoritative ItemFactory stream.
 * The words and index are serialized with the game so refill draws and
 * creation-anchor shuffles remain reproducible across restoration.
 */
export type MtRandomState = Readonly<{
  seed: number
  index: number
  words: readonly number[]
}>

const MT_N = 624
const MT_M = 397
const MT_MATRIX_A = 2567483615
const MT_UPPER_MASK = 0x80000000
const MT_LOWER_MASK = 0x7fffffff

function initMt(seed: number): readonly number[] {
  const words = new Array<number>(MT_N)
  words[0] = seed >>> 0
  for (let index = 1; index < MT_N; index++) {
    const previous = words[index - 1]!
    const mixed = (previous ^ (previous >>> 30)) >>> 0
    words[index] = (Math.imul(Math.imul(mixed, 1289), 1406077) + index) >>> 0
  }
  return words
}

export function createMtRandom(seed: number): MtRandomState {
  const normalized = seed >>> 0
  return { seed: normalized, index: MT_N, words: initMt(normalized) }
}

function nextMtUint32(state: MtRandomState): readonly [raw: number, state: MtRandomState] {
  const words: number[] = state.words.length === MT_N ? Array.from(state.words) : Array.from(initMt(state.seed))
  let index = state.words.length === MT_N ? state.index : MT_N
  if (index >= MT_N) {
    let offset = 0
    while (offset < MT_N - MT_M) {
      const combined = (words[offset]! & MT_UPPER_MASK) | (words[offset + 1]! & MT_LOWER_MASK)
      words[offset] = (words[offset + MT_M]! ^ (combined >>> 1) ^ (combined & 1 ? MT_MATRIX_A : 0)) >>> 0
      offset++
    }
    while (offset < MT_N - 1) {
      const combined = (words[offset]! & MT_UPPER_MASK) | (words[offset + 1]! & MT_LOWER_MASK)
      words[offset] = (words[offset + (MT_M - MT_N)]! ^ (combined >>> 1) ^ (combined & 1 ? MT_MATRIX_A : 0)) >>> 0
      offset++
    }
    const combined = (words[MT_N - 1]! & MT_UPPER_MASK) | (words[0]! & MT_LOWER_MASK)
    words[MT_N - 1] = (words[MT_M - 1]! ^ (combined >>> 1) ^ (combined & 1 ? MT_MATRIX_A : 0)) >>> 0
    index = 0
  }
  let value = words[index]!
  index++
  value = (value ^ (value >>> 11)) >>> 0
  value = (value ^ ((value << 7) & 0x9d2c5680)) >>> 0
  value = (value ^ ((value << 15) & 0xefc60000)) >>> 0
  value = (value ^ (value >>> 18)) >>> 0
  return [value, { seed: state.seed, index, words }]
}

export function nextMtInt(state: MtRandomState, bound: number): readonly [value: number, state: MtRandomState] {
  if (!Number.isSafeInteger(bound) || bound <= 0) throw new RangeError('MT bound must be a positive integer')
  const [raw, next] = nextMtUint32(state)
  return [(raw & 0x7fffffff) % bound, next]
}

export function nextMtDouble(state: MtRandomState): readonly [value: number, state: MtRandomState] {
  const [raw, next] = nextMtUint32(state)
  return [(raw & 0xffffff) / 16777216, next]
}

/** Descending Fisher-Yates using the same bounded-integer stream as Flash Random.shuffle. */
export function shuffleMt<T>(items: readonly T[], state: MtRandomState): readonly [items: T[], state: MtRandomState] {
  const copy = [...items]
  let next = state
  for (let index = copy.length; --index > 0;) {
    const [target, advanced] = nextMtInt(next, index + 1)
    next = advanced
    const held = copy[index]!
    copy[index] = copy[target]!
    copy[target] = held
  }
  return [copy, next]
}

/** Derive the ItemFactory stream from the game seed exactly as EngineFactory does. */
export function deriveItemRng(gameSeed: number): MtRandomState {
  const [itemSeed] = nextMtInt(createMtRandom(gameSeed), 2147483647)
  return createMtRandom(itemSeed)
}
