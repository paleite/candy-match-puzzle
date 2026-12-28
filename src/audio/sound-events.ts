import type { EffectId } from '../assets/manifest'
import type { PresentationLog } from '../domain/presentation'
import type { Special } from '../domain/specials'
import { audioManager } from './audio-manager'

const SPECIAL_SOUND: Record<Special, EffectId> = {
  horizontal: 'sfx-special-stripe',
  vertical: 'sfx-special-stripe',
  wrapped: 'sfx-special-wrapped',
  bomb: 'sfx-special-bomb',
  fish: 'sfx-special-fish',
}

export function playPresentationSounds(log: PresentationLog, consumedSequence: number): number {
  if (log.events.length !== log.nextSequence) return consumedSequence
  if (consumedSequence >= log.events.length - 1) return consumedSequence
  const played = new Set<EffectId>()
  const play = (id: EffectId) => {
    if (played.has(id)) return
    played.add(id)
    audioManager.playEffect(id)
  }
  let last = consumedSequence
  for (let index = consumedSequence + 1; index < log.events.length; index++) {
    const event = log.events[index]
    if (!event || event.sequence !== index) break
    last = index
    if (event.kind === 'swap') play(event.accepted ? 'sfx-swap' : 'sfx-invalid-swap')
    else if (event.kind === 'damage') play('sfx-match')
    else if (event.kind === 'conversion') continue
    else if (event.kind === 'combo') play('sfx-special-wrapped')
    else play(SPECIAL_SOUND[event.special])
  }
  return last
}
