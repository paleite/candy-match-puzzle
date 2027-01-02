import type { BoosterInventory } from '../domain/boosters'
import { type BoardOccupant, colors, type Game, isCandy, isIngredient } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { cellCount as cellCountOf, geometryOfTopology } from '../domain/geometry'
import type { Resolution } from '../domain/resolution'
import { objectivesComplete, objectiveState, starsForWin } from '../domain/scoring'
import { groups, type Special } from '../domain/specials'
import { TEMPORARY_WRAPPED_TICKS } from '../domain/temporary-wrapped'
import { type Level,LevelSchema } from '../levels/schema'
import { hasLegalSwap } from './legal-swaps'
import type {
  DeferredSummary,
  InvariantId,
  InvariantViolation,
  OwnerSummary,
  PendingEventSummary,
  ResolutionSummary,
  SugarCrushSummary,
} from './types'

const SPECIALS: Readonly<Record<string, true>> = { horizontal: true, vertical: true, wrapped: true, bomb: true, fish: true }
const COLOR_NAMES: Readonly<Record<string, true>> = Object.fromEntries(colors.map(color => [color, true]))
const STATUSES: Readonly<Record<string, true>> = { playing: true, won: true, lost: true, failed: true }
const MODES: Readonly<Record<string, true>> = { baseline: true, shadow: true, 'age-gate': true }
const SUGAR_CRUSH_PHASES: Readonly<Record<string, true>> = { intro: true, moves: true, specials: true, post: true }
const EVENT_PHASES: Readonly<Record<string, true>> = { arrival: true, match: true, transport: true, input: true, terminal: true, stability: true }

export function phaseOfResolution(state: Resolution): string {
  if (state.game.status !== 'playing') return `terminal-${state.game.status}`
  if (state.sugarCrush) return `sugar-crush-${state.sugarCrush.phase}`
  if (state.moving.size > 0 || state.settling.size > 0) return 'transport'
  const [next] = state.queue.pending
  if (next) return next.phase
  return 'settled'
}

/** Validate the immutable level definition boundary (topology, blocker grids, weights). */
export function checkLevelDefinition(level: Level): InvariantViolation[] {
  const parsed = LevelSchema.safeParse(level)
  if (parsed.success) return []
  return parsed.error.issues.map(issue => ({
    invariant: 'board-dimensions-topology' as const,
    message: `level definition invalid at ${issue.path.join('.') || '<root>'}: ${issue.message}`,
  }))
}

function integerInRange(value: unknown, minimum: number, maximum: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum
}

export type GameStructureOptions = Readonly<{ seenIds?: ReadonlySet<number> }>

