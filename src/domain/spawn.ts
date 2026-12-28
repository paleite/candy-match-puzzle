import type { Color } from './core'
import { schedule } from './event-queue'
import { type PresentationPayload } from './presentation'
import { nextMtDouble, nextMtInt } from './random'
import { emitPresentation, type Resolution } from './resolution'
import { canReceiveCandy } from './transport'

const colors: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']

export function spawnDispensers(state: Resolution): Resolution {
  const board = [...state.game.board]
  const moving = new Set(state.moving)
  let queue = state.queue
  let nextId = state.game.nextId
  let itemRng = state.game.itemRng
  const spawns: PresentationPayload[] = []
  const weights = state.game.level.weights
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  for (const destination of state.game.level.topology.dispensers) {
    if (!canReceiveCandy(state.game, destination)) continue
    const integerWeights = weights.every(weight => Number.isInteger(weight))
    let color: Color = colors[colors.length - 1]!
    if (integerWeights) {
      const [draw, advanced] = nextMtInt(itemRng, totalWeight)
      itemRng = advanced
      let threshold = draw
      for (const [index, weight] of weights.entries()) {
        threshold -= weight
        if (threshold < 0) { color = colors[index]!; break }
      }
    } else {
      const [value, advanced] = nextMtDouble(itemRng)
      itemRng = advanced
      let threshold = value * totalWeight
      for (const [index, weight] of weights.entries()) {
        threshold -= weight
        if (threshold < 0) { color = colors[index]!; break }
      }
    }
    const occupantId = nextId++
    board[destination] = { id: occupantId, color }
    moving.add(occupantId)
    spawns.push({ kind: 'spawn', occupantId, cell: destination, color, source: 'dispenser' })
    queue = schedule(queue, queue.tick + 1, 'arrival', { kind: 'arrival', occupantId, destination })
  }
  const spawned: Resolution = { ...state, moving, queue, game: { ...state.game, board, itemRng, nextId } }
  return spawns.length ? emitPresentation(spawned, ...spawns) : spawned
}
