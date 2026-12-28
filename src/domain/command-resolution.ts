import { recordDamage } from './causality'
import { planCombination } from './combinations'
import type { Game } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { areaCells } from './effects'
import { inFlightIds } from './eligibility'
import { schedule } from './event-queue'
import { type DamagePresentationEvent, type Effect, executeEffects } from './execute-effects'
import type { SwapCommand } from './interaction'
import { addPendingOwner } from './match-context'
import { resolveMatches } from './match-resolution'
import { startWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution, scheduleMatchWakeup } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { specialCells } from './special-effects'
import { eligibleGroups } from './specials'

/** Called only after identity and eligibility validation. */
export function acceptCommand(state: Resolution, command: SwapCommand): Resolution {
  const first = command.first.index, second = command.second.index
  const board = [...state.game.board]
  const left = board[first]!, right = board[second]!
  board[first] = right
  board[second] = left
  let game: Game = { ...state.game, board, moves: state.game.moves - 1 }
  const matchGroups = eligibleGroups(game.board, inFlightIds(state.moving, state.settling), 8)
  const preferredOccupantIds = [left.id, right.id].filter(id => game.board.some(occupant => occupant?.id === id))
  const effects: Effect[] = []
  const delayed: { occupantId: number; radius: number }[] = []
  const firstWrappedEvents: DamagePresentationEvent[] = []
  const conversionEvents: DamagePresentationEvent[] = []
  let bombEvent: DamagePresentationEvent | undefined
  let wrappedStripeEvent: DamagePresentationEvent | undefined
  if (first !== second && left.special && right.special) {
    const plan = planCombination(game, first, second)
    const suppressed = new Set([left.id, right.id])
    const retained = new Set(plan.delayed.map(effect => effect.occupantId))
    const conversions = new Map(plan.conversions.map(conversion => [conversion.occupantId, conversion.special]))
    const converted = { ...game, board: board.map(occupant => occupant && retained.has(occupant.id) ? { id: occupant.id, color: occupant.color, armed: true as const } : occupant && conversions.has(occupant.id) ? { id: occupant.id, color: occupant.color, special: conversions.get(occupant.id) } : occupant) }
    const conversionPoints = plan.conversions.reduce((total, conversion) => total + scorePoints.specialCreation[conversion.special], 0)
    game = awardScore(converted, conversionPoints + scorePoints.specialActivation[left.special] + scorePoints.specialActivation[right.special])
    const bombIndex = left.special === 'bomb' ? second : right.special === 'bomb' ? first : undefined
    const bombPartner = bombIndex === undefined ? undefined : bombIndex === second ? right : left
    if (bombIndex !== undefined && bombPartner) {
      const targetCells = bombPartner.special === 'bomb'
        ? game.level.topology.playable.flatMap((playable, index) => playable ? [index] : [])
        : specialCells(game, bombIndex, 'bomb', bombPartner.color)
      bombEvent = {
        kind: 'special',
        special: 'bomb',
        anchor: bombIndex,
        targetCells,
        ...(bombPartner.special === 'bomb' ? {} : { targetColor: bombPartner.color }),
      }
    }
    const conversionSource = bombIndex === undefined ? undefined : { special: 'bomb' as const, anchor: bombIndex }
    const retainedCells = new Set(game.board.flatMap((occupant, index) => occupant && (retained.has(occupant.id) || conversions.has(occupant.id)) ? [index] : []))
    const wrappedStripe = plan.wrappedStripe
    const wrappedCauses = wrappedStripe?.causes
    if (wrappedStripe) {
      wrappedStripeEvent = {
        kind: 'combo',
        combo: 'wrapped-stripe',
        anchor: wrappedStripe.anchor,
        color: wrappedStripe.color,
        stripeColor: wrappedStripe.stripeColor,
        stripe: wrappedStripe.stripe,
        rows: wrappedStripe.rows,
        columns: wrappedStripe.columns,
      }
    }
    for (let footprintIndex = 0; footprintIndex < plan.footprints.length; footprintIndex++) {
      const cells = plan.footprints[footprintIndex]!
      const lineCause = wrappedCauses?.[footprintIndex]
      effects.push({
        cells: cells.filter(index => !retainedCells.has(index)),
        suppressActivation: suppressed,
        ...(lineCause ? { source: { special: lineCause.orientation, anchor: lineCause.anchor } } : conversionSource ? { source: conversionSource } : {}),
      })
    }
    for (const conversion of plan.conversions) {
      const anchor = game.board.findIndex(occupant => occupant?.id === conversion.occupantId)
      if (anchor < 0) continue
      const occupant = game.board[anchor]!
      conversionEvents.push({
        kind: 'conversion',
        anchor,
        occupantId: occupant.id,
        color: occupant.color,
        special: conversion.special,
        ...(conversionSource ? { cause: conversionSource } : {}),
      })
      effects.push({ cells: [anchor], ...(conversionSource ? { source: conversionSource } : {}) })
    }
    const reservations = new Set<number>()
    const fishOrigin = left.special === 'fish' ? second : right.special === 'fish' ? first : undefined
    const fishColor = left.special === 'fish' ? left.color : right.special === 'fish' ? right.color : undefined
    for (const special of plan.fish) effects.push({ fish: true, special, excluded: new Set([first, second]), reservations, ...(fishOrigin !== undefined ? { origin: fishOrigin } : {}), ...(fishColor ? { color: fishColor } : {}) })
    delayed.push(...plan.delayed)
    for (const effect of plan.delayed) {
      const anchor = game.board.findIndex(occupant => occupant?.id === effect.occupantId)
      if (anchor < 0 || !game.board[anchor]?.armed) continue
      const targetCells = areaCells(8, anchor, effect.radius).filter(index => game.level.topology.playable[index])
      firstWrappedEvents.push({ kind: 'special', special: 'wrapped', anchor, occupantId: effect.occupantId, phase: 'first', targetCells })
    }
  } else if (left.special || right.special) {
    const anchor = left.special ? second : first
    const special = game.board[anchor]!.special
    const partner = left.special ? right : left
    if (special === 'bomb' && first !== second && !partner.licorice) {
      game = awardScore(game, scorePoints.specialActivation.bomb)
      const targetCells = specialCells(game, anchor, 'bomb', partner.color)
      bombEvent = { kind: 'special', special: 'bomb', anchor, targetColor: partner.color, targetCells }
      effects.push({ cells: targetCells, suppressActivation: new Set([game.board[anchor]!.id]), source: { special: 'bomb', anchor } })
    } else if (special === 'fish' && !matchGroups.some(group => group.cells.includes(anchor))) {
      effects.push({ cells: [anchor] })
    }
  }
  const cellCauses = new Map(state.cellCauses)
  cellCauses.set(first, state.activeCauses)
  cellCauses.set(second, state.activeCauses)
  state = { ...state, game, cellCauses }
  if (!effects.length) return resolveMatches(state, { preferredAnchors: [second, first], preferredOccupantIds, causes: state.activeCauses })
  const started = startWave(state, 'command')
  const damage = executeEffects(game, effects, started.wave)
  const recorded = recordDamage(started.state, damage.game, started.state.activeCauses)
  const stored = storeWave(recorded, damage.wave)
  const moving = new Set([...stored.moving].filter(id => !damage.removedIds.has(id)))
  const settling = new Set([...stored.settling].filter(id => !damage.removedIds.has(id)))
  const owned = addPendingOwner(stored.matchContext, preferredOccupantIds, state.activeCauses)
  const presented = emitPresentation({ ...stored, matchContext: owned.context, moving, settling }, ...(bombEvent ? [bombEvent] : []), ...(wrappedStripeEvent ? [wrappedStripeEvent] : []), ...firstWrappedEvents, ...conversionEvents, ...damage.presentation)
  let next: Resolution = scheduleMatchWakeup(presented, presented.queue.tick)
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of [...delayed, ...damage.delayed]) if (!damage.removedIds.has(effect.occupantId)) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, started.wave.id)
  return next
}
