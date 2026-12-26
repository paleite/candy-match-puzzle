import { advanceResolution, type Resolution, type ResolutionRules } from './resolution'
import { finalizeAttempt } from './scoring'

/** Headless consumers advance the same logical scheduler as the interactive game. */
export function drainResolution(initial: Resolution, rules: ResolutionRules, maximumTicks = 4096): Resolution {
  if (!Number.isSafeInteger(maximumTicks) || maximumTicks < 1) throw new Error('Invalid resolution tick budget')
  let state = initial
  const deadline = initial.queue.tick + maximumTicks
  if (!Number.isSafeInteger(deadline)) throw new Error('Invalid resolution deadline')
  while (state.game.status === 'playing') {
    const nextEvent = state.queue.pending[0]
    if (!nextEvent && !state.moving.size) return state
    if (!nextEvent || nextEvent.tick > deadline) break
    state = advanceResolution(state, nextEvent.tick, rules)
  }
  if (state.game.status !== 'playing') return state
  return { ...state, game: finalizeAttempt(state.game, 'failed') }
}
