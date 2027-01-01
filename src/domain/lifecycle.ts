import type { Board } from './core'

/**
 * Tick at which an occupant became continuously idle. The landing update counts:
 * a value of `tick` yields one idle sample at that tick.
 *
 * Existing settled occupants at the start of a fresh resolution are mature
 * (`Number.NEGATIVE_INFINITY`). New stationary occupants start at `tick + 1`,
 * yielding zero idle samples on their creation tick.
 */
export type IdleSinceMap = ReadonlyMap<number, number>

export const MATURE_IDLE_SINCE = Number.NEGATIVE_INFINITY

export function initializeLifecycle(board: Board): IdleSinceMap {
  const lifecycle = new Map<number, number>()
  for (const occupant of board) {
    if (occupant) lifecycle.set(occupant.id, MATURE_IDLE_SINCE)
  }
  return lifecycle
}

/**
 * Reconcile lifecycle entries against the current board and in-flight sets.
 * `landedIds` are occupants that arrived during this tick and did not move again:
 * their landing update counts as the first idle sample.
 */
export function reconcileLifecycle(
  current: IdleSinceMap,
  board: Board,
  moving: ReadonlySet<number>,
  settling: ReadonlySet<number>,
  tick: number,
  landedIds: Iterable<number> = [],
): IdleSinceMap {
  const live = new Set<number>()
  for (const occupant of board) if (occupant) live.add(occupant.id)
  const next = new Map<number, number>()
  for (const [id, since] of current) {
    if (live.has(id)) next.set(id, since)
  }
  for (const id of live) {
    if (next.has(id) || moving.has(id) || settling.has(id)) continue
    // A newly observed stationary occupant starts with zero samples on this tick.
    next.set(id, tick + 1)
  }
  for (const id of moving) next.delete(id)
  for (const id of settling) next.delete(id)
  for (const id of landedIds) {
    if (!live.has(id) || moving.has(id) || settling.has(id)) continue
    next.set(id, tick)
  }
  return next
}

/** Consecutive idle samples at `tick`; in-flight occupants always have zero. */
export function idleSamples(
  lifecycle: IdleSinceMap,
  occupantId: number,
  tick: number,
  inFlight: ReadonlySet<number>,
): number {
  if (inFlight.has(occupantId)) return 0
  const since = lifecycle.get(occupantId)
  if (since === undefined) return 0
  if (since === MATURE_IDLE_SINCE) return Number.POSITIVE_INFINITY
  return Math.max(0, tick - since + 1)
}

/**
 * Clear accumulated idle credit for occupants whose type was rewritten in
 * place (native ConfigureBoardItem calls the item reset, which zeroes +0x140).
 * The conversion happens after this tick's sample, so the new credit starts at
 * zero and the next tick's sample is the first one.
 */
export function resetIdleSamples(
  current: IdleSinceMap,
  occupantIds: Iterable<number>,
  tick: number,
): IdleSinceMap {
  const reset = new Set(occupantIds)
  if (!reset.size) return current
  const next = new Map(current)
  for (const id of reset) next.set(id, tick + 1)
  return next
}

/** Earliest tick at which an idle occupant can reach `threshold`, if finite. */
export function idleDeadlineTick(
  lifecycle: IdleSinceMap,
  occupantId: number,
  threshold: number,
  inFlight: ReadonlySet<number>,
): number | undefined {
  if (inFlight.has(occupantId)) return undefined
  const since = lifecycle.get(occupantId)
  if (since === undefined) return undefined
  if (since === MATURE_IDLE_SINCE) return Number.NEGATIVE_INFINITY
  return since + threshold - 1
}

/** Persisted form of consecutive idle samples; `null` means mature. */
export type StoredIdleSamples = Readonly<Record<string, number | null>>

export function encodeIdleSamples(
  lifecycle: IdleSinceMap,
  board: Board,
  moving: ReadonlySet<number>,
  settling: ReadonlySet<number>,
  tick: number,
): StoredIdleSamples {
  const inFlight = new Set<number>([...moving, ...settling])
  const ids = new Set<number>()
  for (const occupant of board) if (occupant) ids.add(occupant.id)
  const stored: Record<string, number | null> = {}
  for (const id of [...ids].sort((first, second) => first - second)) {
    if (inFlight.has(id)) continue
    const samples = idleSamples(lifecycle, id, tick, inFlight)
    stored[String(id)] = Number.isFinite(samples) ? samples : null
  }
  return stored
}

export function decodeIdleSamples(stored: StoredIdleSamples): IdleSinceMap {
  const lifecycle = new Map<number, number>()
  for (const [key, value] of Object.entries(stored)) {
    const id = Number(key)
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid stored lifecycle occupant id')
    if (value === null) {
      lifecycle.set(id, MATURE_IDLE_SINCE)
      continue
    }
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid stored lifecycle sample count')
    lifecycle.set(id, 1 - value)
  }
  return lifecycle
}