/** Structural and blocker invariants that must hold for every authoritative board snapshot. */
export function checkGameStructure(game: Game, level: Level, options: GameStructureOptions = {}): InvariantViolation[] {
  const violations: InvariantViolation[] = []
  const add = (invariant: InvariantId, message: string): void => { violations.push({ invariant, message }) }
  const cellCount = cellCountOf(geometryOfTopology(level.topology))
  if (game.level.id !== level.id) add('board-dimensions-topology', `game level id ${game.level.id} does not match ${level.id}`)
  if (game.board.length !== cellCount) add('board-dimensions-topology', `board length ${game.board.length} is not ${cellCount}`)
  if (game.jelly.length !== cellCount) add('board-dimensions-topology', `jelly length ${game.jelly.length} is not ${cellCount}`)
  if (game.frosting.length !== cellCount) add('board-dimensions-topology', `frosting length ${game.frosting.length} is not ${cellCount}`)
  if (game.chocolate.length !== cellCount) add('board-dimensions-topology', `chocolate length ${game.chocolate.length} is not ${cellCount}`)
  if (game.overlay.length !== cellCount) add('board-dimensions-topology', `overlay length ${game.overlay.length} is not ${cellCount}`)
  const topology = level.topology
  if (topology.playable.length !== cellCount) add('board-dimensions-topology', `topology playable length ${topology.playable.length} is not ${cellCount}`)
  if (!Number.isSafeInteger(game.nextId) || game.nextId < 1) add('unique-occupant-identities', `nextId ${String(game.nextId)} is invalid`)

  const seen = new Map<number, number>()
  for (const [cell, occupant] of game.board.entries()) {
    if (!occupant) continue
    if (!Number.isSafeInteger(occupant.id) || occupant.id < 1) {
      add('unique-occupant-identities', `cell ${cell} has invalid occupant id ${String(occupant.id)}`)
    } else {
      if (occupant.id >= game.nextId) add('unique-occupant-identities', `cell ${cell} id ${occupant.id} is not below nextId ${game.nextId}`)
      const previous = seen.get(occupant.id)
      if (previous !== undefined) add('unique-occupant-identities', `occupant id ${occupant.id} appears at cells ${previous} and ${cell}`)
      else seen.set(occupant.id, cell)
    }
    if (isCandy(occupant)) {
      if (COLOR_NAMES[occupant.color] !== true) add('occupant-cell-compatibility', `cell ${cell} occupant ${occupant.id} has invalid color ${String(occupant.color)}`)
      const kinds = [occupant.special !== undefined, occupant.licorice !== undefined, occupant.temporary !== undefined].filter(Boolean).length
      if (kinds > 1) add('occupant-cell-compatibility', `cell ${cell} occupant ${occupant.id} has conflicting special state kinds`)
      if (occupant.special !== undefined && SPECIALS[occupant.special] !== true) add('occupant-cell-compatibility', `cell ${cell} occupant ${occupant.id} has invalid special ${String(occupant.special)}`)
      const licoriceMarker: unknown = occupant.licorice
      if (licoriceMarker !== undefined && licoriceMarker !== true) add('occupant-cell-compatibility', `cell ${cell} occupant ${occupant.id} has invalid licorice marker`)
      if (occupant.temporary !== undefined) {
        const temporary = occupant.temporary
        const temporaryKind: string = temporary.kind
        if (temporaryKind !== 'wrapped') add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} temporary kind is ${temporaryKind}`)
        if (!integerInRange(temporary.countdown, 0, TEMPORARY_WRAPPED_TICKS)) add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} has invalid temporary countdown ${String(temporary.countdown)}`)
        if (!integerInRange(temporary.radius, 1, 5)) add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} has invalid temporary radius ${String(temporary.radius)}`)
        if (!integerInRange(temporary.sourceId, 1, Number.MAX_SAFE_INTEGER)) add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} has invalid temporary sourceId ${String(temporary.sourceId)}`)
        if (!integerInRange(temporary.createdTick, 0, Number.MAX_SAFE_INTEGER)) add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} has invalid temporary createdTick ${String(temporary.createdTick)}`)
        if (temporary.sourceId === occupant.id) add('temporary-wrapped-orphans', `cell ${cell} temporary occupant ${occupant.id} references itself as source`)
        if (options.seenIds && integerInRange(temporary.sourceId, 1, Number.MAX_SAFE_INTEGER) && !options.seenIds.has(temporary.sourceId)) {
          add('temporary-wrapped-orphans', `cell ${cell} temporary occupant ${occupant.id} references unseen source ${String(temporary.sourceId)}`)
        }
        let previousCause = -1
        for (const cause of temporary.causes) {
          if (!integerInRange(cause, 0, Number.MAX_SAFE_INTEGER)) {
            add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} temporary cause ${String(cause)} is invalid`)
            continue
          }
          if (cause <= previousCause) add('temporary-wrapped-orphans', `cell ${cell} occupant ${occupant.id} temporary causes are not strictly increasing`)
          previousCause = cause
        }
      }
    }
    if (topology.playable[cell] !== true) add('occupant-cell-compatibility', `cell ${cell} occupant ${occupant.id} occupies non-playable terrain`)
    if (game.chocolate[cell] === true) add('blocker-occupancy-consistency', `cell ${cell} occupant ${occupant.id} occupies chocolate`)
    if ((game.frosting[cell] ?? 0) > 0) add('blocker-occupancy-consistency', `cell ${cell} occupant ${occupant.id} occupies a frosted cell`)
  }

  for (let cell = 0; cell < cellCount; cell++) {
    const playable = topology.playable[cell] === true
    const jelly = game.jelly[cell] ?? 0
    const frosting = game.frosting[cell] ?? 0
    const overlay = game.overlay[cell] ?? 0
    const chocolate = game.chocolate[cell] ?? false
    if (!integerInRange(jelly, 0, 2)) add('blocker-occupancy-consistency', `cell ${cell} jelly ${String(jelly)} out of range`)
    if (!integerInRange(frosting, 0, 5)) add('blocker-occupancy-consistency', `cell ${cell} frosting ${String(frosting)} out of range`)
    if (!integerInRange(overlay, 0, 2)) add('blocker-occupancy-consistency', `cell ${cell} overlay ${String(overlay)} out of range`)
    if (typeof chocolate !== 'boolean') add('blocker-occupancy-consistency', `cell ${cell} chocolate is not boolean`)
    if (!playable && (jelly !== 0 || frosting !== 0 || overlay !== 0 || chocolate)) add('blocker-occupancy-consistency', `non-playable cell ${cell} has blockers or jelly`)
    if (chocolate && overlay > 0) add('blocker-occupancy-consistency', `cell ${cell} combines chocolate and overlay layers`)
  }

  if (!Number.isSafeInteger(game.moves) || game.moves < 0) add('objective-score-validity', `moves ${String(game.moves)} is invalid`)
  if (!Number.isSafeInteger(game.remaining) || game.remaining < 0 || game.remaining > level.targetCount) add('objective-score-validity', `remaining ${String(game.remaining)} out of range 0..${level.targetCount}`)
  if (!Number.isSafeInteger(game.score) || game.score < 0) add('objective-score-validity', `score ${String(game.score)} is invalid`)
  if (!Number.isSafeInteger(game.shuffles) || game.shuffles < 0) add('objective-score-validity', `shuffles ${String(game.shuffles)} is invalid`)
  if (STATUSES[game.status] !== true) add('terminal-state-consistency', `status ${String(game.status)} is invalid`)

  if (game.status === 'playing') {
    if (game.result !== null) add('terminal-state-consistency', 'playing game has a non-null result')
  } else if (game.result === null) {
    add('terminal-state-consistency', `${game.status} game has a null result`)
  } else {
    if (game.result.levelId !== level.id) add('terminal-state-consistency', `result levelId ${game.result.levelId} does not match ${level.id}`)
    if (game.result.score !== game.score) add('terminal-state-consistency', `result score ${game.result.score} does not match game score ${game.score}`)
    if (!integerInRange(game.result.stars, 0, 3)) add('terminal-state-consistency', `result stars ${String(game.result.stars)} is invalid`)
    if (!Number.isSafeInteger(game.result.movesRemaining) || game.result.movesRemaining < 0) add('terminal-state-consistency', `result movesRemaining ${String(game.result.movesRemaining)} is invalid`)
    if (game.status === 'won') {
      if (!objectivesComplete(objectiveState(game))) add('terminal-state-consistency', 'won game has incomplete objectives')
      if (game.result.stars !== starsForWin(game.score, level.starThresholds)) add('terminal-state-consistency', 'won presentation stars do not match score thresholds')
    } else {
      if (game.result.stars !== 0) add('terminal-state-consistency', `${game.status} game has nonzero stars`)
      if (game.status === 'lost') {
        if (game.moves !== 0) add('terminal-state-consistency', `lost game has ${game.moves} moves remaining`)
        if (objectivesComplete(objectiveState(game))) add('terminal-state-consistency', 'lost game has complete objectives')
      }
    }
  }

  if (game.matchEligibility !== undefined) {
    const config = game.matchEligibility
    if (MODES[config.mode] !== true) add('board-dimensions-topology', `invalid match eligibility mode ${String(config.mode)}`)
    if (!Number.isSafeInteger(config.threshold) || config.threshold < 1) add('board-dimensions-topology', `invalid match eligibility threshold ${String(config.threshold)}`)
  }
  if (game.boardAllIdle !== undefined && typeof game.boardAllIdle !== 'boolean') add('board-dimensions-topology', 'boardAllIdle must be boolean')
  if (game.lifecycle !== undefined) {
    const liveIds = new Set<number>()
    for (const occupant of game.board) if (occupant) liveIds.add(occupant.id)
    for (const [key, value] of Object.entries(game.lifecycle)) {
      const id = Number(key)
      if (!Number.isSafeInteger(id) || id < 1) add('board-dimensions-topology', `lifecycle key ${key} is invalid`)
      else if (!liveIds.has(id)) add('board-dimensions-topology', `lifecycle references non-live occupant ${id}`)
      if (value !== null && (!Number.isSafeInteger(value) || value < 0)) add('board-dimensions-topology', `lifecycle sample for ${key} is invalid`)
    }
  }
  return violations
}

