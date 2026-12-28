import type { EffectId } from '../assets/manifest'
import type { PresentationEffectEvent } from '../domain/presentation'
import type { Special } from '../domain/specials'

export const SPECIAL_SOUND: Record<Special, EffectId> = {
  horizontal: 'sfx-special-stripe',
  vertical: 'sfx-special-stripe',
  wrapped: 'sfx-special-wrapped',
  bomb: 'sfx-special-bomb',
  fish: 'sfx-special-fish',
}

export const SWAP_SOUND: EffectId = 'sfx-swap'
export const INVALID_SWAP_SOUND: EffectId = 'sfx-invalid-swap'

export function swapSound(accepted: boolean): EffectId | null {
  return accepted ? SWAP_SOUND : null
}

export function swapFailureSound(): EffectId {
  return INVALID_SWAP_SOUND
}

/** Pure sound mapping. PresentationDriver schedules these at the matching visual milestone. */
export function effectSound(event: PresentationEffectEvent): EffectId | null {
  if (event.kind === 'damage') return 'sfx-match'
  if (event.kind === 'conversion') return null
  if (event.kind === 'combo') return 'sfx-special-wrapped'
  if (event.kind === 'creation' || event.kind === 'special') return SPECIAL_SOUND[event.special]
  switch (event.booster) {
    case 'hammer':
      return event.phase === 'activate' ? 'sfx-ui-click' : event.phase === 'impact' ? 'sfx-match' : null
    case 'shuffle':
      return event.phase === 'activate' ? 'sfx-ui-click' : event.phase === 'move' ? 'sfx-swap' : null
    case 'extraMoves':
      return 'sfx-ui-click'
  }
  return null
}
