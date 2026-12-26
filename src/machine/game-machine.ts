import { assign, setup } from 'xstate'

import {
  type BoosterCommand,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
  spendBooster,
  submitBooster,
} from '../domain/boosters'
import { createGame } from '../domain/core'
import { gameplayRules } from '../domain/gameplay-rules'
import type { OccupantReference, SwapCommand } from '../domain/interaction'
import { advanceResolution, createResolution, enqueueCommand, type Resolution } from '../domain/resolution'
import type { Level } from '../levels/schema'

export type GameMachineInput = Readonly<{ level: Level; boosters?: BoosterInventory }>
type BoosterReceipt = Readonly<{ sequence: number; booster: BoosterId }>
type Context = {
  resolution: Resolution
  selected: OccupantReference | null
  generation: number
  boosters: BoosterInventory
  boosterReceipts: readonly BoosterReceipt[]
  boosterError: BoosterRejection | null
}
type Event =
  | { type: 'SWAP'; command: SwapCommand }
  | { type: 'PRESS'; reference: OccupantReference }
  | { type: 'USE_BOOSTER'; command: BoosterCommand }
  | { type: 'SYNC_BOOSTERS'; boosters: BoosterInventory }
  | { type: 'TICK' }
  | { type: 'RESTART'; seed: number }

function submit(resolution: Resolution, command: SwapCommand): Resolution {
  return advanceResolution(enqueueCommand(resolution, command), resolution.queue.tick, gameplayRules)
}

function selectable(resolution: Resolution, reference: OccupantReference): boolean {
  const occupant = resolution.game.board[reference.index]
  return resolution.game.status === 'playing' && !!occupant && !occupant.armed && occupant.id === reference.id && !resolution.moving.has(reference.id) && !resolution.game.overlay[reference.index]
}

export const gameMachine = setup({ types: { context: {} as Context, events: {} as Event, input: {} as GameMachineInput } }).createMachine({
  context: ({ input }) => ({
    resolution: createResolution(createGame(Date.now(), input.level)),
    selected: null,
    generation: 0,
    boosters: input.boosters ?? emptyBoosterInventory,
    boosterReceipts: [],
    boosterError: null,
  }),
  on: {
    RESTART: {
      actions: assign(({ context, event }) => ({
        resolution: createResolution(createGame(event.seed, context.resolution.game.level)),
        selected: null,
        generation: context.generation + 1,
        boosterError: null,
      })),
    },
    TICK: {
      actions: assign(({ context }) => {
        const resolution = advanceResolution(context.resolution, context.resolution.queue.tick + 1, gameplayRules)
        const selected = context.selected && selectable(resolution, context.selected) ? context.selected : null
        return { resolution, selected }
      }),
    },
    SWAP: {
      actions: assign(({ context, event }) => ({
        resolution: submit(context.resolution, event.command),
        selected: null,
        boosterError: null,
      })),
    },
    PRESS: {
      actions: assign(({ context, event }) => {
        const { resolution, selected } = context
        const reference = event.reference
        const occupant = resolution.game.board[reference.index]
        if (!selectable(resolution, reference) || !occupant) return {}
        const active = selected && selectable(resolution, selected) ? selected : null
        if (!active) {
          if (occupant.special) return { resolution: submit(resolution, { first: reference, second: reference }), selected: null, boosterError: null }
          return { selected: reference }
        }
        if (active.id === reference.id) return { selected: null }
        return { resolution: submit(resolution, { first: active, second: reference }), selected: null, boosterError: null }
      }),
    },
    USE_BOOSTER: {
      actions: assign(({ context, event }) => {
        const submission = submitBooster(context.resolution, event.command, context.boosters, gameplayRules)
        if (!submission.accepted) return { boosterError: submission.reason }
        return {
          resolution: submission.resolution,
          selected: null,
          boosters: spendBooster(context.boosters, event.command.booster),
          boosterError: null,
          boosterReceipts: [
            ...context.boosterReceipts,
            {
              sequence: (context.boosterReceipts.at(-1)?.sequence ?? 0) + 1,
              booster: event.command.booster,
            },
          ],
        }
      }),
    },
    SYNC_BOOSTERS: {
      actions: assign(({ event }) => ({ boosters: event.boosters })),
    },
  },
})