/** Settled-board invariants (terminal-only checks are gated to this boundary). */
export function checkSettledGame(game: Game, level: Level): InvariantViolation[] {
  const violations: InvariantViolation[] = []
  const add = (invariant: InvariantId, message: string): void => { violations.push({ invariant, message }) }
  if (game.status === 'failed') {
    add('engine-failure', 'engine finalized the attempt as failed')
    return violations
  }
  const hasTemporary = game.board.some(occupant => isTemporaryWrapped(occupant))
  if (hasTemporary) add('temporary-wrapped-orphans', 'settled board still contains a temporary wrapped occupant')
  const geometry = geometryOfTopology(level.topology)
  const matchGroups = groups(game.board, geometry.columns, geometry.rows)
  if (matchGroups.length > 0) add('unresolved-matches-on-settled-board', `settled board has ${matchGroups.length} unresolved match group(s)`)
  if (game.status === 'playing') {
    if (objectivesComplete(objectiveState(game))) add('terminal-state-consistency', 'settled playing board has complete objectives without sugar crush')
    if (game.moves <= 0) add('terminal-state-consistency', `settled playing board has ${game.moves} moves remaining`)
    if (level.topology.playable.some(Boolean) && !hasLegalSwap(game)) add('legal-command-on-settled-board', 'settled playable board has no legal command')
  }
  return violations
}

export type ResolutionCheckOptions = Readonly<{
  level: Level
  seenIds: ReadonlySet<number>
  maxPendingEvents: number
}>

function summarizePendingEvent(event: Resolution['queue']['pending'][number]): PendingEventSummary {
  const payload = event.payload
  const base = { tick: event.tick, phase: event.phase, sequence: event.sequence, kind: payload.kind }
  switch (payload.kind) {
    case 'input':
      return { ...base, kind: 'input', commandKind: 'swap' }
    case 'arrival':
      return { ...base, kind: 'arrival', occupantId: payload.occupantId, destination: payload.destination }
    case 'match': {
      const request = payload.request
      return {
        ...base,
        kind: 'match',
        ...(request?.causes?.length ? { causes: [...request.causes] } : {}),
        ...(request?.swapCells ? { swapCells: [request.swapCells[0], request.swapCells[1]] as const } : {}),
      }
    }
    case 'transport':
      return { ...base, kind: 'transport' }
    case 'terminal':
      return { ...base, kind: 'terminal' }
    case 'stability':
      return { ...base, kind: 'stability' }
  }
}

