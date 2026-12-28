import { type BoosterCommand, type BoosterInventory, type BoosterRejection, submitBooster } from './boosters'
import type { Color, Game, TemporaryWrapped } from './core'
import { size } from './core'
import { drainResolution } from './drain-resolution'
import type { PresentationCause } from './execute-effects'
import { gameplayRules } from './gameplay-rules'
import { type SwapCommand } from './interaction'
import type { PresentationEvent, PresentationLog } from './presentation'
import { createResolution, enqueueCommand, type Resolution } from './resolution'
import type { Special } from './specials'

export type RecordedAppearance = Readonly<{
  color: Color
  special?: Special
  licorice?: true
  temporary?: 'wrapped'
}>

export type RecordedOccupant = Readonly<{
  id: number
  cell: number
  appearance: RecordedAppearance
}>

export type RecordingLayers = Readonly<{
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  overlay: readonly number[]
}>

export type RecordingHud = Readonly<{
  score: number
  moves: number
  remaining: number
  status: Game['status']
}>

/** Presentation-relevant projection of an authoritative game state. */
export type RecordingState = Readonly<{
  occupants: readonly RecordedOccupant[]
  layers: RecordingLayers
  hud: RecordingHud
}>

export type TurnRecording = Readonly<{
  initial: RecordingState
  events: readonly PresentationEvent[]
  final: RecordingState
}>

export type TurnResolution = Readonly<{
  recording: TurnRecording
  game: Game
  resolution: Resolution
}>

function appearanceOf(occupant: NonNullable<Game['board'][number]>): RecordedAppearance {
  const temporary: TemporaryWrapped | undefined = 'temporary' in occupant ? occupant.temporary : undefined
  return {
    color: occupant.color,
    ...(occupant.special ? { special: occupant.special } : {}),
    ...(occupant.licorice ? { licorice: true as const } : {}),
    ...(temporary?.kind === 'wrapped' ? { temporary: 'wrapped' as const } : {}),
  }
}

export function projectRecordingState(game: Game): RecordingState {
  const occupants: RecordedOccupant[] = []
  for (const [cell, occupant] of game.board.entries()) {
    if (!occupant) continue
    occupants.push({ id: occupant.id, cell, appearance: appearanceOf(occupant) })
  }
  return {
    occupants,
    layers: {
      jelly: [...game.jelly],
      frosting: [...game.frosting],
      chocolate: [...game.chocolate],
      overlay: [...game.overlay],
    },
    hud: {
      score: game.score,
      moves: game.moves,
      remaining: game.remaining,
      status: game.status,
    },
  }
}

function specialKey(special: Special, occupantId: number | undefined, anchor: number): string {
  return special === 'fish' ? `fish:${occupantId ?? anchor}:${anchor}` : `${special}:${occupantId ?? anchor}`
}

function causeKey(cause: PresentationCause): string {
  return specialKey(cause.special, cause.occupantId, cause.anchor)
}

function registerCausalEvent(event: PresentationEvent, bySpecial: Map<string, string>): void {
  if (event.kind === 'special') {
    if (event.special === 'fish') {
      const target = event.target ?? event.anchor
      bySpecial.set(specialKey('fish', event.occupantId, target), event.id)
    } else {
      bySpecial.set(specialKey(event.special, event.occupantId, event.anchor), event.id)
    }
  } else if (event.kind === 'combo') {
    const anchorRow = Math.floor(event.anchor / size)
    const anchorColumn = event.anchor % size
    for (const row of event.rows) {
      const anchor = row * size + anchorColumn
      bySpecial.set(specialKey('horizontal', event.occupantId, anchor), event.id)
    }
    for (const column of event.columns) {
      const anchor = anchorRow * size + column
      bySpecial.set(specialKey('vertical', event.occupantId, anchor), event.id)
    }
  }
}

/**
 * Derive stable causal references from the sequential semantic causes emitted by
 * the resolver. References always point at an earlier event in the same turn.
 */
export function linkPresentationCauses(log: PresentationLog): readonly PresentationEvent[] {
  const events: PresentationEvent[] = []
  const bySpecial = new Map<string, string>()
  let lastDamageId: string | undefined
  let lastDamageTick = -1
  for (const event of log.events) {
    const causes = new Set<string>()
    const semanticCause = 'cause' in event ? event.cause : undefined
    if (semanticCause) {
      const source = bySpecial.get(causeKey(semanticCause))
      if (source) causes.add(source)
    }
    if ((event.kind === 'remove' || event.kind === 'layer' || event.kind === 'creation' || event.kind === 'spawn') && lastDamageId && lastDamageTick === event.tick) {
      causes.add(lastDamageId)
    }
    const linked: PresentationEvent = { ...event, causes: [...causes] }
    events.push(linked)
    if (event.kind === 'damage') {
      lastDamageId = event.id
      lastDamageTick = event.tick
    }
    registerCausalEvent(linked, bySpecial)
  }
  return events
}

export function buildTurnRecording(initialGame: Game, finalResolution: Resolution): TurnRecording {
  return {
    initial: projectRecordingState(initialGame),
    events: linkPresentationCauses(finalResolution.presentation),
    final: projectRecordingState(finalResolution.game),
  }
}

/** Resolve a swap to completion and package the authoritative turn recording. */
export function resolveSwapTurn(initialGame: Game, command: SwapCommand): TurnResolution {
  const queued = enqueueCommand(createResolution(initialGame), command)
  const resolution = drainResolution(queued, gameplayRules)
  return { recording: buildTurnRecording(initialGame, resolution), game: resolution.game, resolution }
}

export type BoosterTurnResult =
  | Readonly<{ accepted: true; recording: TurnRecording; game: Game; resolution: Resolution }>
  | Readonly<{ accepted: false; reason: BoosterRejection; game: Game; resolution: Resolution }>

/** Resolve a booster turn to completion and package the authoritative turn recording. */
export function resolveBoosterTurn(initialGame: Game, command: BoosterCommand, inventory: BoosterInventory): BoosterTurnResult {
  const initial = createResolution(initialGame)
  const submission = submitBooster(initial, command, inventory, gameplayRules)
  if (!submission.accepted) return { accepted: false, reason: submission.reason, game: initialGame, resolution: submission.resolution }
  const resolution = drainResolution(submission.resolution, gameplayRules)
  return { accepted: true, recording: buildTurnRecording(initialGame, resolution), game: resolution.game, resolution }
}
