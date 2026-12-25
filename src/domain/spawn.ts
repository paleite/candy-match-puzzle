import { nextRandom } from './random'
import type { Color } from './core'
import { schedule } from './event-queue'
import type { Resolution } from './resolution'

const colors: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']

export function spawnDispensers(state: Resolution): Resolution {
  const board = [...state.game.board]
  const moving = new Set(state.moving)
  let queue = state.queue
  let { seed, nextId } = state.game
  const weights = state.game.level.weights
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  for (const destination of state.game.level.topology.dispensers) {
    if (board[destination] || state.game.frosting[destination] || state.game.chocolate[destination]) continue
    const [value, nextSeed] = nextRandom(seed)
    seed = nextSeed
    let threshold = value * totalWeight
    let color = colors[colors.length - 1]!
    for (const [index, weight] of weights.entries()) {
      threshold -= weight
      if (threshold < 0) { color = colors[index]!; break }
    }
    const occupantId = nextId++
    board[destination] = { id: occupantId, color }
    moving.add(occupantId)
    queue = schedule(queue, queue.tick + 1, 'arrival', { kind: 'arrival', occupantId, destination })
  }
  return { ...state, moving, queue, game: { ...state.game, board, seed, nextId } }
}
