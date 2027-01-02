import { recordDamage } from './causality'
import type { Board, TemporaryWrappedRequest } from './core'
import { areaCells } from './effects'
import { isTemporaryWrapped } from './eligibility'
import { schedule } from './event-queue'
import { type DamagePresentationEvent, executeEffects,type PresentationCause } from './execute-effects'
import { startWave, storeWave } from './match-wave'
import { hudPresentation, type PresentationPayload } from './presentation'
import { emitPresentation, type Resolution, synchronizeLifecycle } from './resolution'
import { awardScore, scorePoints } from './scoring'

export const TEMPORARY_WRAPPED_TICKS = 5

function hasTemporaryWrapped(board: Board): boolean {
  return board.some(occupant => isTemporaryWrapped(occupant))
}

/** Insert temporary wrapped occupants after removals and before gravity, without scheduling a tick. */
export function insertTemporaryWrapped(
  state: Resolution,
  requests: readonly TemporaryWrappedRequest[],
  fallbackCauses: readonly number[] = [],
): Resolution {
  if (!requests.length) return state
  let nextId = state.game.nextId
  const board = [...state.game.board]
  const spawns: PresentationPayload[] = []
  for (const request of requests) {
    if (board[request.index] !== null) continue
    const occupantId = nextId++
    board[request.index] = {
      id: occupantId,
      color: request.color,
      temporary: {
        kind: 'wrapped',
        countdown: TEMPORARY_WRAPPED_TICKS,
        radius: request.radius,
        sourceId: request.sourceId,
        createdTick: state.queue.tick,
        causes: [...(request.causes ?? fallbackCauses)],
      },
    }
    spawns.push({ kind: 'spawn', occupantId, cell: request.index, color: request.color, temporary: 'wrapped', source: 'temporary' })
  }
  const next: Resolution = { ...state, game: { ...state.game, board, nextId } }
  return synchronizeLifecycle(spawns.length ? emitPresentation(next, ...spawns) : next)
}

function retireSurvivorPresentation(
  presentation: readonly PresentationPayload[],
  trigger: Readonly<{ index: number; occupantId: number }>,
  source: PresentationCause,
): PresentationPayload[] {
  const events = [...presentation]
  const damageIndex = events.findIndex(event => event.kind === 'damage')
  if (damageIndex < 0) return events
  const damage = events[damageIndex]
  if (!damage || damage.kind !== 'damage') return events
  let removeEnd = damageIndex + 1
  while (removeEnd < events.length && events[removeEnd]!.kind === 'remove') removeEnd++
  if (!damage.removedIds.includes(trigger.occupantId)) {
    const removedCells = new Map<number, number>()
    for (let index = damageIndex + 1; index < removeEnd; index++) {
      const event = events[index]!
      if (event.kind === 'remove') removedCells.set(event.occupantId, event.cell)
    }
    const removedIds = [...damage.removedIds]
    const at = removedIds.findIndex(id => {
      const cell = removedCells.get(id)
      return cell !== undefined && cell > trigger.index
    })
    if (at < 0) removedIds.push(trigger.occupantId)
    else removedIds.splice(at, 0, trigger.occupantId)
    events[damageIndex] = { ...damage, removedIds }
  }
  let position = damageIndex + 1
  while (position < removeEnd) {
    const event = events[position]!
    if (event.kind === 'remove' && event.cell > trigger.index) break
    position++
  }
  events.splice(position, 0, {
    kind: 'remove',
    occupantId: trigger.occupantId,
    cell: trigger.index,
    cause: source,
  })
  return events
}

/** Ensure the next stability boundary is evaluated while a temporary wrapped is on the board. */
export function ensureStabilityTick(state: Resolution, tick = state.queue.tick): Resolution {
  if (!hasTemporaryWrapped(state.game.board)) return state
  const at = Math.max(tick, state.queue.tick)
  if (state.queue.pending.some(event => event.payload.kind === 'stability' && event.tick === at)) return state
  return { ...state, queue: schedule(state.queue, at, 'stability', { kind: 'stability' }) }
}

/**
 * Freshly calculated stability (Flash calculateReasonableStability): settled
 * occupants with no active swap or pending transport/match state.
 */
export function calculateReasonableStability(state: Resolution): boolean {
  if (state.moving.size || state.settling.size) return false
  return !state.queue.pending.some(event => event.payload.kind === 'arrival' || event.payload.kind === 'match' || event.payload.kind === 'transport')
}

/**
 * One logical tick's destruction phase. The countdown reads the stored
 * previous-tick reasonable-stability value (Flash Temp_Wrapped.wannaDie), while
 * the value written for the next tick is freshly calculated from this tick's
 * state. Countdown never resets; instability only pauses it.
 */
