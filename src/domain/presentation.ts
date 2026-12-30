import type { Color, Game } from './core'
import type { DamagePresentationEvent, PresentationCause } from './execute-effects'
import type { SwapCommand } from './interaction'
import type { Special } from './specials'

export type SwapPresentationEvent = Readonly<{ kind: 'swap'; command: SwapCommand; accepted: boolean }>
export type ShuffleMove = Readonly<{ occupantId: number; from: number; to: number }>
export type BoosterPresentationEvent =
  | Readonly<{ kind: 'booster'; booster: 'hammer'; phase: 'activate' | 'impact' | 'complete'; anchor: number; occupantId: number }>
  | Readonly<{ kind: 'booster'; booster: 'shuffle'; phase: 'activate' | 'complete' }>
  | Readonly<{ kind: 'booster'; booster: 'shuffle'; phase: 'move'; moves: readonly ShuffleMove[] }>
  | Readonly<{ kind: 'booster'; booster: 'extraMoves'; phase: 'complete'; amount: number; movesBefore: number; movesAfter: number }>

/** Structural deltas are the canonical source of truth for reconstructing the final state. */
export type MovePresentationEvent = Readonly<{ kind: 'move'; occupantId: number; from: number; to: number; reason: 'transport' | 'shuffle' }>
export type RemovePresentationEvent = Readonly<{ kind: 'remove'; occupantId: number; cell: number; cause?: PresentationCause }>
export type SpawnPresentationEvent = Readonly<{
  kind: 'spawn'
  occupantId: number
  cell: number
  color: Color
  special?: Special
  licorice?: true
  temporary?: 'wrapped'
  source: 'dispenser' | 'temporary'
}>
export type LayerPresentationEvent = Readonly<{ kind: 'layer'; index: number; jelly: number; frosting: number; chocolate: boolean; overlay: number }>
export type HudPresentationEvent = Readonly<{
  kind: 'hud'
  score: number
  moves: number
  remaining: number
  status: Game['status']
}>

export type StructuralPresentationEvent =
  | MovePresentationEvent
  | RemovePresentationEvent
  | SpawnPresentationEvent
  | LayerPresentationEvent
  | HudPresentationEvent

export type SugarCrushEvent =
  | Readonly<{ kind: 'sugarCrush'; phase: 'intro' | 'post' }>
  | Readonly<{ kind: 'sugarCrush'; phase: 'move'; points: number; moves: number; cell?: number }>
  | Readonly<{ kind: 'sugarCrush'; phase: 'detonate'; cell: number }>

export type PresentationPayload =
  | SugarCrushEvent
  | SwapPresentationEvent
  | DamagePresentationEvent
  | BoosterPresentationEvent
  | StructuralPresentationEvent
type Sequenced<Event> = Event extends unknown ? Event & Readonly<{ id: string; sequence: number; tick: number; causes: readonly string[] }> : never
export type PresentationEvent = Sequenced<PresentationPayload>
export type PresentationSwapEvent = Extract<PresentationEvent, { kind: 'swap' }>
export type PresentationEffectEvent = Extract<PresentationEvent, { kind: 'damage' | 'conversion' | 'combo' | 'creation' | 'special' | 'booster' }>
export type PresentationBoosterEvent = Extract<PresentationEffectEvent, { kind: 'booster' }>
export type PresentationStructuralEvent = Extract<PresentationEvent, { kind: 'move' | 'remove' | 'spawn' | 'layer' | 'hud' }>
export type PresentationLog = Readonly<{ nextSequence: number; events: readonly PresentationEvent[] }>

export function emptyPresentationLog(): PresentationLog {
  return { nextSequence: 0, events: [] }
}

function sequencePayload(payload: PresentationPayload, sequence: number, tick: number): PresentationEvent {
  return { ...payload, id: `e${sequence}`, sequence, tick, causes: [] }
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

export function hudPresentation(game: Game): HudPresentationEvent {
  return {
    kind: 'hud',
    score: game.score,
    moves: game.moves,
    remaining: game.remaining,
    status: game.status,
  }
}
