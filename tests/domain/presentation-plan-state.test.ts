import { describe, expect, it } from 'vitest'

import { createGame } from '../../src/domain/core'
import { type RecordingHud, type RecordingState, resolveSwapTurn } from '../../src/domain/recording'
import { levels } from '../../src/levels/campaign'
import { buildPresentationPlan, type PresentationPlan } from '../../src/presentation/plan'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { chooseMove } from '../../src/simulation/simulator'

function replayPlan(plan: PresentationPlan): RecordingState {
  const occupants = new Map(plan.initial.occupants.map(occupant => [occupant.id, {
    id: occupant.id,
    cell: occupant.cell,
    appearance: { ...occupant.appearance },
  }]))
  const layers = {
    jelly: [...plan.initial.layers.jelly],
    frosting: [...plan.initial.layers.frosting],
    chocolate: [...plan.initial.layers.chocolate],
    overlay: [...plan.initial.layers.overlay],
  }
  let hud: RecordingHud = { ...plan.initial.hud }
  const operations = [...plan.operations].sort((first, second) =>
    first.start - second.start || first.eventSequence - second.eventSequence)

  for (const operation of operations) {
    switch (operation.kind) {
      case 'swap': {
        if (!operation.event.accepted) break
        const first = occupants.get(operation.event.command.first.id)
        const second = occupants.get(operation.event.command.second.id)
        if (first) first.cell = operation.event.command.second.index
        if (second) second.cell = operation.event.command.first.index
        break
      }
      case 'move': {
        const occupant = occupants.get(operation.event.occupantId)
        if (occupant) occupant.cell = operation.event.to
        break
      }
      case 'spawn': {
        const { color, special, licorice, temporary, occupantId, cell } = operation.event
        occupants.set(occupantId, {
          id: occupantId,
          cell,
          appearance: {
            color,
            ...(special ? { special } : {}),
            ...(licorice ? { licorice: true } : {}),
            ...(temporary ? { temporary } : {}),
          },
        })
        break
      }
      case 'creation': {
        const { color, special, occupantId, anchor } = operation.event
        occupants.set(occupantId, { id: occupantId, cell: anchor, appearance: { color, special } })
        break
      }
      case 'conversion': {
        const occupant = occupants.get(operation.event.occupantId)
        if (occupant) {
          occupant.appearance = { ...occupant.appearance, color: operation.event.color, special: operation.event.special }
        }
        break
      }
      case 'clear': {
        occupants.delete(operation.event.occupantId)
        break
      }
      case 'layer': {
        layers.jelly[operation.event.index] = operation.event.jelly
        layers.frosting[operation.event.index] = operation.event.frosting
        layers.chocolate[operation.event.index] = operation.event.chocolate
        layers.overlay[operation.event.index] = operation.event.overlay
        break
      }
      case 'hud': {
        hud = {
          score: operation.event.score,
          moves: operation.event.moves,
          remaining: operation.event.remaining,
          status: operation.event.status,
        }
        break
      }
      case 'effect':
      case 'sugarCrush':
        break
    }
  }
  return { occupants: [...occupants.values()], layers, hud }
}

function stateKey(state: RecordingState): string {
  return JSON.stringify({
    occupants: [...state.occupants].map(({ id, cell, appearance }) => ({ id, cell, appearance })).sort((first, second) => first.id - second.id),
    layers: state.layers,
    hud: state.hud,
  })
}

describe('presentation plan structural replay', () => {
  it('keeps planned state deltas in event order for multilayer campaign turns', () => {
    const cases = [
      ['level-3', 0, 6],
      ['level-36', 0, 11],
      ['level-44', 0, 12],
      ['level-52', 0, 3],
      ['level-55', 65, 30],
      ['level-82', 0, 16],
      ['level-84', 0, 7],
    ] as const

    for (const [levelId, seedOffset, maxMoves] of cases) {
      const level = levels.find(entry => entry.id === levelId)
      expect(level).toBeDefined()
      if (!level) continue
      let game = createGame(level.seed + seedOffset, level)
      for (let moveIndex = 0; moveIndex < maxMoves && game.status === 'playing'; moveIndex++) {
        const command = chooseMove(game)
        expect(command).toBeDefined()
        if (!command) break
        const turn = resolveSwapTurn(game, command)
        const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
        expect(stateKey(replayPlan(plan)), `${levelId} seed offset ${seedOffset} move ${moveIndex}`).toBe(stateKey(plan.final))
        game = turn.game
      }
      if (levelId === 'level-55') expect(game.status).toBe('won')
    }
  })
})
