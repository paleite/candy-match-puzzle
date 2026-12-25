import type { Level } from '../levels/schema'
import { assign, setup } from 'xstate'
import { createGame, move, type Game, type Board } from '../domain/core'
type Context = { game: Game; frames: Board[]; selected: number | null; revision: number }
type Event = { type: 'SWAP'; first: number; second: number } | { type: 'PRESS'; index: number } | { type: 'PRESENTED'; revision: number } | { type: 'RESTART'; seed: number }
export const gameMachine = setup({
  types: { context: {} as Context, events: {} as Event, input: {} as Level },
}).createMachine({
  context: ({ input }) => ({ game: createGame(Date.now(), input), frames: [], selected: null, revision: 0 }),
  initial: 'ready',
  on: { RESTART: { target: '.ready', actions: assign(({ context, event }) => ({ game: createGame(event.seed, context.game.level), frames: [], selected: null, revision: context.revision + 1 })) } },
  states: {
    ready: {
      on: { SWAP: { target: 'resolve', actions: assign(({ context, event }) => { const result = move(context.game, event.first, event.second); return { game: result.game, frames: result.frames, selected: null, revision: context.revision + 1 } }) }, PRESS: [
        { guard: ({ context }) => context.game.status !== 'playing' },
        { guard: ({ context, event }) => context.selected === null && !!context.game.board[event.index]?.special, target: 'resolve', actions: assign(({ context, event }) => { const result = move(context.game, event.index, event.index); return { game: result.game, frames: result.frames, revision: context.revision + 1 } }) },
        { guard: ({ context }) => context.selected === null, actions: assign({ selected: ({ event }) => event.index }) },
        { guard: ({ context, event }) => context.selected === event.index, actions: assign({ selected: null }) },
        { target: 'resolve', actions: assign(({ context, event }) => {
          const result = move(context.game, context.selected!, event.index)
          return { game: result.game, frames: result.frames, selected: result.frames.length ? null : event.index, revision: context.revision + 1 }
        }) },
      ] },
    },
    resolve: { always: [{ guard: ({ context }) => context.frames.length > 0, target: 'presenting' }, { target: 'ready' }] },
    presenting: { on: { PRESENTED: { guard: ({ context, event }) => context.revision === event.revision, target: 'ready', actions: assign({ frames: [] }) } } },
  },
})
