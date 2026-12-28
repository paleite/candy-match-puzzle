import type { StarThresholds } from '../levels/schema'
import type { Color,Game } from './core'
import { isTemporaryWrapped } from './eligibility'
import type { Special } from './specials'

export type StarCount = 0 | 1 | 2 | 3

export type ObjectiveState = Readonly<{
  targetColor: Color
  targetRemaining: number
  jellyRemaining: number
  frostingRemaining: number
}>

export type AttemptResult = Readonly<{
  levelId: string
  score: number
  stars: StarCount
  movesRemaining: number
}>

export const scorePoints = {
  candyRemoval: 20,
  specialRemoval: 60,
  jellyLayer: 40,
  frostingLayer: 60,
  overlayLayer: 30,
  chocolate: 50,
  specialActivation: {
    horizontal: 30,
    vertical: 30,
    wrapped: 50,
    bomb: 80,
    fish: 30,
  },
  specialCreation: {
    horizontal: 40,
    vertical: 40,
    wrapped: 60,
    bomb: 80,
    fish: 40,
  },
} as const satisfies {
  candyRemoval: number
  specialRemoval: number
  jellyLayer: number
  frostingLayer: number
  overlayLayer: number
  chocolate: number
  specialActivation: Record<Special, number>
  specialCreation: Record<Special, number>
}

export function awardScore(game: Game, points: number): Game {
  if (game.status !== 'playing') return game
  if (!Number.isSafeInteger(points) || points < 0) throw new RangeError('Invalid score increment: ' + points)
  const score = game.score + points
  if (!Number.isSafeInteger(score)) throw new RangeError('Score exceeds safe integer range')
  return { ...game, score }
}

function layerLoss(before: readonly number[], after: readonly number[]): number {
  return before.reduce((total, layers, index) => total + Math.max(0, layers - (after[index] ?? 0)), 0)
}

export function scoreDamage(before: Game, after: Game, removedIds: ReadonlySet<number>): Game {
  let points = 0
  for (const occupant of before.board) {
    if (!occupant || !removedIds.has(occupant.id)) continue
    points += occupant.special || isTemporaryWrapped(occupant) ? scorePoints.specialRemoval : scorePoints.candyRemoval
  }
  points += layerLoss(before.jelly, after.jelly) * scorePoints.jellyLayer
  points += layerLoss(before.frosting, after.frosting) * scorePoints.frostingLayer
  points += layerLoss(before.overlay, after.overlay) * scorePoints.overlayLayer
  for (let index = 0; index < before.chocolate.length; index++) {
    if (before.chocolate[index] && !after.chocolate[index]) points += scorePoints.chocolate
  }
  return awardScore(after, points)
}

export function starsForWin(score: number, thresholds: StarThresholds): 1 | 2 | 3 {
  const normalized = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0
  if (normalized >= thresholds[1]) return 3
  if (normalized >= thresholds[0]) return 2
  return 1
}

export function objectiveState(game: Game): ObjectiveState {
  return {
    targetColor: game.level.targetColor,
    targetRemaining: Math.max(0, game.remaining),
    jellyRemaining: game.jelly.reduce((total, layers) => total + layers, 0),
    frostingRemaining: game.frosting.reduce((total, layers) => total + layers, 0),
  }
}

export function objectivesComplete(objectives: ObjectiveState): boolean {
  return objectives.targetRemaining === 0 && objectives.jellyRemaining === 0 && objectives.frostingRemaining === 0
}

export function objectiveShortfall(objectives: ObjectiveState): number {
  return objectives.targetRemaining + objectives.jellyRemaining + objectives.frostingRemaining
}

export function objectiveTotal(level: Game['level']): number {
  return level.targetCount
    + level.jelly.reduce((total, layers) => total + layers, 0)
    + level.frosting.reduce((total, layers) => total + layers, 0)
}

export function finalizeAttempt(game: Game, status: Exclude<Game['status'], 'playing'>): Game {
  if (game.status !== 'playing') return game
  const result: AttemptResult = {
    levelId: game.level.id,
    score: game.score,
    stars: status === 'won' ? starsForWin(game.score, game.level.starThresholds) : 0,
    movesRemaining: game.moves,
  }
  return { ...game, status, result }
}

export function attemptResult(game: Game): AttemptResult {
  if (game.result) return game.result
  return {
    levelId: game.level.id,
    score: game.score,
    stars: game.status === 'won' ? starsForWin(game.score, game.level.starThresholds) : 0,
    movesRemaining: game.moves,
  }
}