export function summarizeResolution(state: Resolution): ResolutionSummary {
  const deferred: DeferredSummary[] = [...state.matchContext.deferred.values()].map(record => ({
    id: record.id,
    memberIds: [...record.memberIds],
    ...(record.gateMemberIds ? { gateMemberIds: [...record.gateMemberIds] } : {}),
    owners: record.owners.map(owner => ({ id: owner.id, causes: [...owner.causes] })),
  }))
  const pendingOwners: OwnerSummary[] = state.matchContext.pendingOwners.map(owner => ({ id: owner.id, causes: [...owner.causes] }))
  const sugarCrush: SugarCrushSummary | null = state.sugarCrush ? { ...state.sugarCrush } : null
  return {
    tick: state.queue.tick,
    phase: phaseOfResolution(state),
    moving: [...state.moving].sort((first, second) => first - second),
    settling: [...state.settling].sort((first, second) => first - second),
    pending: state.queue.pending.map(summarizePendingEvent),
    deferred,
    pendingOwners,
    chocolateCommands: [...state.chocolateCommands],
    sugarCrush,
    boardAllIdle: state.boardAllIdle,
    ...(state.matchEligibility.mode !== 'baseline' ? { matchEligibility: { ...state.matchEligibility } } : {}),
  }
}

export { summarizePendingEvent }

function checkQueue(state: Resolution, options: ResolutionCheckOptions, add: (invariant: InvariantId, message: string) => void): void {
  const cells = cellCountOf(geometryOfTopology(options.level.topology))
  const queue = state.queue
  if (!Number.isSafeInteger(queue.tick) || queue.tick < 0) add('bounded-event-processing', `queue tick ${String(queue.tick)} is invalid`)
  if (!Number.isSafeInteger(queue.nextSequence) || queue.nextSequence < 0) add('bounded-event-processing', `queue nextSequence ${String(queue.nextSequence)} is invalid`)
  if (queue.pending.length > options.maxPendingEvents) add('bounded-event-processing', `queue has ${queue.pending.length} pending events above limit ${options.maxPendingEvents}`)
  let previousTick = -1
  let previousPhaseOrder = -1
  let previousSequence = -1
  let matchWakeups = 0
  const phaseOrder: Record<string, number> = { arrival: 1, match: 2, transport: 3, input: 4, terminal: 5, stability: 6 }
  for (const event of queue.pending) {
    if (!Number.isSafeInteger(event.tick) || event.tick < queue.tick) add('bounded-event-processing', `pending event sequence ${event.sequence} tick ${String(event.tick)} is before queue tick ${queue.tick}`)
    if (EVENT_PHASES[event.phase] !== true) add('bounded-event-processing', `pending event sequence ${event.sequence} has invalid phase ${String(event.phase)}`)
    if (!Number.isSafeInteger(event.sequence) || event.sequence < 0 || event.sequence >= queue.nextSequence) add('bounded-event-processing', `pending event sequence ${String(event.sequence)} is outside nextSequence ${queue.nextSequence}`)
    const order = phaseOrder[event.phase] ?? 0
    if (event.tick < previousTick || (event.tick === previousTick && (order < previousPhaseOrder || (order === previousPhaseOrder && event.sequence <= previousSequence)))) {
      add('bounded-event-processing', 'pending queue is not ordered by tick, phase, sequence')
    }
    previousTick = event.tick
    previousPhaseOrder = order
    previousSequence = event.sequence
    if (event.payload.kind === 'match') {
      matchWakeups++
      if (matchWakeups > 1) add('bounded-event-processing', 'more than one match wakeup is pending')
      const request = event.payload.request
      for (const cause of request?.causes ?? []) {
        if (!Number.isSafeInteger(cause) || cause < 0) add('deferred-match-ownership', `match wakeup cause ${String(cause)} is invalid`)
      }
      if (request?.swapCells) {
        const [first, second] = request.swapCells
        if (!Number.isSafeInteger(first) || !Number.isSafeInteger(second) || first < 0 || first >= cells || second < 0 || second >= cells) {
          add('deferred-match-ownership', `match wakeup swapCells ${String(first)},${String(second)} is invalid`)
        }
      }
    }
    if (event.payload.kind === 'arrival') {
      if (!Number.isSafeInteger(event.payload.occupantId) || event.payload.occupantId < 1) add('movement-reservations', `arrival event sequence ${event.sequence} has invalid occupant id`)
      if (!Number.isSafeInteger(event.payload.destination) || event.payload.destination < 0 || event.payload.destination >= cells) add('movement-reservations', `arrival event sequence ${event.sequence} has invalid destination`)
    }
  }
}

