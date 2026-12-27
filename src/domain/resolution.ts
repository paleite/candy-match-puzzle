import { type Causes, mergeCauses } from './causality'
import type { Game } from './core'
import { inFlightIds } from './eligibility'
import { advance, emptyQueue, type EventQueue, schedule } from './event-queue'
import { type SwapCommand, validateCommand } from './interaction'
import { emptyMatchContext, type MatchContext } from './match-context'
import { activateStoredWave, emptyWaveState, type WaveState } from './match-wave'
import { appendPresentation, emptyPresentationLog, type PresentationLog, type PresentationPayload } from './presentation'
import { finalizeAttempt } from './scoring'
import { applyTransport, planTransport } from './transport'

export type MatchRequest = Readonly<{ preferredAnchors?: readonly number[]; preferredOccupantIds?: readonly number[]; causes?: Causes }>
export type ResolutionEvent =
  | { kind: 'input'; command: SwapCommand }
  | { kind: 'arrival'; occupantId: number; destination: number }
  | { kind: 'effect'; occupantId: number; radius: number; causes: Causes; waveId: number }
  | { kind: 'match' }
  | { kind: 'transport' }
  | { kind: 'terminal' }
export type Resolution = Readonly<{
  game: Game
  moving: ReadonlySet<number>
  settling: ReadonlySet<number>
  queue: EventQueue<ResolutionEvent>
  chocolateCommands: readonly (boolean | null)[]
  cellCauses: ReadonlyMap<number, Causes>
  activeCauses: Causes
  matchContext: MatchContext
  presentation: PresentationLog
  wave: WaveState
}>
export function createResolution(game: Game): Resolution {
  return { game, moving: new Set(), settling: new Set(), queue: emptyQueue<ResolutionEvent>(), chocolateCommands: [], cellCauses: new Map(), activeCauses: [], matchContext: emptyMatchContext(), presentation: emptyPresentationLog(), wave: emptyWaveState() }
}

/** Keep at most one pending match wakeup at the earliest required tick. */
export function scheduleMatchWakeup(state: Resolution, tick: number): Resolution {
  const requested = Math.max(state.queue.tick, tick)
  const matches = state.queue.pending.filter(event => event.payload.kind === 'match')
  if (matches.some(event => event.tick <= requested)) return state
  const remaining = matches.length ? state.queue.pending.filter(event => event.payload.kind !== 'match') : state.queue.pending
  const queue = schedule({ ...state.queue, pending: remaining }, requested, 'match', { kind: 'match' })
  return { ...state, queue }
}
export function enqueueCommand(state: Resolution, command: SwapCommand): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick, 'input', { kind: 'input', command }) }
}
export function emitPresentation(state: Resolution, ...payloads: readonly PresentationPayload[]): Resolution {
  if (!payloads.length) return state
  return { ...state, presentation: appendPresentation(state.presentation, state.queue.tick, payloads) }
}
/** Hooks must resolve only the current phase, never a complete turn. */
export type ResolutionRules = {
  accept: (state: Resolution, command: SwapCommand) => Resolution
  effect: (state: Resolution, occupantId: number, radius: number) => Resolution
  match: (state: Resolution, request?: MatchRequest) => Resolution
  spawn: (state: Resolution) => Resolution
  complete: (state: Resolution) => Resolution
  terminal: (state: Resolution) => Resolution
}
export function advanceResolution(initial: Resolution, tick: number, rules: ResolutionRules): Resolution {
  const result = advance(initial, initial.queue, tick, (previous, queue, event) => {
    let state: Resolution = { ...previous, queue, activeCauses: [] }
    const payload = event.payload
    switch (payload.kind) {
      case 'input': {
        const accepted = validateCommand(state.game, inFlightIds(state.moving, state.settling), payload.command, 8)
        if (state.game.status === 'playing' && payload.command.first.index !== payload.command.second.index && state.game.board[payload.command.first.index]?.id === payload.command.first.id && state.game.board[payload.command.second.index]?.id === payload.command.second.id) state = emitPresentation(state, { kind: 'swap', command: payload.command, accepted })
        if (accepted) state = rules.accept({ ...state, chocolateCommands: [...state.chocolateCommands, false], activeCauses: [state.chocolateCommands.length] }, payload.command)
        break
      }
      case 'arrival': {
        if (!state.moving.has(payload.occupantId)) break
        const moving = new Set(state.moving)
        moving.delete(payload.occupantId)
        const settling = new Set(state.settling)
        settling.add(payload.occupantId)
        state = { ...state, moving, settling }
        state = { ...state, queue: schedule(state.queue, event.tick, 'transport', { kind: 'transport' }) }
        break
      }
      case 'effect':
        if (state.game.board.some(occupant => occupant?.id === payload.occupantId)) state = rules.effect(activateStoredWave({ ...state, activeCauses: payload.causes }, payload.waveId), payload.occupantId, payload.radius)
        break
      case 'match': state = rules.match(state); break
      case 'transport': {
        const hadArrivals = state.settling.size > 0
        const transfers = planTransport(state.game, state.moving)
        const moving = new Set(state.moving)
        const cellCauses = new Map(state.cellCauses)
        let pending = state.queue
        for (const transfer of transfers) {
          moving.add(transfer.occupantId)
          const vacancyCauses = cellCauses.get(transfer.destination) ?? []
          const occupantCauses = cellCauses.get(transfer.source) ?? []
          cellCauses.set(transfer.source, vacancyCauses)
          cellCauses.set(transfer.destination, mergeCauses(occupantCauses, vacancyCauses))
          pending = schedule(pending, event.tick + 1, 'arrival', { kind: 'arrival', occupantId: transfer.occupantId, destination: transfer.destination })
        }
        state = rules.spawn({ ...state, cellCauses, moving, settling: new Set(), queue: pending, game: { ...state.game, board: applyTransport(state.game.board, transfers) } })
        if (hadArrivals) state = scheduleMatchWakeup(state, event.tick)
        break
      }
      case 'terminal':
        if (!state.moving.size && !state.queue.pending.length && !state.matchContext.deferred.size) state = rules.terminal(state)
        break
    }
    if (payload.kind !== 'terminal' && !state.queue.pending.some(item => item.tick === event.tick && item.phase !== 'input' && item.phase !== 'terminal')) state = rules.complete(state)
    if (payload.kind !== 'terminal' && !state.moving.size && !state.queue.pending.length && !state.matchContext.deferred.size) {
      state = { ...state, queue: schedule(state.queue, event.tick, 'terminal', { kind: 'terminal' }) }
    }
    return { state, queue: state.queue }
  })
  return { ...result.state, queue: result.queue, game: result.exhausted ? finalizeAttempt(result.state.game, 'failed') : result.state.game }
}
