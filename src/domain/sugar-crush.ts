import { recordDamage } from './causality'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { startWave, storeWave } from './match-wave'
import type { PresentationPayload } from './presentation'
import { hudPresentation } from './presentation'
import { nextRandom } from './random'
import { emitPresentation, resetIdleLifecycle, type Resolution } from './resolution'
import { awardScore, finalizeAttempt } from './scoring'
import { ensureStabilityTick, insertTemporaryWrapped } from './temporary-wrapped'

export const SUGAR_CRUSH = {
  introTicks: 40,
  postTicks: 30,
  conversionIntervalTicks: 7,
  pointsPerMove: 3000,
} as const

function wakeAt(state: Resolution, tick: number): Resolution {
  return { ...state, queue: schedule(state.queue, tick, 'terminal', { kind: 'terminal' }) }
}

function readySpecial(state: Resolution): number {
  return state.game.board.findIndex((occupant, index) => !!occupant?.special && !state.game.overlay[index])
}

/** Called only at a fully resolved board boundary. */
export function beginSugarCrush(state: Resolution): Resolution {
  const moves = Math.max(0, state.game.moves)
  if (!moves && readySpecial(state) < 0) {
    const won = finalizeAttempt(state.game, 'won')
    return emitPresentation({ ...state, game: won }, hudPresentation(won))
  }
  const conversions = Math.ceil(Math.pow(moves, 0.85))
  const next = emitPresentation({
    ...state,
    sugarCrush: { phase: 'intro', movesBeforeBonus: moves, conversionsLeft: conversions, movesAwarded: 0 },
  }, { kind: 'sugarCrush', phase: 'intro' })
  return wakeAt(next, next.queue.tick + SUGAR_CRUSH.introTicks)
}

/** Advance one bonus action. Ordinary transport, matches and wrapped timers drain between actions. */
export function advanceSugarCrush(initial: Resolution): Resolution {
  let state = initial
  const bonus = state.sugarCrush
  if (!bonus) return state
  if (bonus.phase === 'intro') {
    state = { ...state, sugarCrush: { ...bonus, phase: 'specials' } }
    return advanceSugarCrush(state)
  }
  if (bonus.phase === 'specials') {
    const index = readySpecial(state)
    if (index >= 0) {
      state = emitPresentation(state, { kind: 'sugarCrush', phase: 'detonate', cell: index })
      const started = startWave(state, 'command')
      const executed = executeEffects(started.state.game, [{ cells: [index] }], started.wave)
      state = storeWave(recordDamage(started.state, executed.game, []), executed.wave)
      state = emitPresentation(state, ...executed.presentation)
      if (executed.temporaryWrapped.length) state = insertTemporaryWrapped(state, executed.temporaryWrapped)
      state = ensureStabilityTick(state)
      return { ...state, queue: schedule(state.queue, state.queue.tick, 'transport', { kind: 'transport' }) }
    }
    if (bonus.movesAwarded < bonus.movesBeforeBonus) {
      state = { ...state, sugarCrush: { ...bonus, phase: 'moves' } }
      return wakeAt(state, state.queue.tick + SUGAR_CRUSH.conversionIntervalTicks)
    }
    state = emitPresentation({ ...state, sugarCrush: { ...bonus, phase: 'post' } }, { kind: 'sugarCrush', phase: 'post' })
    return wakeAt(state, state.queue.tick + SUGAR_CRUSH.postTicks)
  }
  if (bonus.phase === 'moves') {
    const remaining = bonus.movesBeforeBonus - bonus.movesAwarded
    const totalConversions = Math.ceil(Math.pow(bonus.movesBeforeBonus, 0.85))
    // Distribute conversions across the countdown, including its final move.
    const conversionDue = Math.floor((bonus.movesAwarded + 1) * totalConversions / bonus.movesBeforeBonus)
      > Math.floor(bonus.movesAwarded * totalConversions / bonus.movesBeforeBonus)
    const count = Math.min(1, remaining)
    const conversions = bonus.conversionsLeft
    let game = state.game
    let cell: number | undefined
    let convertedOccupantId: number | undefined
    let conversion: PresentationPayload | undefined
    const candidates = game.board.flatMap((occupant, index) =>
      occupant && !occupant.special && !occupant.licorice && !occupant.temporary && !game.overlay[index] ? [index] : [])
    if (conversionDue && conversions > 0 && candidates.length) {
      const [random, seed] = nextRandom(game.seed)
      cell = candidates[Math.floor(random * candidates.length)]!
      const special = conversions % 2 === 0 ? 'horizontal' : 'vertical'
      game = { ...game, seed, board: game.board.map((occupant, index) => index === cell && occupant ? { id: occupant.id, color: occupant.color, special } : occupant) }
      const occupant = game.board[cell]!
      convertedOccupantId = occupant.id
      conversion = { kind: 'conversion', anchor: cell, occupantId: occupant.id, color: occupant.color, special }
    }
    game = awardScore({ ...game, moves: Math.max(0, game.moves - count) }, count * SUGAR_CRUSH.pointsPerMove)
    const movesAwarded = bonus.movesAwarded + count
    const convertedState = convertedOccupantId === undefined
      ? { ...state, game }
      : resetIdleLifecycle({ ...state, game }, [convertedOccupantId])
    state = emitPresentation({
      ...convertedState,
      sugarCrush: { ...bonus, phase: movesAwarded >= bonus.movesBeforeBonus ? 'specials' : 'moves', movesAwarded, conversionsLeft: Math.max(0, conversions - Number(conversionDue)) },
    }, { kind: 'sugarCrush', phase: 'move', points: count * SUGAR_CRUSH.pointsPerMove, moves: game.moves, ...(cell === undefined ? {} : { cell }) }, ...(conversion ? [conversion] : []), hudPresentation(game))
    return wakeAt(state, state.queue.tick + SUGAR_CRUSH.conversionIntervalTicks)
  }
  const won = finalizeAttempt(state.game, 'won')
  const result = won.result ? { ...won.result, movesRemaining: bonus.movesBeforeBonus } : null
  return emitPresentation({ ...state, game: { ...won, result }, sugarCrush: null }, hudPresentation(won))
}
