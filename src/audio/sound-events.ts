import type { EffectId } from '../assets/manifest'
import type { PresentationEffectEvent } from '../domain/presentation'
import type { Special } from '../domain/specials'

const SPECIAL_SOUND: Record<Special, EffectId> = {
  horizontal: 'sfx-special-stripe',
  vertical: 'sfx-special-stripe',
  wrapped: 'sfx-special-wrapped',
  bomb: 'sfx-special-bomb',
  fish: 'sfx-special-fish',
}

export function swapSound(accepted: boolean): EffectId {
  return accepted ? 'sfx-swap' : 'sfx-invalid-swap'
}

/** Pure sound mapping. PresentationDriver schedules these at the matching visual milestone. */
export function effectSound(event: PresentationEffectEvent): EffectId | null {
  if (event.kind === 'damage') return 'sfx-match'
  if (event.kind === 'conversion') return SPECIAL_SOUND[event.special]
  if (event.kind === 'combo') return 'sfx-special-wrapped'
  if (event.kind === 'creation' || event.kind === 'special') return SPECIAL_SOUND[event.special]
  if (event.booster === 'hammer') return event.phase === 'impact' ? 'sfx-match' : event.phase === 'activate' ? 'sfx-ui-click' : null
  if (event.booster === 'shuffle') return event.phase === 'move' ? 'sfx-swap' : event.phase === 'activate' ? 'sfx-ui-click' : null
  return 'sfx-ui-click'
}
