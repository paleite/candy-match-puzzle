import { levels } from '../levels/campaign'
import type { CandyModifier } from '../levels/features'
import type { Level } from '../levels/schema'
import { drainResolution } from './drain-resolution'
import { createFeatureState, type FeatureState,isFeatureHardBlocked } from './feature-state'
import { gameplayRules, hasLegalCommand } from './gameplay-rules'
import { type BoardGeometry, cellCount, geometryOfTopology } from './geometry'
import type { StoredIdleSamples } from './lifecycle'
import type { MatchEligibilityConfig } from './match-eligibility'
import { deriveItemRng, type MtRandomState } from './random'
import { createResolution, enqueueCommand } from './resolution'
import { type AttemptResult, finalizeAttempt } from './scoring'
import { spawnDispensers } from './spawn'
import { groups, type Special } from './specials'
import { applyTransport, planTransport } from './transport'

/** Legacy default board edge; new code derives dimensions from level topology. */
export const size = 8
export const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type Color = typeof colors[number]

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

export type Candy = {
  id: number
  color: Color
  special?: Special
  licorice?: true
  temporary?: TemporaryWrapped
  modifier?: CandyModifier
  bombCountdown?: number
}

export type IngredientKind = 'gummi' | 'sprinks'
export type IngredientOccupant = Readonly<{
  id: number
  kind: 'ingredient'
  ingredient: IngredientKind
  /** Placeholder color so ingredient occupants remain structurally assignable to Candy for legacy consumers; never used for matching or rendering. */
  color: Color
  special?: never
  licorice?: never
  temporary?: never
  modifier?: CandyModifier
  bombCountdown?: number
}>
export type BoardOccupant = Candy | IngredientOccupant
export type Board = readonly (BoardOccupant | null)[]

export function isIngredient(occupant: BoardOccupant | null | undefined): occupant is IngredientOccupant {
  return !!occupant && 'kind' in occupant
}

export function isCandy(occupant: BoardOccupant | null | undefined): occupant is Candy {
  return !!occupant && !isIngredient(occupant)
}

export function levelGeometry(level: Pick<Level, 'topology'>): BoardGeometry {
  return geometryOfTopology(level.topology)
}

export function gameGeometry(game: Pick<Game, 'level'>): BoardGeometry {
  return levelGeometry(game.level)
}

export function gameCellCount(game: Pick<Game, 'level'>): number {
  return cellCount(gameGeometry(game))
}

export type Game = {
  board: Board
  level: Level
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  overlay: readonly number[]
  features: FeatureState
  timeRemaining?: number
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

export function matches(board: Board, columns = size, rows = columns): Set<number> {
  return new Set(groups(board, columns, rows).flatMap(group => group.cells))
}

export function applyInitialFeatures(game: Game): Game {
  const cells = cellCount(geometryOfTopology(game.level.topology))
  const board = [...game.board]
  let nextId = game.nextId
  const fill = (index: number): Candy => {
    const occupant = board[index]
    if (isCandy(occupant)) return occupant
    const created: Candy = { id: nextId++, color: 'red' }
    board[index] = created
    return created
  }
  for (const piece of game.level.initialPieces ?? []) {
    if (piece.cell >= cells) continue
    if (isFeatureHardBlocked(game.features, piece.cell) || game.frosting[piece.cell] || game.chocolate[piece.cell]) continue
    const occupant = board[piece.cell]
    if (isIngredient(occupant)) continue
    const base = isCandy(occupant) ? occupant : fill(piece.cell)
    board[piece.cell] = {
      ...base,
      ...(piece.color ? { color: piece.color } : {}),
      ...(piece.special ? { special: piece.special } : {}),
      ...(piece.modifier ? { modifier: piece.modifier } : {}),
      ...(piece.bombCountdown !== undefined ? { bombCountdown: piece.bombCountdown } : {}),
    }
  }
  for (const spec of game.level.features?.candyModifiers ?? []) {
    if (spec.cell >= cells) continue
    const occupant = board[spec.cell]
    if (isCandy(occupant)) board[spec.cell] = { ...occupant, modifier: spec.modifier }
    else if (occupant === null) board[spec.cell] = { ...fill(spec.cell), modifier: spec.modifier }
  }
  for (const spec of game.level.features?.candyBombs ?? []) {
    if (spec.cell >= cells) continue
    const occupant = board[spec.cell]
    if (isCandy(occupant)) board[spec.cell] = { ...occupant, bombCountdown: spec.countdown }
    else if (occupant === null) board[spec.cell] = { ...fill(spec.cell), bombCountdown: spec.countdown }
  }
  for (const spec of game.level.features?.ingredients ?? []) {
    if (spec.cell >= cells) continue
    board[spec.cell] = { id: nextId++, kind: 'ingredient', ingredient: spec.kind, color: 'red' }
  }
  return {
    ...game,
    board,
    nextId,
    ...(game.level.features?.timeLimit !== undefined ? { timeRemaining: game.level.features.timeLimit } : {}),
  }
}

export function createGame(seed: number, level: Level = levels[0]!): Game {
  const normalizedSeed = seed >>> 0
  const geometry = levelGeometry(level)
  const cells = cellCount(geometry)
  let game: Game = {
    board: Array<BoardOccupant | null>(cells).fill(null),
    level,
    jelly: [...level.jelly],
    frosting: [...level.frosting],
    chocolate: [...level.chocolate],
    overlay: [...level.overlay],
    features: createFeatureState(level),
    ...(level.features?.timeLimit !== undefined ? { timeRemaining: level.features.timeLimit } : {}),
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
    game = { ...game, board: Array<BoardOccupant | null>(cells).fill(null) }
    for (let pass = 0; pass < 4096; pass++) {
      const transfers = planTransport(game, new Set())
      const spawned = spawnDispensers(createResolution({ ...game, board: applyTransport(game.board, transfers) })).game
      const changed = transfers.length > 0 || spawned.nextId !== game.nextId
      game = spawned
      if (!changed) break
    }
    game = applyInitialFeatures(game)
    game = {
      ...game,
      board: game.board.map((occupant, index) => isCandy(occupant) && level.licorice[index] ? { ...occupant, licorice: true as const } : occupant),
    }
    const blockedExists = game.board.some((occupant, index) => occupant && isFeatureHardBlocked(game.features, index))
    const licoriceSatisfied = level.licorice.every((required, index) => {
      if (!required) return true
      const cell = game.board[index]
      return isCandy(cell) && cell.licorice === true
    })
    if (!blockedExists && !matches(game.board, geometry.columns, geometry.rows).size && hasLegalCommand(game) && licoriceSatisfied) return game
  }
  return finalizeAttempt(game, 'failed')
}

export function move(game: Game, first: number, second: number): MoveResult {
  const left = game.board[first], right = game.board[second]
  if (!left || !right) return { game, frames: [] }
  const result = drainResolution(enqueueCommand(createResolution(game), { first: { index: first, id: left.id }, second: { index: second, id: right.id } }), gameplayRules)
  return { game: result.game, frames: result.game === game ? [] : [result.game.board] }
}