function checkMovement(state: Resolution, add: (invariant: InvariantId, message: string) => void): void {
  const board = state.game.board
  const boardIds = new Set<number>()
  const positions = new Map<number, number>()
  for (const [cell, occupant] of board.entries()) {
    if (!occupant) continue
    boardIds.add(occupant.id)
    positions.set(occupant.id, cell)
  }
  for (const id of state.moving) {
    if (!Number.isSafeInteger(id) || id < 1) add('moving-settling-membership', `moving set contains invalid occupant id ${String(id)}`)
    else if (!boardIds.has(id)) add('moving-settling-membership', `moving occupant ${id} is absent from the board`)
  }
  for (const id of state.settling) {
    if (!Number.isSafeInteger(id) || id < 1) add('moving-settling-membership', `settling set contains invalid occupant id ${String(id)}`)
    else {
      if (!boardIds.has(id)) add('moving-settling-membership', `settling occupant ${id} is absent from the board`)
      if (state.moving.has(id)) add('moving-settling-membership', `occupant ${id} is both moving and settling`)
    }
  }
  const arrivalCounts = new Map<number, number>()
  const destinations = new Map<number, number>()
  for (const event of state.queue.pending) {
    if (event.payload.kind !== 'arrival') continue
    const occupantId = event.payload.occupantId
    const destination = event.payload.destination
    if (!state.moving.has(occupantId)) continue
    arrivalCounts.set(occupantId, (arrivalCounts.get(occupantId) ?? 0) + 1)
    const existing = destinations.get(destination)
    if (existing !== undefined && existing !== occupantId) {
      add('simultaneous-destination-conflicts', `occupants ${existing} and ${occupantId} share pending destination ${destination}`)
    }
    destinations.set(destination, occupantId)
    if (destination < 0 || destination >= board.length) {
      add('movement-reservations', `moving occupant ${occupantId} reserves out-of-range destination ${destination}`)
    } else {
      if (board[destination]?.id !== occupantId) add('movement-reservations', `moving occupant ${occupantId} has pending arrival at ${destination} but occupies ${positions.get(occupantId) ?? -1}`)
      if (state.game.level.topology.playable[destination] !== true) add('movement-reservations', `moving occupant ${occupantId} reserves non-playable destination ${destination}`)
    }
  }
  for (const id of state.moving) {
    if (!arrivalCounts.has(id)) add('movement-reservations', `moving occupant ${id} has no pending arrival reservation`)
    else if ((arrivalCounts.get(id) ?? 0) > 1) add('movement-reservations', `moving occupant ${id} has ${arrivalCounts.get(id)} pending arrival reservations`)
  }
  for (const event of state.queue.pending) {
    if (event.payload.kind === 'arrival' && state.settling.has(event.payload.occupantId)) {
      add('moving-settling-membership', `settling occupant ${event.payload.occupantId} still has a pending arrival reservation`)
    }
  }
}

function checkOwners(owners: readonly { id: number; causes: readonly number[] }[], state: Resolution, label: string, add: (invariant: InvariantId, message: string) => void): void {
  const seenOwnerIds = new Set<number>()
  for (const owner of owners) {
    if (!Number.isSafeInteger(owner.id) || owner.id < 1) add('deferred-match-ownership', `${label} owner id ${String(owner.id)} is invalid`)
    else if (seenOwnerIds.has(owner.id)) add('deferred-match-ownership', `${label} has duplicate owner id ${owner.id}`)
    else seenOwnerIds.add(owner.id)
    if (owner.causes.length === 0) {
      add('deferred-match-ownership', `${label} owner ${owner.id} has no causes`)
      continue
    }
    let previous = -1
    for (const cause of owner.causes) {
      if (!Number.isSafeInteger(cause) || cause < 0) {
        add('deferred-match-ownership', `${label} owner ${owner.id} cause ${String(cause)} is invalid`)
        continue
      }
      if (cause <= previous) add('deferred-match-ownership', `${label} owner ${owner.id} causes are not strictly increasing`)
      previous = cause
      if (cause >= state.chocolateCommands.length) {
        add('deferred-match-ownership', `${label} owner ${owner.id} references missing command cause ${cause}`)
      } else if (state.chocolateCommands[cause] === null) {
        add('deferred-match-ownership', `${label} owner ${owner.id} references completed command cause ${cause}`)
      }
    }
  }
}

