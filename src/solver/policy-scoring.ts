import { planColorBombActivation } from '../domain/color-bomb'
import { planCombination } from '../domain/combinations'
import { type Board, type Candy, type Game, isCandy } from '../domain/core'
import { areaCells } from '../domain/effects'
import { canBeRemovedByEffect, isTemporaryWrapped } from '../domain/eligibility'
import { geometryOfTopology } from '../domain/geometry'
import { createSwapDescriptor, type SwapCommand } from '../domain/interaction'
import { deriveItemRng } from '../domain/random'
import { objectiveState } from '../domain/scoring'
import { fishCandidates, matchDamageEffect, specialCells } from '../domain/special-effects'
import { creationSpecial, groups, type Special } from '../domain/specials'

/** Visible policy input: hidden RNG, allocation, result and shuffle counters are structurally absent. */
export type VisiblePolicyGame = Omit<Game, 'seed' | 'itemRng' | 'nextId' | 'result' | 'shuffles'>

export type SpecialCounts = Readonly<Partial<Record<Special, number>>>

export type ObjectiveProgress = Readonly<{
  target: number
  jelly: number
  frosting: number
  chocolate: number
  overlay: number
  licorice: number
}>

export type ComboKind =
  | 'double-bomb'
  | 'bomb-wrapped'
  | 'bomb-striped'
  | 'bomb-fish'
  | 'double-wrapped'
  | 'wrapped-striped'
  | 'striped-striped'
  | 'fish-wrapped'
  | 'fish-striped'
  | 'double-fish'
  | 'other'

export type CombinationEvaluation = Readonly<{
  kind: ComboKind
  score: number
  progress: ObjectiveProgress
  conversions: number
  temporaryWrapped: number
  fish: number
  footprintCells: number
}>

export type VisibleEvaluation = Readonly<{
  progress: ObjectiveProgress
  creations: SpecialCounts
  conversions: SpecialCounts
  activations: SpecialCounts
  preservedSpecials: number
  matchCells: number
  combo?: CombinationEvaluation
  specialScore: number
  combinationScore: number
}>

const NO_SUPPRESS: ReadonlySet<number> = new Set()
const ZERO_COUNTS: Record<Special, number> = { horizontal: 0, vertical: 0, wrapped: 0, bomb: 0, fish: 0 }
export const SPECIAL_TYPES: readonly Special[] = ['horizontal', 'vertical', 'wrapped', 'bomb', 'fish']

const SPECIAL_CREATION_VALUE: Readonly<Record<Special, number>> = {
  horizontal: 2500,
  vertical: 2500,
  wrapped: 4000,
  bomb: 5200,
  fish: 3000,
}

const SPECIAL_ACTIVATION_VALUE: Readonly<Record<Special, number>> = {
  horizontal: 650,
  vertical: 650,
  wrapped: 1000,
  bomb: 1400,
  fish: 850,
}

const PRESERVATION_VALUE = 25

const COMBO_BASE: Readonly<Record<ComboKind, number>> = {
  'double-bomb': 6000,
  'bomb-wrapped': 5200,
  'bomb-striped': 5000,
  'bomb-fish': 4800,
  'double-wrapped': 4600,
  'wrapped-striped': 4400,
  'striped-striped': 3800,
  'fish-wrapped': 3600,
  'fish-striped': 3400,
  'double-fish': 3200,
  other: 2800,
}

/** Project authoritative state onto the fields visible policies may inspect. */
export function visiblePolicyState(game: Game): VisiblePolicyGame {
  return {
    board: game.board,
    level: game.level,
    jelly: game.jelly,
    frosting: game.frosting,
    chocolate: game.chocolate,
    overlay: game.overlay,
    features: game.features,
    lastSwap: game.lastSwap,
    moves: game.moves,
    remaining: game.remaining,
    score: game.score,
    status: game.status,
    ...(game.matchEligibility ? { matchEligibility: game.matchEligibility } : {}),
    ...(game.lifecycle ? { lifecycle: game.lifecycle } : {}),
    ...(game.boardAllIdle !== undefined ? { boardAllIdle: game.boardAllIdle } : {}),
  }
}

function maxOccupantId(board: Board): number {
  let maximum = 0
  for (const occupant of board) if (occupant && occupant.id > maximum) maximum = occupant.id
  return maximum
}

/** Independent hypothetical future state; never reads the authoritative hidden RNG or allocation streams. */
export function syntheticScenario(state: VisiblePolicyGame, seed: number): Game {
  const normalized = seed >>> 0
  return {
    ...state,
    seed: normalized,
    itemRng: deriveItemRng(normalized),
    nextId: maxOccupantId(state.board) + 1,
    result: null,
    shuffles: 0,
  }
}

