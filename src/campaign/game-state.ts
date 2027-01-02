import { z } from 'zod'

import { type BoardOccupant, type Game, isIngredient } from '../domain/core'
import { createFeatureState } from '../domain/feature-state'
import { deriveItemRng } from '../domain/random'
import { CandyModifierSchema } from '../levels/features'
import type { Level } from '../levels/schema'

const ColorSchema = z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange'])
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
  color: ColorSchema,
  special: SpecialSchema.optional(),
  licorice: z.literal(true).optional(),
  temporary: TemporaryWrappedSchema.optional(),
  modifier: CandyModifierSchema.optional(),
  bombCountdown: z.number().int().min(0).max(99).optional(),
}).strict().refine(candy => {
  const kinds = [candy.special !== undefined, candy.licorice !== undefined, candy.temporary !== undefined].filter(Boolean).length
  return kinds <= 1
}, { message: 'Candy may only have one kind of special state' })
const IngredientSchema = z.object({
  id: z.number().int().positive(),
  kind: z.literal('ingredient'),
  ingredient: z.enum(['gummi', 'sprinks']),
  color: ColorSchema,
}).strict()
const BoardCellSchema = z.union([CandySchema, IngredientSchema])
const MtRandomStateSchema = z.object({
  seed: z.number().int().min(0).max(4294967295),
  index: z.number().int().min(0).max(624),
  words: z.array(z.number().int().min(0).max(4294967295)).length(624),
}).strict()
const SwapCellDescriptorSchema = z.object({
  index: z.number().int().min(0),
  occupantId: z.number().int().positive(),
  x: z.number().int().min(0).max(23),
  y: z.number().int().min(0).max(23),
}).strict()
const SwapDescriptorSchema = z.object({
  from: SwapCellDescriptorSchema,
  to: SwapCellDescriptorSchema,
  axis: z.enum(['horizontal', 'vertical']),
  failed: z.boolean(),
}).strict()

export const GameStateSchema = z.object({
  rows: z.number().int().min(1).max(24).optional(),
  columns: z.number().int().min(1).max(24).optional(),
  board: z.array(BoardCellSchema.nullable()),
  jelly: z.array(z.number().int().min(0).max(2)),
  frosting: z.array(z.number().int().min(0).max(5)),
  chocolate: z.array(z.boolean()),
  overlay: z.array(z.number().int().min(0).max(2)),
  seed: z.number().int().min(0).max(4294967295),
  itemRng: MtRandomStateSchema.optional(),
  lastSwap: SwapDescriptorSchema.nullable().optional(),
  nextId: z.number().int().positive(),
  moves: z.number().int().min(0).max(1000),
  remaining: z.number().int().min(0).max(500),
  score: z.number().int().min(0),
  shuffles: z.number().int().min(0),
}).strict().superRefine((state, context) => {
  const rows = state.rows ?? 8
  const columns = state.columns ?? 8
  const cells = rows * columns
  for (const key of ['board', 'jelly', 'frosting', 'chocolate', 'overlay'] as const) {
    if (state[key].length !== cells) context.addIssue({ code: 'custom', path: [key], message: `${key} must have ${cells} cells` })
  }
  if ((state.rows === undefined) !== (state.columns === undefined)) context.addIssue({ code: 'custom', path: ['rows'], message: 'rows and columns must be provided together' })
  const ids = new Set<number>()
  for (const occupant of state.board) {
    if (!occupant) continue
    if (occupant.id >= state.nextId) context.addIssue({ code: 'custom', path: ['board'], message: 'Occupant id must be below nextId' })
    if (ids.has(occupant.id)) context.addIssue({ code: 'custom', path: ['board'], message: 'Occupant ids must be unique' })
    ids.add(occupant.id)
  }
  if (state.lastSwap) {
    for (const descriptor of [state.lastSwap.from, state.lastSwap.to]) {
      if (descriptor.index >= cells) context.addIssue({ code: 'custom', path: ['lastSwap'], message: 'lastSwap index is outside the board' })
      if (descriptor.x >= columns || descriptor.y >= rows) context.addIssue({ code: 'custom', path: ['lastSwap'], message: 'lastSwap coordinates are outside the board' })
    }
  }
})

export type GameStateSnapshot = z.infer<typeof GameStateSchema>

function snapshotOccupant(cell: BoardOccupant): GameStateSnapshot['board'][number] {
  if (isIngredient(cell)) return { ...cell }
  const base = {
    id: cell.id,
    color: cell.color,
    ...(cell.modifier ? { modifier: cell.modifier } : {}),
    ...(cell.bombCountdown !== undefined ? { bombCountdown: cell.bombCountdown } : {}),
  }
  if (cell.special !== undefined) return { ...base, special: cell.special }
  if (cell.licorice !== undefined) return { ...base, licorice: true as const }
  if (cell.temporary !== undefined) return { ...base, temporary: { ...cell.temporary, causes: [...cell.temporary.causes] } }
  return base
}

export function snapshotFromGame(game: Game): GameStateSnapshot {
  const rows = game.level.topology.rows
  const columns = game.level.topology.columns
  const board: (BoardOccupant | null)[] = game.board.map(cell => cell === null ? null : snapshotOccupant(cell))
  return {
    ...(rows !== 8 || columns !== 8 ? { rows, columns } : {}),
    board: board as GameStateSnapshot['board'],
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
    board: snapshot.board.map(cell => cell ? snapshotOccupant(cell) : null),
    level,
    jelly: [...snapshot.jelly],
    frosting: [...snapshot.frosting],
    chocolate: [...snapshot.chocolate],
    overlay: [...snapshot.overlay],
    features: createFeatureState(level),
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