function checkMatchContext(state: Resolution, add: (invariant: InvariantId, message: string) => void): void {
  const cells = cellCountOf(geometryOfTopology(state.game.level.topology))
  const context = state.matchContext
  if (!Number.isSafeInteger(context.nextOwnerId) || context.nextOwnerId < 1) add('deferred-match-ownership', `nextOwnerId ${String(context.nextOwnerId)} is invalid`)
  if (!Number.isSafeInteger(context.nextDeferredId) || context.nextDeferredId < 1) add('deferred-match-ownership', `nextDeferredId ${String(context.nextDeferredId)} is invalid`)
  checkOwners(context.pendingOwners, state, 'pendingOwners', add)
  if (context.pendingOwners.length > 0 && !state.queue.pending.some(event => event.payload.kind === 'match')) {
    add('deferred-match-ownership', `${context.pendingOwners.length} pending match owner(s) have no scheduled match pass`)
  }
  const boardIds = new Set<number>()
  for (const occupant of state.game.board) if (occupant) boardIds.add(occupant.id)
  let maximumDeferredId = 0
  for (const [key, record] of context.deferred) {
    if (record.id !== key) add('deferred-match-ownership', `deferred map key ${key} does not match record id ${record.id}`)
    if (!Number.isSafeInteger(record.id) || record.id < 1) add('deferred-match-ownership', `deferred record id ${String(record.id)} is invalid`)
    maximumDeferredId = Math.max(maximumDeferredId, record.id)
    if (!Array.isArray(record.memberIds) || record.memberIds.length === 0) add('deferred-match-ownership', `deferred record ${record.id} has no member ids`)
    const memberSet = new Set<number>()
    for (const memberId of record.memberIds) {
      if (!Number.isSafeInteger(memberId) || memberId < 1) add('deferred-match-ownership', `deferred record ${record.id} has invalid member id ${String(memberId)}`)
      else if (memberSet.has(memberId)) add('deferred-match-ownership', `deferred record ${record.id} repeats member id ${memberId}`)
      else {
        memberSet.add(memberId)
        if (!boardIds.has(memberId)) add('deferred-match-ownership', `deferred record ${record.id} owns absent member ${memberId}`)
      }
    }
    if (record.gateMemberIds !== undefined) {
      if (record.gateMemberIds.length === 0) add('deferred-match-ownership', `deferred record ${record.id} has empty gateMemberIds`)
      for (const memberId of record.gateMemberIds) {
        if (!Number.isSafeInteger(memberId) || memberId < 1) add('deferred-match-ownership', `deferred record ${record.id} has invalid gate member id ${String(memberId)}`)
        else if (!boardIds.has(memberId)) add('deferred-match-ownership', `deferred record ${record.id} owns absent gate member ${memberId}`)
      }
    }
    checkOwners(record.owners, state, `deferred record ${record.id}`, add)
  }
  if (maximumDeferredId >= context.nextDeferredId) add('deferred-match-ownership', `nextDeferredId ${context.nextDeferredId} does not exceed deferred id ${maximumDeferredId}`)
  if (context.deferred.size > 0 && !state.queue.pending.some(event => event.payload.kind === 'match')) {
    add('deferred-match-ownership', `${context.deferred.size} deferred match record(s) have no scheduled wakeup`)
  }
  for (const [cell, causes] of state.cellCauses) {
    if (!Number.isSafeInteger(cell) || cell < 0 || cell >= cells) add('deferred-match-ownership', `cellCauses contains invalid cell ${String(cell)}`)
    for (const cause of causes) {
      if (!Number.isSafeInteger(cause) || cause < 0) add('deferred-match-ownership', `cellCauses at ${cell} contains invalid cause ${String(cause)}`)
    }
  }
}

function checkTemporaryWrapped(state: Resolution, add: (invariant: InvariantId, message: string) => void): void {
  const stabilityTicks = state.queue.pending.filter(event => event.payload.kind === 'stability').map(event => event.tick)
  for (const [cell, occupant] of state.game.board.entries()) {
    if (!occupant || !isTemporaryWrapped(occupant)) continue
    const temporary = occupant.temporary
    if (temporary.createdTick > state.queue.tick) add('temporary-wrapped-orphans', `cell ${cell} temporary occupant ${occupant.id} createdTick ${temporary.createdTick} is after queue tick ${state.queue.tick}`)
    const scheduled = stabilityTicks.some(tick => tick >= state.queue.tick && tick <= state.queue.tick + 1)
    if (!scheduled) add('temporary-wrapped-orphans', `cell ${cell} temporary occupant ${occupant.id} has no stability event at tick ${state.queue.tick}..${state.queue.tick + 1}; pending ${stabilityTicks.join(',') || 'none'}`)
    if (state.chocolateCommands.length > 0) {
      for (const cause of temporary.causes) {
        if (cause >= state.chocolateCommands.length) add('temporary-wrapped-orphans', `cell ${cell} temporary occupant ${occupant.id} references missing command cause ${cause}`)
        else if (state.chocolateCommands[cause] === null) add('temporary-wrapped-orphans', `cell ${cell} temporary occupant ${occupant.id} references completed command cause ${cause}`)
      }
    }
  }
}

function checkSugarCrush(state: Resolution, add: (invariant: InvariantId, message: string) => void): void {
  const sugar = state.sugarCrush
  if (!sugar) return
  if (state.game.status !== 'playing') add('terminal-state-consistency', `sugar crush phase ${sugar.phase} is active while status is ${state.game.status}`)
  if (SUGAR_CRUSH_PHASES[sugar.phase] !== true) add('terminal-state-consistency', `sugar crush phase ${String(sugar.phase)} is invalid`)
  if (!Number.isSafeInteger(sugar.movesBeforeBonus) || sugar.movesBeforeBonus < 0) add('terminal-state-consistency', `sugar crush movesBeforeBonus ${String(sugar.movesBeforeBonus)} is invalid`)
  if (!Number.isSafeInteger(sugar.conversionsLeft) || sugar.conversionsLeft < 0) add('terminal-state-consistency', `sugar crush conversionsLeft ${String(sugar.conversionsLeft)} is invalid`)
  if (!Number.isSafeInteger(sugar.movesAwarded) || sugar.movesAwarded < 0 || sugar.movesAwarded > sugar.movesBeforeBonus) add('terminal-state-consistency', `sugar crush movesAwarded ${String(sugar.movesAwarded)} is out of range`)
  if (state.game.moves !== sugar.movesBeforeBonus - sugar.movesAwarded) add('score-objective-progression', `sugar crush moves ${state.game.moves} disagrees with bonus accounting ${sugar.movesBeforeBonus}-${sugar.movesAwarded}`)
}