export function countsFromRecord(counts: Readonly<Record<Special, number>>): SpecialCounts {
  const result: Partial<Record<Special, number>> = {}
  for (const special of SPECIAL_TYPES) {
    const value = counts[special]
    if (value > 0) result[special] = value
  }
  return result
}

function invertedCounts(counts: SpecialCounts): Record<Special, number> {
  return {
    horizontal: counts.horizontal ?? 0,
    vertical: counts.vertical ?? 0,
    wrapped: counts.wrapped ?? 0,
    bomb: counts.bomb ?? 0,
    fish: counts.fish ?? 0,
  }
}

export function objectiveUnits(progress: ObjectiveProgress): number {
  return progress.target + progress.jelly + progress.frosting
}

export function totalProgressUnits(progress: ObjectiveProgress): number {
  return objectiveUnits(progress) + progress.chocolate + progress.overlay + progress.licorice
}

function addProgress(left: ObjectiveProgress, right: ObjectiveProgress): ObjectiveProgress {
  return {
    target: left.target + right.target,
    jelly: left.jelly + right.jelly,
    frosting: left.frosting + right.frosting,
    chocolate: left.chocolate + right.chocolate,
    overlay: left.overlay + right.overlay,
    licorice: left.licorice + right.licorice,
  }
}

function scaleProgress(progress: ObjectiveProgress, factor: number): ObjectiveProgress {
  return {
    target: progress.target * factor,
    jelly: progress.jelly * factor,
    frosting: progress.frosting * factor,
    chocolate: progress.chocolate * factor,
    overlay: progress.overlay * factor,
    licorice: progress.licorice * factor,
  }
}

export function classifyCombination(left: Special, right: Special): ComboKind {
  const pair = new Set<Special>([left, right])
  const isStripe = (special: Special) => special === 'horizontal' || special === 'vertical'
  if (left === 'bomb' && right === 'bomb') return 'double-bomb'
  if (pair.has('bomb')) {
    if (pair.has('fish')) return 'bomb-fish'
    if (pair.has('wrapped')) return 'bomb-wrapped'
    if ([...pair].some(isStripe)) return 'bomb-striped'
    return 'other'
  }
  if (left === 'fish' && right === 'fish') return 'double-fish'
  if (pair.has('fish')) {
    if (pair.has('wrapped')) return 'fish-wrapped'
    if ([...pair].some(isStripe)) return 'fish-striped'
    return 'other'
  }
  if (left === 'wrapped' && right === 'wrapped') return 'double-wrapped'
  if (pair.has('wrapped') && [...pair].some(isStripe)) return 'wrapped-striped'
  if (isStripe(left) && isStripe(right)) return 'striped-striped'
  return 'other'
}

type Tracker = {
  direct: (index: number, suppress?: ReadonlySet<number>) => void
  adjacent: (index: number) => void
  convert: (index: number, special: Special) => void
  progress: () => ObjectiveProgress
  activations: () => SpecialCounts
  activatedIds: () => ReadonlySet<number>
  removedCells: () => ReadonlySet<number>
}

function createProgressTracker(state: VisiblePolicyGame, board: Board): Tracker {
  let remaining = Math.max(0, state.remaining)
  const jelly = [...state.jelly]
  const frosting = [...state.frosting]
  const chocolate = [...state.chocolate]
  const overlay = [...state.overlay]
  const cells = [...board]
  const activated = new Set<number>()
  const activationCounts = { ...ZERO_COUNTS }
  const removed = new Set<number>()
  const progress: { target: number; jelly: number; frosting: number; chocolate: number; overlay: number; licorice: number } = {
    target: 0, jelly: 0, frosting: 0, chocolate: 0, overlay: 0, licorice: 0,
  }

  return {
    direct(index, suppress = NO_SUPPRESS) {
      const occupant = cells[index]
      const blocked = (overlay[index] ?? 0) > 0
      if (isCandy(occupant) && occupant.special && !blocked && !activated.has(occupant.id) && !suppress.has(occupant.id)) {
        activated.add(occupant.id)
        activationCounts[occupant.special]++
      }
      if (blocked) {
        overlay[index]! -= 1
        progress.overlay += 1
      } else if (occupant && isCandy(occupant) && canBeRemovedByEffect(occupant)) {
        cells[index] = null
        removed.add(index)
        if (occupant.licorice) progress.licorice += 1
        if (!occupant.licorice && occupant.special !== 'bomb' && occupant.color === state.level.targetColor && remaining > 0) {
          remaining -= 1
          progress.target += 1
        }
      }
      if ((frosting[index] ?? 0) > 0) {
        frosting[index]! -= 1
        progress.frosting += 1
      }
      if (chocolate[index]) {
        chocolate[index] = false
        progress.chocolate += 1
      }
      if ((jelly[index] ?? 0) > 0) {
        jelly[index]! -= 1
        progress.jelly += 1
      }
    },
    adjacent(index) {
      const occupant = cells[index]
      if (isCandy(occupant) && occupant.licorice) {
        cells[index] = null
        removed.add(index)
        progress.licorice += 1
      }
      if ((frosting[index] ?? 0) > 0) {
        frosting[index]! -= 1
        progress.frosting += 1
      }
      if (chocolate[index]) {
        chocolate[index] = false
        progress.chocolate += 1
      }
    },
    convert(index, special) {
      const occupant = cells[index]
      if (!isCandy(occupant)) return
      cells[index] = { ...occupant, special }
    },
    progress() {
      return { ...progress }
    },
    activations() {
      return countsFromRecord(activationCounts)
    },
    activatedIds() {
      return activated
    },
    removedCells() {
      return removed
    },
  }
}

