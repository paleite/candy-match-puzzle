import { assign, setup } from 'xstate'

import { createGame } from '../domain/core'
import { gameplayRules } from '../domain/gameplay-rules'
import type { OccupantReference, SwapCommand } from '../domain/interaction'
import { advanceResolution, createResolution, enqueueCommand, type Resolution } from '../domain/resolution'
import type { Level } from '../levels/schema'
type Context = { resolution: Resolution; selected: OccupantReference | null; generation: number }
type Event = { type: 'SWAP'; command: SwapCommand } | { type: 'PRESS'; reference: OccupantReference } | { type: 'TICK' } | { type: 'RESTART'; seed: number }
function submit(resolution: Resolution, command: SwapCommand) { return advanceResolution(enqueueCommand(resolution, command), resolution.queue.tick, gameplayRules) }
export const gameMachine = setup({ types: { context: {} as Context, events: {} as Event, input: {} as Level } }).createMachine({
  context: ({ input }) => ({ resolution: createResolution(createGame(Date.now(), input)), selected: null, generation: 0 }),
  on: {
    RESTART: { actions: assign(({ context, event }) => ({ resolution: createResolution(createGame(event.seed, context.resolution.game.level)), selected: null, generation: context.generation + 1 })) },
    TICK: { actions: assign(({ context }) => ({ resolution: advanceResolution(context.resolution, context.resolution.queue.tick + 1, gameplayRules) })) },
    SWAP: { actions: assign(({ context, event }) => ({ resolution: submit(context.resolution, event.command), selected: null })) },
    PRESS: { actions: assign(({ context, event }) => {
      const { resolution, selected } = context
      const reference = event.reference
      const occupant = resolution.game.board[reference.index]
      if (!occupant || occupant.armed || occupant.id !== reference.id || resolution.moving.has(reference.id) || resolution.game.overlay[reference.index]) return {}
      if (!selected && occupant.special) return { resolution: submit(resolution, { first: reference, second: reference }), selected: null }
      if (!selected) return { selected: reference }
      if (selected.id === reference.id) return { selected: null }
      return { resolution: submit(resolution, { first: selected, second: reference }), selected: null }
    }) },
  },
})
