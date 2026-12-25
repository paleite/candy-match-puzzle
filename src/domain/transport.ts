import type { Board, Game } from './core'

export type Transport = { occupantId: number; source: number; destination: number }

/** Reserve disjoint endpoints against one immutable board snapshot. */
export function planTransport(game: Game, movingIds: ReadonlySet<number>): Transport[] {
  const priority = { vertical: 0, diagonal: 1, portal: 2 }
  const edges = [...game.level.topology.edges].sort((a, b) => priority[a.kind] - priority[b.kind] || b.destination - a.destination || a.source - b.source)
  const reserved = new Set<number>()
  const transfers: Transport[] = []
  for (const { source, destination } of edges) {
    const occupant = game.board[source]
    if (!occupant || movingIds.has(occupant.id) || game.overlay[source] || game.board[destination] || game.frosting[destination] || game.chocolate[destination] || reserved.has(source) || reserved.has(destination)) continue
    reserved.add(source)
    reserved.add(destination)
    transfers.push({ occupantId: occupant.id, source, destination })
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