function swappedBoard(state: VisiblePolicyGame, command: SwapCommand): Board | undefined {
  const board = [...state.board]
  const left = board[command.first.index]
  const right = board[command.second.index]
  if (!left || !right) return undefined
  board[command.first.index] = right
  board[command.second.index] = left
  return board
}

function estimateCellsProgress(state: VisiblePolicyGame, board: Board, cells: readonly number[]): ObjectiveProgress {
  const tracker = createProgressTracker(state, board)
  for (const index of cells) tracker.direct(index)
  return tracker.progress()
}

function fishExpectedProgress(
  state: VisiblePolicyGame,
  board: Board,
  excluded: ReadonlySet<number>,
  impact?: Special,
): ObjectiveProgress {
  const view = { ...state, board } as unknown as Game
  const candidates = fishCandidates(view, excluded)
  if (!candidates.length) return { target: 0, jelly: 0, frosting: 0, chocolate: 0, overlay: 0, licorice: 0 }
  let total: ObjectiveProgress = { target: 0, jelly: 0, frosting: 0, chocolate: 0, overlay: 0, licorice: 0 }
  for (const target of candidates) {
    const hitCells = impact === undefined || impact === 'fish'
      ? [target]
      : specialCells(view, target, impact, state.level.targetColor)
    total = addProgress(total, estimateCellsProgress(state, board, hitCells))
  }
  return scaleProgress(total, 1 / candidates.length)
}

function sumCounts(counts: SpecialCounts): number {
  return SPECIAL_TYPES.reduce((total, special) => total + (counts[special] ?? 0), 0)
}

function creationValue(counts: SpecialCounts): number {
  return SPECIAL_TYPES.reduce((total, special) => total + (counts[special] ?? 0) * SPECIAL_CREATION_VALUE[special], 0)
}

function activationValue(counts: SpecialCounts): number {
  return SPECIAL_TYPES.reduce((total, special) => total + (counts[special] ?? 0) * SPECIAL_ACTIVATION_VALUE[special], 0)
}

function combinationScoreOf(progress: ObjectiveProgress, kind: ComboKind, conversions: number, temporaryWrapped: number, fish: number): number {
  return COMBO_BASE[kind]
    + objectiveUnits(progress) * 120
    + (progress.chocolate + progress.overlay + progress.licorice) * 45
    + conversions * 90
    + temporaryWrapped * 140
    + fish * 120
}