/** Check invariant properties of a live Resolution at a logical tick boundary. */
export function checkResolutionState(state: Resolution, options: ResolutionCheckOptions): InvariantViolation[] {
  const violations: InvariantViolation[] = []
  const add = (invariant: InvariantId, message: string): void => { violations.push({ invariant, message }) }
  for (const item of checkGameStructure(state.game, options.level, { seenIds: options.seenIds })) violations.push(item)
  checkQueue(state, options, add)
  checkMovement(state, add)
  checkMatchContext(state, add)
  checkTemporaryWrapped(state, add)
  checkSugarCrush(state, add)
  if (state.game.status === 'failed') add('engine-failure', 'authoritative game status is failed')
  if (state.game.status !== 'playing' && state.game.status !== 'failed') {
    if (state.moving.size || state.settling.size || state.queue.pending.length || state.matchContext.deferred.size || state.sugarCrush) {
      add('terminal-state-consistency', `terminal status ${state.game.status} retains unresolved work`)
    }
  }
  const settled = state.moving.size === 0
    && state.settling.size === 0
    && state.queue.pending.length === 0
    && state.matchContext.deferred.size === 0
    && state.sugarCrush === null
  if (settled) {
    for (const item of checkSettledGame(state.game, options.level)) violations.push(item)
  }
  return violations
}

export type TickTransitionOptions = Readonly<{
  level: Level
  presentation: readonly PresentationEvent[]
  seenIds: ReadonlySet<number>
  retiredIds: ReadonlySet<number>
  staleArrivals: readonly { sequence: number; occupantId: number }[]
  previousTick: number
}>

type PresentationEvent = Resolution['presentation']['events'][number]

function appearanceSignature(occupant: BoardOccupant): string {
  if (isIngredient(occupant)) return `ingredient:${occupant.ingredient}`
  if (occupant.special) return `special:${occupant.special}:${occupant.color}`
  if (occupant.licorice) return `licorice:${occupant.color}`
  if (occupant.temporary) return `temporary:${occupant.color}`
  return `normal:${occupant.color}`
}