export function resolveStabilityTick(initial: Resolution): Resolution {
  let state = initial
  const tick = state.queue.tick
  const previousReasonableStable = state.stability.previousReasonableStable
  const board = [...state.game.board]
  const pendingTriggers: {
    index: number
    occupantId: number
    color: NonNullable<Board[number]>['color']
    radius: number
    sourceId: number
    causes: readonly number[]
  }[] = []

  for (let index = 0; index < board.length; index++) {
    const occupant = board[index]
    if (!occupant || !isTemporaryWrapped(occupant)) continue
    const temporary = occupant.temporary
    if (temporary.createdTick < tick && previousReasonableStable && temporary.countdown > 0) {
      const countdown = temporary.countdown - 1
      if (countdown === 0) {
        pendingTriggers.push({ index, occupantId: occupant.id, color: occupant.color, radius: temporary.radius, sourceId: temporary.sourceId, causes: temporary.causes })
      } else {
        board[index] = { ...occupant, temporary: { ...temporary, countdown } }
      }
    } else if (temporary.countdown === 0) {
      pendingTriggers.push({ index, occupantId: occupant.id, color: occupant.color, radius: temporary.radius, sourceId: temporary.sourceId, causes: temporary.causes })
    }
  }
  state = { ...state, game: { ...state.game, board } }

  if (pendingTriggers.length) {
    const started = startWave(state, 'wrapped')
    let wave = started.wave
    state = started.state
    let changed = false
    for (const trigger of pendingTriggers) {
      const current = state.game.board[trigger.index]
      if (!current || current.id !== trigger.occupantId || !isTemporaryWrapped(current)) continue
      const before = [...state.game.board]
      before[trigger.index] = { id: current.id, color: current.color }
      const geometry = state.game.level.topology
      const targetCells = areaCells(geometry.rows, geometry.columns, trigger.index, trigger.radius).filter(index => state.game.level.topology.playable[index])
      const source = { special: 'wrapped' as const, anchor: trigger.index, occupantId: trigger.sourceId }
      const executed = executeEffects({ ...state.game, board: before }, [{ cells: targetCells, source }], wave)
      wave = executed.wave
      let blastGame = executed.game
      let blastRemovedIds: ReadonlySet<number> = executed.removedIds
      let blastPresentation = executed.presentation
      let scoreAdjustment: number
      if (executed.removedIds.has(trigger.occupantId)) {
        scoreAdjustment = scorePoints.specialRemoval - scorePoints.candyRemoval
      } else {
        // An overlay on the trigger cell can absorb the blast's cell damage
        // while the ordinary proxy survives. The second explosion always ends
        // the temporary wrapped lifecycle regardless of overlay absorption.
        const retiredBoard = [...blastGame.board]
        const survivor = retiredBoard[trigger.index]
        if (survivor?.id === trigger.occupantId) retiredBoard[trigger.index] = null
        const remaining = trigger.color === state.game.level.targetColor
          ? Math.max(0, blastGame.remaining - 1)
          : blastGame.remaining
        blastGame = { ...blastGame, board: retiredBoard, remaining }
        blastRemovedIds = new Set([...executed.removedIds, trigger.occupantId])
        blastPresentation = retireSurvivorPresentation(executed.presentation, trigger, source)
        scoreAdjustment = scorePoints.specialRemoval
      }
      const scored = awardScore(blastGame, scoreAdjustment)
      const moving = new Set([...state.moving].filter(id => !blastRemovedIds.has(id)))
      const settling = new Set([...state.settling].filter(id => !blastRemovedIds.has(id)))
      state = { ...state, game: scored, moving, settling, activeCauses: trigger.causes }
      state = recordDamage(state, scored, trigger.causes)
      state = storeWave(state, wave)
      const wrappedEvent: DamagePresentationEvent = {
        kind: 'special',
        special: 'wrapped',
        anchor: trigger.index,
        occupantId: trigger.sourceId,
        sourceOccupantId: trigger.occupantId,
        color: trigger.color,
        phase: 'second',
        targetCells: targetCells.filter(cell => cell !== trigger.index),
      }
      state = emitPresentation(state, wrappedEvent, ...blastPresentation, ...(scored !== executed.game ? [hudPresentation(scored)] : []))
      if (executed.temporaryWrapped.length) state = insertTemporaryWrapped(state, executed.temporaryWrapped, trigger.causes)
      changed = true
    }
    if (changed) state = { ...state, queue: schedule(state.queue, tick, 'transport', { kind: 'transport' }) }
  }

  const reasonable = calculateReasonableStability(state)
  state = { ...state, stability: { previousReasonableStable: reasonable } }
  if (hasTemporaryWrapped(state.game.board)) state = ensureStabilityTick(state, tick + 1)
  return synchronizeLifecycle(state)
}
