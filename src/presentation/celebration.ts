import type { TurnRecording } from '../domain/recording'

// Historical Flash GameComboCounter tiers count matched groups plus special
// explosions since board stabilization. The numbers are sequence units, not
// candy counts or match sizes. Flash only excludes temporary line/column
// items from `ScoreHolder.powerupExploded`; other temporary specials (such as
// the second wrapped blast) and existing converted stripes still count.
export function celebrationText(recording: TurnRecording): string {
  const temporaryStripes = new Set<number>()
  let count = 0
  for (const event of recording.events) {
    if (event.kind === 'damage' && event.match) {
      count++
      continue
    }
    if (event.kind === 'conversion' && event.cause?.special === 'bomb'
      && event.temporary === true
      && (event.special === 'horizontal' || event.special === 'vertical')) {
      temporaryStripes.add(event.occupantId)
      continue
    }
    if (event.kind === 'special') {
      if (event.occupantId === undefined) count++
      else if (!temporaryStripes.has(event.occupantId)) count++
      continue
    }
    if (event.kind === 'combo') {
      // Wrapped + striped consumes both partner specials.
      count += 2
    }
  }
  if (count >= 12) return 'Divine!'
  if (count >= 9) return 'Delicious!'
  if (count >= 6) return 'Tasty!'
  return count >= 4 ? 'Sweet!' : ''
}
