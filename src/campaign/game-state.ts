import { z } from 'zod'

import type { Game } from '../domain/core'
import { deriveItemRng } from '../domain/random'
import type { Level } from '../levels/schema'

const SpecialSchema = z.enum(['horizontal', 'vertical', 'wrapped', 'bomb', 'fish'])
const TemporaryWrappedSchema = z.object({
  kind: z.literal('wrapped'),
  countdown: z.number().int().min(0).max(10),
  radius: z.number().int().min(1).max(5),
  sourceId: z.number().int().positive(),
  createdTick: z.number().int().nonnegative(),
  causes: z.array(z.number().int().nonnegative()),
}).strict()
const CandySchema = z.object({
  id: z.number().int().positive(),
  color: z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange']),
  special: SpecialSchema.optional(),
  licorice: z.literal(true).optional(),
  temporary: TemporaryWrappedSchema.optional(),
}).strict().refine(candy => {
  const kinds = [candy.special !== undefined, candy.licorice !== undefined, candy.temporary !== undefined].filter(Boolean).length
  return kinds <= 1
}, { message: 'Candy may only have one kind of special state' })
const MtRandomStateSchema = z.object({
  seed: z.number().int().min(0).max(4294967295),
  index: z.number().int().min(0).max(624),
  words: z.array(z.number().int().min(0).max(4294967295)).length(624),
}).strict()
const SwapCellDescriptorSchema = z.object({
  index: z.number().int().min(0).max(63),
  occupantId: z.number().int().positive(),
  x: z.number().int().min(0).max(7),
  y: z.number().int().min(0).max(7),
}).strict()
const SwapDescriptorSchema = z.object({
  from: SwapCellDescriptorSchema,
  to: SwapCellDescriptorSchema,
  axis: z.enum(['horizontal', 'vertical']),
  failed: z.boolean(),
}).strict()

export const GameStateSchema = z.object({
  board: z.array(CandySchema.nullable()).length(64),
  jelly: z.array(z.number().int().min(0).max(2)).length(64),
  frosting: z.array(z.number().int().min(0).max(5)).length(64),
  chocolate: z.array(z.boolean()).length(64),
  overlay: z.array(z.number().int().min(0).max(2)).length(64),
  seed: z.number().int().min(0).max(4294967295),
  itemRng: MtRandomStateSchema.optional(),
  lastSwap: SwapDescriptorSchema.nullable().optional(),
  nextId: z.number().int().positive(),
  moves: z.number().int().min(0).max(1000),
  remaining: z.number().int().min(0).max(500),
  score: z.number().int().min(0),
  shuffles: z.number().int().min(0),
}).strict().superRefine((state, context) => {
  const ids = new Set<number>()
  for (const candy of state.board) {
    if (!candy) continue
    if (candy.id >= state.nextId) context.addIssue({ code: 'custom', path: ['board'], message: 'Candy id must be below nextId' })
    if (ids.has(candy.id)) context.addIssue({ code: 'custom', path: ['board'], message: 'Candy ids must be unique' })
    ids.add(candy.id)
  }
})

export type GameStateSnapshot = z.infer<typeof GameStateSchema>

export function snapshotFromGame(game: Game): GameStateSnapshot {
  return {
    board: game.board.map(candy => {
      if (candy === null) return null
      if (candy.special !== undefined) return { id: candy.id, color: candy.color, special: candy.special }
      if (candy.licorice !== undefined) return { id: candy.id, color: candy.color, licorice: true as const }
      if (candy.temporary !== undefined) return { id: candy.id, color: candy.color, temporary: { ...candy.temporary, causes: [...candy.temporary.causes] } }
      return { id: candy.id, color: candy.color }
    }),
    jelly: [...game.jelly],
    frosting: [...game.frosting],
    chocolate: [...game.chocolate],
    overlay: [...game.overlay],
    seed: game.seed,
    itemRng: { seed: game.itemRng.seed, index: game.itemRng.index, words: [...game.itemRng.words] },
    lastSwap: game.lastSwap ? {
      from: { ...game.lastSwap.from },
      to: { ...game.lastSwap.to },
      axis: game.lastSwap.axis,
      failed: game.lastSwap.failed,
    } : null,
    nextId: game.nextId,
    moves: game.moves,
    remaining: game.remaining,
    score: game.score,
    shuffles: game.shuffles,
  }
}

export function gameFromState(snapshot: GameStateSnapshot, level: Level): Game {
  return {
    board: snapshot.board.map(candy => {
      if (!candy) return null
      if (candy.special !== undefined) return { id: candy.id, color: candy.color, special: candy.special }
      if (candy.licorice !== undefined) return { id: candy.id, color: candy.color, licorice: true }
      if (candy.temporary !== undefined) return { id: candy.id, color: candy.color, temporary: { ...candy.temporary, causes: [...candy.temporary.causes] } }
      return { id: candy.id, color: candy.color }
    }),
    level,
    jelly: [...snapshot.jelly],
    frosting: [...snapshot.frosting],
    chocolate: [...snapshot.chocolate],
    overlay: [...snapshot.overlay],
    seed: snapshot.seed,
    itemRng: snapshot.itemRng ? { seed: snapshot.itemRng.seed, index: snapshot.itemRng.index, words: [...snapshot.itemRng.words] } : deriveItemRng(snapshot.seed),
    lastSwap: snapshot.lastSwap ?? null,
    nextId: snapshot.nextId,
    moves: snapshot.moves,
    remaining: snapshot.remaining,
    score: snapshot.score,
    result: null,
    shuffles: snapshot.shuffles,
    status: 'playing',
  }
}