function evaluateCombinationCommand(
  state: VisiblePolicyGame,
  command: SwapCommand,
  board: Board,
  left: Candy,
  right: Candy,
): VisibleEvaluation {
  const geometry = geometryOfTopology(state.level.topology)
  const swapped: VisiblePolicyGame = { ...state, board }
  const swappedGame = swapped as unknown as Game
  const plan = planCombination(swappedGame, command.first.index, command.second.index)
  const kind = classifyCombination(left.special!, right.special!)
  const suppressed = new Set([left.id, right.id])
  const tracker = createProgressTracker(state, board)
  const conversionIndices: number[] = []
  const conversions = { ...ZERO_COUNTS }
  for (const conversion of plan.conversions) {
    conversions[conversion.special]++
    const index = board.findIndex(occupant => occupant?.id === conversion.occupantId)
    if (index >= 0) conversionIndices.push(index)
  }
  const conversionSet = new Set(conversionIndices)
  let footprintCells = 0
  for (const footprint of plan.footprints) {
    for (const index of footprint) {
      footprintCells += 1
      if (!conversionSet.has(index)) tracker.direct(index, suppressed)
    }
  }
  for (const conversion of plan.conversions) {
    const index = board.findIndex(occupant => occupant?.id === conversion.occupantId)
    if (index < 0) continue
    tracker.convert(index, conversion.special)
    tracker.direct(index)
  }
  let progress = tracker.progress()
  let fish = 0
  for (const entry of plan.fish) {
    fish += 1
    const excluded = new Set<number>([command.first.index, command.second.index])
    progress = addProgress(progress, fishExpectedProgress(state, board, excluded, entry))
  }
  for (const request of plan.temporaryWrapped) {
    const cells = areaCells(geometry.rows, geometry.columns, request.index, request.radius)
      .filter(index => state.level.topology.playable[index])
    progress = addProgress(progress, estimateCellsProgress(state, board, cells))
  }
  const conversionsCount = sumCounts(countsFromRecord(conversions))
  const combo: CombinationEvaluation = {
    kind,
    progress,
    conversions: conversionsCount,
    temporaryWrapped: plan.temporaryWrapped.length,
    fish,
    footprintCells,
    score: combinationScoreOf(progress, kind, conversionsCount, plan.temporaryWrapped.length, fish),
  }
  const activations = { ...ZERO_COUNTS }
  activations[left.special!]++
  activations[right.special!]++
  const preservedSpecials = Math.max(0, state.board.filter(occupant => isCandy(occupant) && occupant.special).length - 2)
  return {
    progress,
    creations: {},
    conversions: countsFromRecord(conversions),
    activations: countsFromRecord(activations),
    preservedSpecials,
    matchCells: 0,
    combo,
    specialScore: combo.score + progress.chocolate * 15 + progress.overlay * 10 + progress.licorice * 8 + preservedSpecials * PRESERVATION_VALUE,
    combinationScore: combo.score,
  }
}

/** Score one legal swap using visible state only. Never reads RNG, seed, allocation or result fields. */
export function evaluateVisibleCommand(state: VisiblePolicyGame, command: SwapCommand): VisibleEvaluation {
  const board = swappedBoard(state, command)
  if (!board) {
    return {
      progress: { target: 0, jelly: 0, frosting: 0, chocolate: 0, overlay: 0, licorice: 0 },
      creations: {}, conversions: {}, activations: {}, preservedSpecials: 0, matchCells: 0,
      specialScore: Number.NEGATIVE_INFINITY, combinationScore: Number.NEGATIVE_INFINITY,
    }
  }
  const left = state.board[command.first.index]!
  const right = state.board[command.second.index]!
  if (isCandy(left) && isCandy(right) && left.special && right.special) return evaluateCombinationCommand(state, command, board, left, right)

  const geometry = geometryOfTopology(state.level.topology)
  const swapped: VisiblePolicyGame = { ...state, board }
  const view = swapped as unknown as Game
  const tracker = createProgressTracker(state, board)
  const matchGroups = groups(board, geometry.columns, geometry.rows)
  const creations = { ...ZERO_COUNTS }
  const descriptor = createSwapDescriptor(command, false, geometry.columns)
  let matchCells = 0
  for (const group of matchGroups) {
    matchCells += group.cells.length
    const created = creationSpecial(group, descriptor)
    if (created) creations[created]++
    const effect = matchDamageEffect(view, group.cells)
    for (const index of effect.cells) tracker.direct(index)
    for (const index of effect.adjacent ?? []) tracker.adjacent(index)
  }

  const leftCandy = isCandy(left) ? left : undefined
  const rightCandy = isCandy(right) ? right : undefined
  const specialOccupant = leftCandy?.special ?? rightCandy?.special
  const partner = leftCandy?.special ? right : left
  const anchor = leftCandy?.special ? command.second.index : command.first.index
  let extraProgress: ObjectiveProgress = { target: 0, jelly: 0, frosting: 0, chocolate: 0, overlay: 0, licorice: 0 }
  const activations = { ...invertedCounts(tracker.activations()) }
  const extraActivatedIds = new Set<number>()
  if (specialOccupant === 'bomb' || specialOccupant === 'fish') {
    const partnerCandy = isCandy(partner) ? partner : undefined
    const ordinaryPartner = partnerCandy !== undefined && !partnerCandy.special && !partnerCandy.licorice && !isTemporaryWrapped(partnerCandy)
    const matchedAnchor = matchGroups.some(group => group.cells.includes(anchor))
    if (partnerCandy && ordinaryPartner && (specialOccupant === 'bomb' || !matchedAnchor)) {
      const occupant = board[anchor]
      if (occupant) extraActivatedIds.add(occupant.id)
      if (specialOccupant === 'bomb') {
        const plan = planColorBombActivation(view, anchor, partnerCandy.color)
        const suppress = new Set([plan.occupantId])
        tracker.direct(anchor, suppress)
        const targets = new Set(plan.targetIds)
        for (const [index, target] of board.entries()) {
          if (target && targets.has(target.id)) tracker.direct(index, suppress)
        }
        activations.bomb += 1
      } else {
        tracker.direct(anchor)
        const excluded = new Set<number>([anchor, ...matchGroups.flatMap(group => group.cells)])
        extraProgress = fishExpectedProgress(state, board, excluded)
        activations.fish += 1
      }
    }
  }
  const progress = addProgress(tracker.progress(), extraProgress)
  const activationCounts = countsFromRecord(activations)
  const creationCounts = countsFromRecord(creations)
  const activatedIds = new Set([...tracker.activatedIds(), ...extraActivatedIds])
  let preservedSpecials = 0
  for (const occupant of state.board) if (isCandy(occupant) && occupant.special && !activatedIds.has(occupant.id)) preservedSpecials++
  const progressScore = objectiveUnits(progress) * 25
    + progress.chocolate * 15
    + progress.overlay * 10
    + progress.licorice * 8
  const specialScore = creationValue(creationCounts)
    + activationValue(activationCounts)
    + preservedSpecials * PRESERVATION_VALUE
    + progressScore
    + matchCells
  const combinationScore = objectiveUnits(progress) * 100
    + (progress.chocolate + progress.overlay + progress.licorice) * 40
    + creationValue(creationCounts) * 0.3
    + activationValue(activationCounts) * 0.2
    + preservedSpecials * 5
  return {
    progress,
    creations: creationCounts,
    conversions: {},
    activations: countsFromRecord(activations),
    preservedSpecials,
    matchCells,
    specialScore,
    combinationScore,
  }
}

