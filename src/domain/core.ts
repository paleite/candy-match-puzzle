import { levels } from '../levels/campaign'
import type { Level } from '../levels/schema'
import { drainResolution } from './drain-resolution'
import { gameplayRules, hasLegalCommand } from './gameplay-rules'
import type { StoredIdleSamples } from './lifecycle'
import type { MatchEligibilityConfig } from './match-eligibility'
import { deriveItemRng, type MtRandomState } from './random'
import { createResolution, enqueueCommand } from './resolution'
import { type AttemptResult, finalizeAttempt } from './scoring'
import { spawnDispensers } from './spawn'
import { groups, type Special } from './specials'
import { applyTransport, planTransport } from './transport'

export const size = 8
export const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type Color = typeof colors[number]

/** Metadata for the temporary color occupant replacing a removed wrapped candy. */
export type TemporaryWrapped = Readonly<{
  kind: 'wrapped'
  countdown: number
  radius: number
  sourceId: number
  createdTick: number
  causes: readonly number[]
}>

export type TemporaryWrappedRequest = Readonly<{
  index: number
  color: Color
  radius: number
  sourceId: number
  causes?: readonly number[]
}>

export type SwapCellDescriptor = Readonly<{ index: number; occupantId: number; x: number; y: number }>

/** Persistent last-swap context retained across cascade match checks. */
export type SwapDescriptor = Readonly<{
  from: SwapCellDescriptor
  to: SwapCellDescriptor
  axis: 'horizontal' | 'vertical'
  failed: boolean
}>

export type Candy = { id: number; color: Color } & (
  | { special?: Special; licorice?: undefined; temporary?: undefined }
  | { special?: undefined; licorice: true; temporary?: undefined }
  | { special?: undefined; licorice?: undefined; temporary: TemporaryWrapped }
)

export type Board = readonly (Candy | null)[]
export type Game = {
  board: Board
  level: Level
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  overlay: readonly number[]
  seed: number
  itemRng: MtRandomState
  lastSwap: SwapDescriptor | null
  nextId: number
  moves: number
  remaining: number
  score: number
  result: AttemptResult | null
  shuffles: number
  status: 'playing' | 'won' | 'lost' | 'failed'
  /** Present only for the experimental age-gated match model. */
  matchEligibility?: MatchEligibilityConfig
  lifecycle?: StoredIdleSamples
  /**
   * Cached native CBoard+0x48 all-idle flag. The native constructor starts it
   * at 0 (board active); only a later refresh can mark it idle. Persisting it
   * on Game keeps the cache alive across resolution passes and turns.
   */
  boardAllIdle?: boolean
}
export type MoveResult = { game: Game; frames: Board[] }
export function matches(board: Board): Set<number> { return new Set(groups(board, size).flatMap(group => group.cells)) }
export function createGame(seed: number, level: Level = levels[0]!): Game {
  const normalizedSeed = seed >>> 0
  let game: Game = {
    board: Array<Candy | null>(64).fill(null),
    level,
    jelly: [...level.jelly],
    frosting: [...level.frosting],
    chocolate: [...level.chocolate],
    overlay: [...level.overlay],
    seed: normalizedSeed,
    itemRng: deriveItemRng(normalizedSeed),
    lastSwap: null,
    nextId: 1,
    moves: level.moves,
    remaining: level.targetCount,
    score: 0,
    result: null,
    shuffles: 0,
    status: 'playing',
  }
  // Four-color levels need more deterministic attempts to find a match-free opening.
  for (let attempt = 0; attempt < 4096; attempt++) {
    game = { ...game, board: Array<Candy | null>(64).fill(null) }
    for (let pass = 0; pass < 4096; pass++) {
      const transfers = planTransport(game, new Set())
      const spawned = spawnDispensers(createResolution({ ...game, board: applyTransport(game.board, transfers) })).game
      const changed = transfers.length > 0 || spawned.nextId !== game.nextId
      game = spawned
      if (!changed) break
    }
    game = { ...game, board: game.board.map((candy, index) => candy && level.licorice[index] ? { id: candy.id, color: candy.color, licorice: true } : candy) }
    if (!matches(game.board).size && hasLegalCommand(game) && level.licorice.every((required, index) => !required || game.board[index]?.licorice)) return game
  }
  return finalizeAttempt(game, 'failed')
}
export function move(game: Game, first: number, second: number): MoveResult {
  const left = game.board[first], right = game.board[second]
  if (!left || !right) return { game, frames: [] }
  const result = drainResolution(enqueueCommand(createResolution(game), { first: { index: first, id: left.id }, second: { index: second, id: right.id } }), gameplayRules)
  return { game: result.game, frames: result.game === game ? [] : [result.game.board] }
}