/** Check one observed tick transition (presentation slice plus before/after Resolution). */
export function checkTickTransition(previous: Resolution, next: Resolution, options: TickTransitionOptions): InvariantViolation[] {
  const violations: InvariantViolation[] = []
  const add = (invariant: InvariantId, message: string): void => { violations.push({ invariant, message }) }
  const before = previous.game
  const after = next.game
  if (after.score < before.score) add('score-objective-progression', `score decreased from ${before.score} to ${after.score}`)
  if (after.remaining > before.remaining) add('score-objective-progression', `target remaining increased from ${before.remaining} to ${after.remaining}`)
  const cells = cellCountOf(geometryOfTopology(options.level.topology))
  for (let cell = 0; cell < cells; cell++) {
    if ((after.jelly[cell] ?? 0) > (before.jelly[cell] ?? 0)) add('score-objective-progression', `jelly increased at cell ${cell}`)
    if ((after.frosting[cell] ?? 0) > (before.frosting[cell] ?? 0)) add('score-objective-progression', `frosting increased at cell ${cell}`)
    if ((after.overlay[cell] ?? 0) > (before.overlay[cell] ?? 0)) add('score-objective-progression', `overlay increased at cell ${cell}`)
  }
  const moveDelta = after.moves - before.moves
  if (moveDelta < -1) add('score-objective-progression', `moves dropped by ${-moveDelta} in one tick`)
  if (moveDelta > 0) {
    const extraMovesEvent = options.presentation.some(event => event.kind === 'booster' && event.booster === 'extraMoves')
    if (moveDelta !== 3 || !extraMovesEvent) add('score-objective-progression', `moves increased by ${moveDelta} without an accepted extraMoves booster (+3)`)
  }
  if (after.shuffles < before.shuffles) add('score-objective-progression', `shuffles decreased from ${before.shuffles} to ${after.shuffles}`)
  if (after.nextId < before.nextId) add('identity-allocation', `nextId decreased from ${before.nextId} to ${after.nextId}`)
  if (before.status !== 'playing' && after.status !== before.status) add('terminal-state-consistency', `status changed from terminal ${before.status} to ${after.status}`)

  const prevPositions = new Map<number, BoardOccupant>()
  const prevCells = new Map<number, number>()
  for (const [cell, occupant] of before.board.entries()) {
    if (!occupant) continue
    prevPositions.set(occupant.id, occupant)
    prevCells.set(occupant.id, cell)
  }
  const nextPositions = new Map<number, BoardOccupant>()
  for (const [cell, occupant] of after.board.entries()) {
    if (!occupant) continue
    if (nextPositions.has(occupant.id)) add('unique-occupant-identities', `duplicate occupant id ${occupant.id} after tick at cell ${cell}`)
    nextPositions.set(occupant.id, occupant)
  }

  const spawnedIds = new Set<number>()
  const removedIds = new Set<number>()
  const convertedIds = new Set<number>()
  const creationEvents = new Map<number, { special: Special; color: string }>()
  for (const event of options.presentation) {
    if (event.kind === 'spawn') {
      if (spawnedIds.has(event.occupantId)) add('identity-allocation', `occupant ${event.occupantId} spawned more than once in one tick`)
      spawnedIds.add(event.occupantId)
      if (event.occupantId < before.nextId) add('identity-allocation', `spawned occupant ${event.occupantId} is below previous nextId ${before.nextId}`)
    } else if (event.kind === 'remove') {
      removedIds.add(event.occupantId)
    } else if (event.kind === 'creation' || event.kind === 'conversion') {
      if (!prevPositions.has(event.occupantId)) {
        add('identity-preservation', `${event.kind} event for occupant ${event.occupantId} at anchor ${event.anchor} was not a pre-existing occupant id`)
      }
      convertedIds.add(event.occupantId)
      creationEvents.set(event.occupantId, { special: event.special, color: event.color })
    }
  }
  for (const id of prevPositions.keys()) {
    if (nextPositions.has(id)) continue
    if (!removedIds.has(id)) add('identity-preservation', `occupant ${id} disappeared from cell ${prevCells.get(id) ?? -1} without a remove presentation event`)
  }
  for (const [id, occupant] of nextPositions) {
    if (!prevPositions.has(id)) {
      if (spawnedIds.has(id)) continue
      if (options.seenIds.has(id)) add('identity-preservation', `occupant id ${id} unexpectedly reappeared (seen before but absent in previous tick)`)
      else add('identity-allocation', `occupant id ${id} appeared at cell ${prevCells.get(id) ?? -1} without a spawn or in-place creation event`)
      continue
    }
    if (!options.seenIds.has(id)) add('identity-preservation', `occupant id ${id} was not recorded in seen identities`)
    if (options.retiredIds.has(id)) add('identity-preservation', `retired occupant id ${id} reappeared`)
    const previousOccupant = prevPositions.get(id)!
    if (appearanceSignature(previousOccupant) !== appearanceSignature(occupant) && !convertedIds.has(id)) {
      add('identity-preservation', `occupant ${id} changed appearance from ${appearanceSignature(previousOccupant)} to ${appearanceSignature(occupant)} without a creation or conversion event`)
    }
  }
  const newIds = [...nextPositions.keys()].filter(id => !prevPositions.has(id))
  for (const id of newIds) {
    if (!spawnedIds.has(id) && !convertedIds.has(id)) add('identity-allocation', `new occupant ${id} has no allocation or conversion presentation event`)
    if (id < before.nextId) add('identity-allocation', `new occupant ${id} is below previous nextId ${before.nextId}`)
  }
  for (const id of spawnedIds) {
    if (options.seenIds.has(id)) add('identity-preservation', `spawn reused previously seen occupant id ${id}`)
    if (id >= after.nextId) add('identity-allocation', `spawned occupant id ${id} is not below nextId ${after.nextId}`)
  }
  if (options.retiredIds.size > 0) {
    for (const id of spawnedIds) if (options.retiredIds.has(id)) add('identity-preservation', `spawn reused retired occupant id ${id}`)
  }
  if (after.nextId !== before.nextId + spawnedIds.size) {
    add('identity-allocation', `nextId advanced by ${after.nextId - before.nextId} but ${spawnedIds.size} spawn event(s) were emitted`)
  }
  for (const id of convertedIds) {
    const expected = creationEvents.get(id)
    const occupant = nextPositions.get(id)
    if (expected && occupant) {
      const actualSpecial = isCandy(occupant) ? occupant.special : undefined
      if (actualSpecial !== expected.special) {
        add('identity-preservation', `converted occupant ${id} has special ${String(actualSpecial)} but presentation recorded ${expected.special}`)
      }
    }
  }
  for (const stale of options.staleArrivals) {
    if (next.settling.has(stale.occupantId)) add('stale-arrival-cancellation', `stale arrival for occupant ${stale.occupantId} placed it into settling`)
    if (!previous.moving.has(stale.occupantId) && next.moving.has(stale.occupantId)) add('stale-arrival-cancellation', `stale arrival for occupant ${stale.occupantId} added it to moving`)
    if (next.queue.pending.some(event => event.sequence === stale.sequence)) add('stale-arrival-cancellation', `stale arrival event sequence ${stale.sequence} remained pending after its tick`)
  }
  for (const event of options.presentation) {
    if (!Number.isSafeInteger(event.tick) || event.tick < options.previousTick || event.tick > next.queue.tick) {
      add('bounded-event-processing', `presentation event ${event.id} has tick ${event.tick} outside transition ${options.previousTick}..${next.queue.tick}`)
    }
  }
  return violations
}

/** Verify booster inventory is never negative. */
export function checkInventory(inventory: BoosterInventory): InvariantViolation[] {
  const violations: InvariantViolation[] = []
  for (const booster of ['hammer', 'shuffle', 'extraMoves'] as const) {
    if (!Number.isSafeInteger(inventory[booster]) || inventory[booster] < 0) {
      violations.push({ invariant: 'booster-inventory-consumption', message: `inventory.${booster} is ${String(inventory[booster])}` })
    }
  }
  return violations
}
