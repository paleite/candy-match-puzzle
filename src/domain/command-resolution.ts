import { recordDamage } from './causality'
import { type ColorBombActivationPlan, planColorBombActivation, resolveColorBombActivation } from './color-bomb'
import { planCombination } from './combinations'
import { type Game, isCandy, type TemporaryWrappedRequest } from './core'
import { areaCells } from './effects'
import { inFlightIds, matchableBoard } from './eligibility'
import { schedule } from './event-queue'
import { type DamagePresentationEvent, type Effect, executeEffects } from './execute-effects'
import { collectOrderProgress } from './feature-effects'
import { bumpMetric, hasFeatureTurnEnd } from './feature-state'
import { createSwapDescriptor, type SwapCommand } from './interaction'
import { pruneDeferredByOccupantIds } from './match-context'
import { type MatchResolutionMetadata, resolveMatches } from './match-resolution'
import { startWave, storeWave } from './match-wave'
import { emitPresentation, type MatchRequest, resetIdleLifecycle, type Resolution, scheduleMatchWakeup, synchronizeLifecycle } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { specialCells } from './special-effects'
import { eligibleGroups } from './specials'
import { ensureStabilityTick, insertTemporaryWrapped } from './temporary-wrapped'

/** Called only after identity and eligibility validation. */
export function acceptCommand(state: Resolution, command: SwapCommand): Resolution {
  const first = command.first.index, second = command.second.index
  const geometry = state.game.level.topology
  const swapWakeup: MatchRequest | undefined = state.matchEligibility.mode === 'baseline'
    ? undefined
    : state.activeCauses.length
      ? { swapExemptions: [{ causes: [...state.activeCauses], swapCells: [first, second] }] }
      : { swapCells: [first, second] }
  const board = [...state.game.board]
  const left = board[first]!, right = board[second]!
  if (!isCandy(left) || !isCandy(right)) return state
  board[first] = right
  board[second] = left
  const lastSwap = createSwapDescriptor(command, false, geometry.columns)
  const features = hasFeatureTurnEnd(state.game.level)
    ? { ...state.game.features, metrics: bumpMetric(state.game.features.metrics, 'turnsStarted') }
    : state.game.features
  let game: Game = { ...state.game, board, moves: state.game.moves - 1, lastSwap, features }
  const matchGroups = eligibleGroups(matchableBoard(game), inFlightIds(state.moving, state.settling), geometry.columns, geometry.rows)
  const effects: Effect[] = []
  const crossEvents: DamagePresentationEvent[] = []
  const firstWrappedEvents: DamagePresentationEvent[] = []
  const conversionEvents: DamagePresentationEvent[] = []
  let bombEvent: DamagePresentationEvent | undefined
  let wrappedStripeEvent: DamagePresentationEvent | undefined
  let combinationTemporary: TemporaryWrappedRequest[] = []
  let colorBombPlan: ColorBombActivationPlan | undefined
  let convertedIds: readonly number[] = []
  if (first !== second && left.special && right.special) {
    // Combination handlers consume or mark both swapped partners before
    // ordinary match resolution. In the Flash reference, match precedence
    // follows occupant matchability when MatchProcessor rebuilds the grid:
    // special-special handlers mark or destroy swapped cells before match
    // check, suppressing a simultaneous match. Fish + Fish has no Flash
    // handler; the modern project Fish + Fish combination (S02) uses this
    // branch intentionally. Static analysis of the modern Android APK
    // (1.339.0.2) also executes special-special handlers before ordinary
    // pattern matching; see docs/research/modern-apk-special-special-precedence.md.
    const plan = planCombination(game, first, second)
    const stripeLike = (special: string | undefined): boolean => special === 'horizontal' || special === 'vertical'
    const comboOrderItem = stripeLike(left.special) && stripeLike(right.special) ? 10
      : (stripeLike(left.special) && right.special === 'wrapped') || (stripeLike(right.special) && left.special === 'wrapped') ? 11
        : (stripeLike(left.special) && right.special === 'bomb') || (stripeLike(right.special) && left.special === 'bomb') ? 12
          : left.special === 'bomb' && right.special === 'bomb' ? 13
            : (left.special === 'bomb' && right.special === 'wrapped') || (right.special === 'bomb' && left.special === 'wrapped') ? 14
              : left.special === 'wrapped' && right.special === 'wrapped' ? 15
                : undefined
    if (comboOrderItem !== undefined && hasFeatureTurnEnd(state.game.level)) {
      game = { ...game, features: collectOrderProgress(game.features, comboOrderItem) }
    }
    const suppressed = new Set([left.id, right.id])
    const previousSpecials = new Map(board.flatMap(occupant => isCandy(occupant) ? [[occupant.id, occupant.special] as const] : []))
    const conversions = new Map(plan.conversions.map(conversion => [conversion.occupantId, conversion.special]))
    convertedIds = plan.conversions.map(conversion => conversion.occupantId)
    const converted = { ...game, board: board.map(occupant => isCandy(occupant) && conversions.has(occupant.id) ? { ...occupant, special: conversions.get(occupant.id) } : occupant) }
    const conversionPoints = plan.conversions.reduce((total, conversion) => total + scorePoints.specialCreation[conversion.special], 0)
    game = awardScore(converted, conversionPoints + scorePoints.specialActivation[left.special] + scorePoints.specialActivation[right.special])
    const bombIndex = left.special === 'bomb' ? second : right.special === 'bomb' ? first : undefined
    const bombPartner = bombIndex === undefined ? undefined : bombIndex === second ? right : left
    const bombOccupant = bombIndex === undefined ? undefined : game.board[bombIndex]
    if (bombIndex !== undefined && bombPartner) {
      const targetCells = bombPartner.special === 'bomb'
        ? game.level.topology.playable.flatMap((playable, index) => playable ? [index] : [])
        : specialCells(game, bombIndex, 'bomb', bombPartner.color)
      bombEvent = {
        kind: 'special',
        special: 'bomb',
        anchor: bombIndex,
        ...(bombOccupant ? { occupantId: bombOccupant.id } : {}),
        targetCells,
        ...(bombPartner.special === 'bomb' ? {} : { targetColor: bombPartner.color }),
      }
    }
    const conversionSource = bombIndex === undefined || !bombOccupant
      ? undefined
      : { special: 'bomb' as const, anchor: bombIndex, occupantId: bombOccupant.id }
    const retainedCells = new Set(game.board.flatMap((occupant, index) => occupant && conversions.has(occupant.id) ? [index] : []))
    const wrappedStripe = plan.wrappedStripe
    const wrappedCauses = wrappedStripe?.causes
    if (wrappedStripe) {
      wrappedStripeEvent = {
        kind: 'combo',
        combo: 'wrapped-stripe',
        anchor: wrappedStripe.anchor,
        occupantId: wrappedStripe.occupantId,
        color: wrappedStripe.color,
        stripeColor: wrappedStripe.stripeColor,
        stripe: wrappedStripe.stripe,
        rows: wrappedStripe.rows,
        columns: wrappedStripe.columns,
      }
    }
    for (let footprintIndex = 0; footprintIndex < plan.footprints.length; footprintIndex++) {
      const cells = plan.footprints[footprintIndex]!
      const cross = plan.stripeCross?.[footprintIndex]
      if (cross) {
        crossEvents.push({
          kind: 'special', special: cross.orientation, anchor: cross.anchor,
          occupantId: cross.occupantId, targetCells: cells,
          color: left.special === cross.orientation ? left.color : right.color,
        })
      }
      const lineCause = cross ?? wrappedCauses?.[footprintIndex]
      const source = lineCause
        ? { special: lineCause.orientation, anchor: lineCause.anchor, occupantId: lineCause.occupantId }
        : footprintIndex === 0 && plan.wrappedWrapped
          ? plan.wrappedWrapped
          : conversionSource
      effects.push({
        cells: cells.filter(index => !retainedCells.has(index)),
        suppressActivation: suppressed,
        ...(source ? { source } : {}),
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
        ...(previousSpecials.get(occupant.id) !== conversion.special ? { temporary: true as const } : {}),
        ...(conversionSource ? { cause: conversionSource } : {}),
      })
      effects.push({ cells: [anchor], ...(conversionSource ? { source: conversionSource } : {}) })
    }
    const reservations = new Set<number>()
    const fishOrigin = left.special === 'fish' ? second : right.special === 'fish' ? first : undefined
    const fishColor = left.special === 'fish' ? left.color : right.special === 'fish' ? right.color : undefined
    for (const special of plan.fish) effects.push({ fish: true, special, excluded: new Set([first, second]), reservations, ...(fishOrigin !== undefined ? { origin: fishOrigin } : {}), ...(fishColor ? { color: fishColor } : {}) })
    combinationTemporary = [...plan.temporaryWrapped]
    for (const request of combinationTemporary) {
      const targetCells = areaCells(geometry.rows, geometry.columns, request.index, request.radius).filter(index => game.level.topology.playable[index] && index !== request.index)
      firstWrappedEvents.push({ kind: 'special', special: 'wrapped', anchor: request.index, occupantId: request.sourceId, color: request.color, phase: 'first', targetCells })
    }
  } else if (left.special || right.special) {
    const anchor = left.special ? second : first
    const special = game.board[anchor]!.special
    const partner = left.special ? right : left
    if (special === 'bomb' && first !== second && !partner.licorice) {
      colorBombPlan = planColorBombActivation(game, anchor, partner.color)
    } else if (special === 'fish' && !matchGroups.some(group => group.cells.includes(anchor))) {
      // A Fish swapped with an ordinary candy activates even without a match,
      // but a match created by the same swap must survive until match
      // resolution. Keep the Fish from consuming cells of those pending groups.
      const fishExcluded = new Set(matchGroups.flatMap(group => group.cells))
      effects.push({ cells: [anchor], ...(fishExcluded.size ? { fishExcluded } : {}) })
    }
  }
  const cellCauses = new Map(state.cellCauses)
  cellCauses.set(first, state.activeCauses)
  cellCauses.set(second, state.activeCauses)
  state = { ...state, game, cellCauses }
  if (colorBombPlan) {
    // Flash resolves a match formed by the swap before the Color Bomb's
    // deferred target-color plan removes surviving snapshot targets.
    const metadata: MatchResolutionMetadata = {
      createdOccupantIds: new Set<number>(),
      reconfiguredLifecycleIds: new Set<number>(),
    }
    const matched = resolveMatches(
      state,
      { causes: state.activeCauses, swapCells: [first, second] },
      new Set([colorBombPlan.occupantId]),
      metadata,
    )
    return synchronizeLifecycle(resolveColorBombActivation(
      matched,
      colorBombPlan,
      swapWakeup,
      metadata.createdOccupantIds,
    ))
  }
  if (!effects.length) {
    return resolveMatches(state, { causes: state.activeCauses, swapCells: [first, second] })
  }
  const started = startWave(state, 'command')
  const damage = executeEffects(game, effects, started.wave)
  const recorded = recordDamage(started.state, damage.game, started.state.activeCauses)
  const stored = storeWave(recorded, damage.wave)
  const moving = new Set([...stored.moving].filter(id => !damage.removedIds.has(id)))
  const settling = new Set([...stored.settling].filter(id => !damage.removedIds.has(id)))
  const temporaryRequests: TemporaryWrappedRequest[] = [
    ...combinationTemporary.map(request => ({ ...request, causes: state.activeCauses })),
    ...damage.temporaryWrapped.map(request => ({ ...request, causes: state.activeCauses })),
  ]
  let next: Resolution = emitPresentation({ ...stored, moving, settling }, ...(bombEvent ? [bombEvent] : []), ...(wrappedStripeEvent ? [wrappedStripeEvent] : []), ...crossEvents, ...firstWrappedEvents, ...conversionEvents, ...damage.presentation)
  next = resetIdleLifecycle(next, convertedIds)
  if (convertedIds.length) next = { ...next, matchContext: pruneDeferredByOccupantIds(next.matchContext, convertedIds) }
  next = scheduleMatchWakeup(next, next.queue.tick, swapWakeup)
  if (temporaryRequests.length) next = insertTemporaryWrapped(next, temporaryRequests, state.activeCauses)
  next = ensureStabilityTick(next)
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  return synchronizeLifecycle(next)
}
