import type { Board, Game } from './core'

export type Transport = { occupantId: number; source: number; destination: number }

const openCell = (game: Game, index: number): boolean => game.level.topology.playable[index] === true && !game.frosting[index] && !game.chocolate[index]

/** An empty playable destination can receive a falling candy; overlay is allowed because it locks the arriving occupant. */
export function canReceiveCandy(game: Game, index: number): boolean {
  return openCell(game, index) && !game.board[index]
}

/** A vertically connected open cell still has a straight-down source from a candy or active dispenser above. */
function hasVerticalSupply(game: Game, index: number, dispensers: ReadonlySet<number>): boolean {
  if (dispensers.has(index)) return true
  let row = Math.floor(index / 8) - 1
  const column = index % 8
  while (row >= 0) {
    const above = row * 8 + column
    if (!openCell(game, above) || game.overlay[above]) return false
    if (game.board[above] || dispensers.has(above)) return true
    row--
  }
  return false
}

/** Reserve disjoint endpoints against one immutable board snapshot. */
export function planTransport(game: Game, movingIds: ReadonlySet<number>): Transport[] {
  const priority = { vertical: 0, diagonal: 1, portal: 2 }
  const edges = [...game.level.topology.edges].sort((a, b) => priority[a.kind] - priority[b.kind] || b.destination - a.destination || a.source - b.source)
  const reserved = new Set<number>()
  const transfers: Transport[] = []
  const dispensers = new Set(game.level.topology.dispensers)
  const canMove = (source: number): boolean => {
    const occupant = game.board[source]
    return !!occupant && !movingIds.has(occupant.id) && !game.overlay[source] && !reserved.has(source)
  }
  for (const { source, destination, kind } of edges) {
    if (!canMove(source) || !canReceiveCandy(game, destination) || reserved.has(destination)) continue
    if (kind === 'diagonal' && hasVerticalSupply(game, destination, dispensers)) continue
    reserved.add(source)
    reserved.add(destination)
    transfers.push({ occupantId: game.board[source]!.id, source, destination })
  }
  // Candy Crush fallback: vertical supply wins; only a pocket with no straight-down source
  // (typically below a blocker) can take a diagonal stream from an adjacent candy that is
  // blocked directly below. Scan in row-major order so competing pockets resolve deterministically.
  for (let destination = 0; destination < 64; destination++) {
    if (!canReceiveCandy(game, destination) || reserved.has(destination)) continue
    if (hasVerticalSupply(game, destination, dispensers)) continue
    const row = Math.floor(destination / 8)
    const column = destination % 8
    if (row === 0) continue
    const sources = [column > 0 ? destination - 9 : -1, column < 7 ? destination - 7 : -1]
    for (const source of sources) {
      if (source < 0 || !openCell(game, source)) continue
      const below = source + 8
      if (openCell(game, below) && !game.board[below]) continue
      if (!canMove(source)) continue
      reserved.add(source)
      reserved.add(destination)
      transfers.push({ occupantId: game.board[source]!.id, source, destination })
      break
    }
  }
  return transfers
}

/** Logical occupancy moves immediately; arrival events only release eligibility. */
export function applyTransport(board: Board, transfers: readonly Transport[]): Board {
  const next = [...board]
  const reserved = new Set<number>()
  for (const { occupantId, source, destination } of transfers) {
    const occupant = board[source]
    if (!occupant || occupant.id !== occupantId || board[destination] !== null || reserved.has(source) || reserved.has(destination)) throw new Error('Invalid transport reservation')
    reserved.add(source)
    reserved.add(destination)
    next[source] = null
    next[destination] = occupant
  }
  return next
}

export type TransportProjection = Readonly<{ board: Board }>

/**
 * Exact projection of committed transport using the same planner and application as execution.
 * It excludes future random dispenser spawns and future special effects.
 */
export function projectTransport(
  game: Game,
  movingIds: ReadonlySet<number>,
  arrivals: readonly Readonly<{ occupantId: number; tick: number }>[],
  startTick: number,
): TransportProjection {
  let board: Board = [...game.board]
  const moving = new Set(movingIds)
  const arrivalTicks = new Map<number, number>()
  for (const id of moving) arrivalTicks.set(id, startTick + 1)
  for (const event of arrivals) {
    if (!moving.has(event.occupantId)) continue
    const tick = Math.max(startTick, event.tick)
    const current = arrivalTicks.get(event.occupantId)
    if (current === undefined || tick < current) arrivalTicks.set(event.occupantId, tick)
  }
  let steps = 0
  while (arrivalTicks.size) {
    if (++steps > 4096) throw new Error('Transport projection budget exhausted')
    let tick = Number.POSITIVE_INFINITY
    for (const candidate of arrivalTicks.values()) if (candidate < tick) tick = candidate
    const due: number[] = []
    for (const [id, candidate] of arrivalTicks) if (candidate === tick) due.push(id)
    for (const id of due) {
      arrivalTicks.delete(id)
      moving.delete(id)
    }
    const transfers = planTransport({ ...game, board }, moving)
    if (!transfers.length) continue
    board = applyTransport(board, transfers)
    for (const transfer of transfers) {
      moving.add(transfer.occupantId)
      arrivalTicks.set(transfer.occupantId, tick + 1)
    }
  }
  return { board }
}
