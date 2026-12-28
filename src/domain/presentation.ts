import type { DamagePresentationEvent } from './execute-effects'
import type { SwapCommand } from './interaction'

export type SwapPresentationEvent = Readonly<{ kind: 'swap'; command: SwapCommand; accepted: boolean }>
export type ShuffleMove = Readonly<{ occupantId: number; from: number; to: number }>
export type BoosterPresentationEvent =
  | Readonly<{ kind: 'booster'; booster: 'hammer'; phase: 'activate' | 'impact' | 'complete'; anchor: number; occupantId: number }>
  | Readonly<{ kind: 'booster'; booster: 'shuffle'; phase: 'activate' | 'complete' }>
  | Readonly<{ kind: 'booster'; booster: 'shuffle'; phase: 'move'; moves: readonly ShuffleMove[] }>
  | Readonly<{ kind: 'booster'; booster: 'extraMoves'; phase: 'complete'; amount: number; movesBefore: number; movesAfter: number }>
export type PresentationPayload = SwapPresentationEvent | DamagePresentationEvent | BoosterPresentationEvent
type Sequenced<Event> = Event & Readonly<{ sequence: number; tick: number }>
export type PresentationEvent = Sequenced<SwapPresentationEvent> | Sequenced<DamagePresentationEvent> | Sequenced<BoosterPresentationEvent>
export type PresentationSwapEvent = Extract<PresentationEvent, { kind: 'swap' }>
export type PresentationEffectEvent = Exclude<PresentationEvent, { kind: 'swap' }>
export type PresentationBoosterEvent = Extract<PresentationEffectEvent, { kind: 'booster' }>
export type PresentationLog = Readonly<{ nextSequence: number; events: readonly PresentationEvent[] }>

export function emptyPresentationLog(): PresentationLog {
  return { nextSequence: 0, events: [] }
}

function sequencePayload(payload: PresentationPayload, sequence: number, tick: number): PresentationEvent {
  switch (payload.kind) {
    case 'swap': return { ...payload, sequence, tick }
    case 'damage': return { ...payload, sequence, tick }
    case 'conversion': return { ...payload, sequence, tick }
    case 'combo': return { ...payload, sequence, tick }
    case 'creation': return { ...payload, sequence, tick }
    case 'special': return { ...payload, sequence, tick }
    case 'booster': return { ...payload, sequence, tick }
  }
}

export function appendPresentation(log: PresentationLog, tick: number, payloads: readonly PresentationPayload[]): PresentationLog {
  if (!Number.isSafeInteger(tick) || tick < 0) throw new Error('Invalid presentation tick')
  if (!payloads.length) return log
  if (!Number.isSafeInteger(log.nextSequence + payloads.length)) throw new Error('Invalid presentation sequence')
  const events = [...log.events]
  let nextSequence = log.nextSequence
  for (const payload of payloads) {
    events.push(sequencePayload(payload, nextSequence, tick))
    nextSequence++
  }
  return { nextSequence, events }
}
