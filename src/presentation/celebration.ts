import type { TurnRecording } from '../domain/recording'

// Historical Flash GameComboCounter tiers. Count each matched group and each
// activated candy once, even when it emits two beams or a second wrapped blast.
export function celebrationText(recording: TurnRecording): string {
  const activated = new Set<number>()
  const temporaryStripes = new Set<number>()
  let count = 0
  for (const event of recording.events) {
    if (event.kind === 'damage' && event.match) count++
    if (event.kind === 'conversion' && event.cause?.special === 'bomb'
      && (event.special === 'horizontal' || event.special === 'vertical')) {
      temporaryStripes.add(event.occupantId)
    }
    if (event.kind !== 'special' && event.kind !== 'combo') continue
    const id = event.occupantId
    if (id === undefined) count++
    else if (!temporaryStripes.has(id)) activated.add(id)
  }
  count += activated.size
  if (count >= 12) return 'Divine!'
  if (count >= 9) return 'Delicious!'
  if (count >= 6) return 'Tasty!'
  return count >= 4 ? 'Sweet!' : ''
}
