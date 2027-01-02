import { type Game, isCandy } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { type BoardGeometry,geometryOfTopology } from '../domain/geometry'
import type { SwapCommand } from '../domain/interaction'
import { objectiveState } from '../domain/scoring'
import { groups, type Special } from '../domain/specials'
import { legalSwapCommands } from './legal-swaps'
import type { PolicyName } from './types'

const SPECIAL_ACTIVATION_SCORES: Readonly<Record<Special, number>> = {
  horizontal: 10,
  vertical: 10,
  wrapped: 16,
  bomb: 34,
  fish: 14,
}

const SPECIAL_CREATION_SCORES: Readonly<Record<Special, number>> = {
  horizontal: 14,
  vertical: 14,
  wrapped: 22,
  bomb: 34,
  fish: 18,
}

function neighborCells(index: number, geometry: BoardGeometry): number[] {
  const column = index % geometry.columns
  const neighbors: number[] = []
  if (column > 0) neighbors.push(index - 1)
  if (column + 1 < geometry.columns) neighbors.push(index + 1)
  if (index >= geometry.columns) neighbors.push(index - geometry.columns)
  if (index + geometry.columns < geometry.rows * geometry.columns) neighbors.push(index + geometry.columns)
  return neighbors
}

function comboPairScore(left: Special, right: Special): number {
  if (left === 'bomb' && right === 'bomb') return 520
  if (left === 'bomb' || right === 'bomb') return 420
  const pair = new Set([left, right])
  if (left === 'wrapped' && right === 'wrapped') return 390
  if (pair.has('wrapped') && (pair.has('horizontal') || pair.has('vertical'))) return 360
  if ((left === 'horizontal' || left === 'vertical') && (right === 'horizontal' || right === 'vertical')) return 330
  if (pair.has('fish') && pair.has('wrapped')) return 310
  if (pair.has('fish') && (pair.has('horizontal') || pair.has('vertical'))) return 300
  if (pair.has('fish') && left === right) return 290
  return 240
}

function directionalAnchorScore(game: Game, anchor: number): number {
  const columns = geometryOfTopology(game.level.topology).columns
  const row = Math.floor(anchor / columns)
  const column = anchor % columns
  let score = 0
  for (let index = 0; index < game.board.length; index++) {
    const indexRow = Math.floor(index / columns)
    const indexColumn = index % columns
    if (indexRow !== row && indexColumn !== column) continue
    const occupant = game.board[index]
    if (game.level.topology.playable[index] === false) continue
    if (isCandy(occupant) && occupant.color === game.level.targetColor && !occupant.licorice && occupant.special !== 'bomb') score += 2
    if ((game.jelly[index] ?? 0) > 0) score += 1
    if ((game.frosting[index] ?? 0) > 0) score += 1
    if (game.chocolate[index]) score += 1
    if (game.overlay[index]) score += 1
    if (isCandy(occupant) && occupant.special) score += 1
  }
  return score
}

function objectiveUnits(game: Game): number {
  const state = objectiveState(game)
  return state.targetRemaining + state.jellyRemaining + state.frostingRemaining
}

function scoreCommand(game: Game, command: SwapCommand, mode: 'greedy' | 'special'): number {
  const first = command.first.index
  const second = command.second.index
  const left = game.board[first]
  const right = game.board[second]
  if (!isCandy(left) || !isCandy(right)) return Number.NEGATIVE_INFINITY
  const board = [...game.board]
  board[first] = right
  board[second] = left
  const geometry = geometryOfTopology(game.level.topology)
  let score = 0
  const matched = groups(board, geometry.columns, geometry.rows)
  const affected = new Set<number>()
  for (const group of matched) {
    score += group.cells.length * (mode === 'special' ? 6 : 5)
    if (group.cells.includes(first) || group.cells.includes(second)) score += mode === 'special' ? 8 : 4
    if (group.special) score += SPECIAL_CREATION_SCORES[group.special] * (mode === 'special' ? 3 : 1)
    for (const cell of group.cells) {
      affected.add(cell)
      const occupant = board[cell]
      if (isCandy(occupant) && occupant.special) score += SPECIAL_ACTIVATION_SCORES[occupant.special] * (mode === 'special' ? 2 : 1)
      if (game.remaining > 0 && isCandy(occupant) && occupant.color === game.level.targetColor && !occupant.licorice && occupant.special !== 'bomb') {
        score += mode === 'special' ? 9 : 7
      }
      for (const neighbor of neighborCells(cell, geometry)) {
        if (game.frosting[neighbor] ?? 0) affected.add(neighbor)
        if (game.chocolate[neighbor]) affected.add(neighbor)
        const neighborOccupant = board[neighbor]
        if (isCandy(neighborOccupant) && neighborOccupant.licorice) affected.add(neighbor)
      }
    }
  }
  for (const cell of affected) {
    score += (game.jelly[cell] ?? 0) * 3
    score += (game.frosting[cell] ?? 0) * 3
    score += (game.overlay[cell] ?? 0) * 2
    if (game.chocolate[cell]) score += 4
  }
  if (left.special && right.special) {
    const pair = comboPairScore(left.special, right.special)
    const directional = directionalAnchorScore(game, second)
    if (mode === 'special') score += pair * 4 + directional * 3
    else score += pair + directional
  } else if (left.special || right.special) {
    const special = left.special ?? right.special!
    const partner = left.special ? right : left
    const ordinaryPartner = !partner.special && !partner.licorice && !isTemporaryWrapped(partner)
    if (special === 'bomb' && ordinaryPartner) {
      const count = game.board.filter(occupant =>
        isCandy(occupant) && !occupant.licorice && occupant.special !== 'bomb' && !isTemporaryWrapped(occupant) && occupant.color === partner.color,
      ).length
      score += (mode === 'special' ? 180 : 60) + count * 6
    } else if (special === 'fish' && ordinaryPartner) {
      score += (mode === 'special' ? 140 : 45) + objectiveUnits(game) * 4
    } else if (mode === 'special') {
      score += SPECIAL_ACTIVATION_SCORES[special] * 2
    }
  }
  if (mode === 'special') {
    for (const cell of [first, second]) {
      const occupant = board[cell]
      if (isCandy(occupant) && occupant.special) score += 8
      for (const neighbor of neighborCells(cell, geometry)) {
        const neighborOccupant = board[neighbor]
        if (isCandy(neighborOccupant) && neighborOccupant.special) score += 4
      }
    }
  }
  return score
}

export function choosePolicyCommand(game: Game, policy: PolicyName, randomValue: number): SwapCommand | undefined {
  const commands = legalSwapCommands(game)
  if (!commands.length) return undefined
  if (policy === 'random') {
    const choose = Math.min(commands.length - 1, Math.max(0, Math.floor(randomValue * commands.length)))
    return commands[choose]
  }
  let best = commands[0]!
  let bestScore = Number.NEGATIVE_INFINITY
  for (const command of commands) {
    const score = scoreCommand(game, command, policy)
    if (score > bestScore) {
      best = command
      bestScore = score
    }
  }
  return best
}
