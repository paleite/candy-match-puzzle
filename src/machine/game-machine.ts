import { assign, setup } from 'xstate'

import {
  type BoosterCommand,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
  spendBooster,
} from '../domain/boosters'
import { createGame, type Game, size } from '../domain/core'
import { isSelectableOccupant } from '../domain/eligibility'
import { type OccupantReference, type SwapCommand } from '../domain/interaction'
import { resolveBoosterTurn, resolveSwapTurn,type TurnRecording } from '../domain/recording'
import type { Level } from '../levels/schema'

export type GameMachineInput = Readonly<{ level: Level; boosters?: BoosterInventory; game?: Game }>
type BoosterReceipt = Readonly<{ sequence: number; booster: BoosterId }>
type Context = {
  game: Game
  recording: TurnRecording | null
  presenting: boolean
  turn: number
  selected: OccupantReference | null
  generation: number
  boosters: BoosterInventory
  boosterReceipts: readonly BoosterReceipt[]
  boosterError: BoosterRejection | null
}
type Event =
  | { type: 'SWAP'; command: SwapCommand }
  | { type: 'PRESS'; reference: OccupantReference }
  | { type: 'CLEAR_SELECTION' }
  | { type: 'USE_BOOSTER'; command: BoosterCommand }
  | { type: 'SYNC_BOOSTERS'; boosters: BoosterInventory }
  | { type: 'PRESENTATION_COMPLETE'; attempt: number; turn: number }
  | { type: 'RESTART'; seed: number; game?: Game }

const idle = new Set<number>()

function selectable(game: Game, reference: OccupantReference): boolean {
  return game.status === 'playing' && isSelectableOccupant(game, reference.index, reference.id, idle)
}

export const gameMachine = setup({ types: { context: {} as Context, events: {} as Event, input: {} as GameMachineInput } }).createMachine({
  context: ({ input }) => ({
    game: input.game ?? createGame(Date.now(), input.level),
    recording: null,
    presenting: false,
    turn: 0,
    selected: null,
    generation: 0,
    boosters: input.boosters ?? emptyBoosterInventory,
    boosterReceipts: [],
    boosterError: null,
  }),
  on: {
    RESTART: {
      actions: assign(({ context, event }) => ({
        game: event.game ?? createGame(event.seed, context.game.level),
        recording: null,
        presenting: false,
        turn: 0,
        selected: null,
        generation: context.generation + 1,
        boosterError: null,
      })),
    },
    SWAP: {
      actions: assign(({ context, event }) => {
        if (context.presenting || context.game.status !== 'playing') return {}
        const resolved = resolveSwapTurn(context.game, event.command)
        return {
          game: resolved.game,
          recording: resolved.recording,
          presenting: true,
          turn: context.turn + 1,
          selected: null,
          boosterError: null,
        }
      }),
    },
    PRESS: {
      actions: assign(({ context, event }) => {
        if (context.presenting) return {}
        const { game, selected } = context
        const reference = event.reference
        const occupant = game.board[reference.index]
        if (!selectable(game, reference) || !occupant) return {}
        const active = selected && selectable(game, selected) ? selected : null
        if (!active) return { selected: reference }
        if (active.id === reference.id) return { selected: null }
        const adjacent = Math.abs(active.index % size - reference.index % size)
          + Math.abs(Math.floor(active.index / size) - Math.floor(reference.index / size)) === 1
        // A distant tap moves the selection instead of attempting a doomed swap.
        if (!adjacent) return { selected: reference }
        const resolved = resolveSwapTurn(game, { first: active, second: reference })
        return {
          game: resolved.game,
          recording: resolved.recording,
          presenting: true,
          turn: context.turn + 1,
          selected: null,
          boosterError: null,
        }
      }),
    },
    CLEAR_SELECTION: {
      actions: assign(({ context }) => context.presenting ? {} : { selected: null }),
    },
    USE_BOOSTER: {
      actions: assign(({ context, event }) => {
        if (context.presenting) return { boosterError: 'busy' as const }
        const result = resolveBoosterTurn(context.game, event.command, context.boosters)
        if (!result.accepted) return { boosterError: result.reason }
        return {
          game: result.game,
          recording: result.recording,
          presenting: true,
          turn: context.turn + 1,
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
    PRESENTATION_COMPLETE: {
      actions: assign(({ context, event }) => {
        if (!context.presenting || event.attempt !== context.generation || event.turn !== context.turn) return {}
        return { presenting: false, recording: null }
      }),
    },
    SYNC_BOOSTERS: {
      actions: assign(({ event }) => ({ boosters: event.boosters })),
    },
  },
})