/** Potential of a visible board to hold or expose a strong special pair. */
export function specialPairPotential(state: VisiblePolicyGame): number {
  const columns = geometryOfTopology(state.level.topology).columns
  const specials: { index: number; special: Special }[] = []
  for (let index = 0; index < state.board.length; index++) {
    const occupant = state.board[index]
    if (isCandy(occupant) && occupant.special && (state.overlay[index] ?? 0) === 0) specials.push({ index, special: occupant.special })
  }
  let best = 0
  for (let left = 0; left < specials.length; left++) {
    for (let right = left + 1; right < specials.length; right++) {
      const leftEntry = specials[left]!
      const rightEntry = specials[right]!
      const distance = Math.abs(Math.floor(leftEntry.index / columns) - Math.floor(rightEntry.index / columns))
        + Math.abs((leftEntry.index % columns) - (rightEntry.index % columns))
      if (distance > 2) continue
      const base = COMBO_BASE[classifyCombination(leftEntry.special, rightEntry.special)]
      const factor = distance === 1 ? 0.75 : 0.2
      const value = base * factor
      if (value > best) best = value
    }
  }
  return best
}

export function comboKindOfMove(state: VisiblePolicyGame, command: SwapCommand): ComboKind | undefined {
  const left = state.board[command.first.index]
  const right = state.board[command.second.index]
  if (!isCandy(left) || !isCandy(right) || !left.special || !right.special) return undefined
  return classifyCombination(left.special, right.special)
}

export function progressionUnitsFromStates(before: VisiblePolicyGame, after: VisiblePolicyGame): ObjectiveProgress {
  const beforeState = objectiveState(before as unknown as Game)
  const afterState = objectiveState(after as unknown as Game)
  const beforeChocolate = before.chocolate.filter(Boolean).length
  const afterChocolate = after.chocolate.filter(Boolean).length
  const beforeOverlay = before.overlay.reduce((total, layers) => total + layers, 0)
  const afterOverlay = after.overlay.reduce((total, layers) => total + layers, 0)
  const licorice = (board: Board) => board.filter(occupant => isCandy(occupant) && occupant.licorice).length
  return {
    target: Math.max(0, beforeState.targetRemaining - afterState.targetRemaining),
    jelly: Math.max(0, beforeState.jellyRemaining - afterState.jellyRemaining),
    frosting: Math.max(0, beforeState.frostingRemaining - afterState.frostingRemaining),
    chocolate: Math.max(0, beforeChocolate - afterChocolate),
    overlay: Math.max(0, beforeOverlay - afterOverlay),
    licorice: Math.max(0, licorice(before.board) - licorice(after.board)),
  }
}
