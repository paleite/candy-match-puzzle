import type { Color, Game, TemporaryWrappedRequest } from './core'
import { applyDamage, type CellLayerSnapshot } from './damage'
import { areaCells, type DamageEffect } from './effects'
import { canActivateDestructionEffect } from './eligibility'
import { geometryOfTopology } from './geometry'
import type { MatchWave } from './match-wave'
import { hudPresentation, type LayerPresentationEvent, type PresentationPayload, type RemovePresentationEvent } from './presentation'
import { nextRandom } from './random'
import { awardScore, finalizeAttempt, scoreDamage, scorePoints } from './scoring'
import { type BombTarget, bombTargetColor, bombTargets, fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type { BombTarget, CellLayerSnapshot }
export type PresentationCause = Readonly<{ special: Special; anchor: number; occupantId?: number }>
export type CreationPresentationEvent = Readonly<{ kind: 'creation'; anchor: number; occupantId: number; color: Color; special: Special }>
export type DamagePresentationEvent =
  | Readonly<{ kind: 'damage'; match?: true; cells: readonly number[]; removedIds: readonly number[]; layers?: readonly CellLayerSnapshot[]; cause?: PresentationCause }>
  | Readonly<{ kind: 'conversion'; anchor: number; occupantId: number; color: Color; special: Special; temporary?: true; cause?: PresentationCause }>
  | Readonly<{ kind: 'combo'; combo: 'wrapped-stripe'; anchor: number; occupantId?: number; color: Color; stripeColor: Color; stripe: 'horizontal' | 'vertical'; rows: readonly number[]; columns: readonly number[] }>
  | CreationPresentationEvent
  | Readonly<{ kind: 'special'; special: 'wrapped'; anchor: number; occupantId: number; sourceOccupantId?: number; color?: Color; phase: 'first' | 'second'; targetCells: readonly number[]; cause?: PresentationCause }>
  | Readonly<{ kind: 'special'; special: Exclude<Special, 'wrapped'>; anchor: number; occupantId?: number; target?: number; color?: Color; targetColor?: Color; targetCells?: readonly number[]; targets?: readonly BombTarget[]; impact?: 'horizontal' | 'vertical' | 'wrapped'; cause?: PresentationCause }>
export type Effect =
  | (DamageEffect & { suppressActivation?: ReadonlySet<number>; fishExcluded?: ReadonlySet<number>; source?: PresentationCause; targets?: readonly BombTarget[] })
  | { fish: true; special?: Special; color?: Color; excluded: ReadonlySet<number>; reservations?: Set<number>; source?: PresentationCause; occupantId?: number; origin?: number }

export function executeEffects(
  initial: Game,
  initialEffects: readonly Effect[],
  initialWave: MatchWave,
  suppressedActivationIds?: ReadonlySet<number>,
) {
  let game = initial
  const wave = initialWave
  const presentation: PresentationPayload[] = []
  const pending = [...initialEffects]
  const activated = new Set(wave.activatedIds)
  const removedIds = new Set<number>()
  const temporaryWrapped: TemporaryWrappedRequest[] = []
  let chocolateRemoved = false
  const convertedFishReservations = new Map<number, Set<number>>()
  const reservationSet = (anchor: number): Set<number> => {
    const existing = convertedFishReservations.get(anchor)
    if (existing) return existing
    const created = new Set<number>()
    convertedFishReservations.set(anchor, created)
    return created
  }
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (cursor >= 4096) {
      const failed = finalizeAttempt(game, 'failed')
      presentation.push(hudPresentation(failed))
      return { game: failed, removedIds, chocolateRemoved, temporaryWrapped, presentation, wave: { ...wave, activatedIds: activated } }
    }
    const queued = pending[cursor]!
    const parentSource = queued.source
    let effect: DamageEffect & { suppressActivation?: ReadonlySet<number> }
    let impactSource: PresentationCause | undefined
    let fishExcluded: ReadonlySet<number> | undefined
    if ('fish' in queued) {
      const candidates = fishCandidates(game, new Set([...queued.excluded, ...(queued.reservations ?? [])]))
      if (!candidates.length) continue
      const [random, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(random * candidates.length)]!
      queued.reservations?.add(target)
      const origin = queued.origin ?? [...queued.excluded][0] ?? target
      const impact = queued.special === 'wrapped'
        ? 'wrapped' as const
        : queued.special === 'horizontal' || queued.special === 'vertical'
          ? queued.special
          : undefined
      const geometry = geometryOfTopology(game.level.topology)
      const targetCells = impact === 'wrapped'
        ? areaCells(geometry.rows, geometry.columns, target, 2).filter(index => game.level.topology.playable[index])
        : impact ? specialCells(game, target, impact) : undefined
      presentation.push({
        kind: 'special',
        special: 'fish',
        anchor: origin,
        ...(queued.occupantId !== undefined ? { occupantId: queued.occupantId } : {}),
        target,
        ...(queued.color ? { color: queued.color } : {}),
        ...(impact ? { impact, targetCells } : {}),
        ...(parentSource ? { cause: parentSource } : {}),
      })
      effect = targetCells ? { cells: targetCells } : { cells: [target] }
      impactSource = { special: 'fish', anchor: target, ...(queued.occupantId !== undefined ? { occupantId: queued.occupantId } : {}) }
    } else {
      fishExcluded = queued.fishExcluded
      const liveCells = queued.targets
        ? queued.targets.filter(target => game.board[target.cell]?.id === target.occupantId).map(target => target.cell)
        : queued.cells
      effect = { ...queued, cells: liveCells }
    }
    const effectSource = impactSource ?? parentSource
    // Snapshot specials caught in this effect before its damage lands. Specials
    // inside a blast still activate even though the blast removes them, but
    // their targets must be selected from the board after this damage.
    const activations: { index: number; occupantId: number; color: Color; special: Special }[] = []
    for (const index of new Set(effect.cells)) {
      const occupant = game.board[index]
      if (!canActivateDestructionEffect(occupant) || game.overlay[index] || activated.has(occupant.id) || effect.suppressActivation?.has(occupant.id) || suppressedActivationIds?.has(occupant.id)) continue
      const special: Special = occupant.special
      activated.add(occupant.id)
      game = awardScore(game, scorePoints.specialActivation[special])
      activations.push({ index, occupantId: occupant.id, color: occupant.color, special })
    }
    const damageEffect: DamageEffect = {
      cells: effect.cells,
      ...(effect.adjacent?.length ? { adjacent: effect.adjacent } : {}),
      ...(effect.matchColor ? { matchColor: effect.matchColor } : {}),
      ...(effect.hitSource ? { hitSource: effect.hitSource } : {}),
    }
    const beforeDamage = game
    const result = applyDamage(beforeDamage, [damageEffect])
    const scored = scoreDamage(beforeDamage, result.game, result.removedIds)
    game = scored
    for (const activation of activations) {
      const { index, occupantId, color, special } = activation
      const source: PresentationCause = { special, anchor: index, occupantId }
      if (special === 'fish') {
        const convertedByBomb = effectSource?.special === 'bomb'
        pending.push({
          fish: true,
          excluded: new Set([...effect.cells, ...(fishExcluded ?? [])]),
          source: effectSource ?? source,
          occupantId,
          origin: index,
          color,
          ...(convertedByBomb ? { reservations: reservationSet(effectSource.anchor) } : {}),
        })
      } else if (special === 'wrapped') {
        const cells = specialCells(game, index, special)
        temporaryWrapped.push({ index, color, radius: 1, sourceId: occupantId })
        presentation.push({ kind: 'special', special: 'wrapped', anchor: index, occupantId, phase: 'first', targetCells: cells.filter(cell => cell !== index), ...(effectSource ? { cause: effectSource } : {}) })
        pending.push({ cells: cells.filter(cell => cell !== index), source })
      } else if (special === 'bomb') {
        const targetColor = bombTargetColor(game)
        const targets = bombTargets(game, targetColor)
        const targetCells = specialCells(game, index, special, targetColor)
        presentation.push({ kind: 'special', special, anchor: index, occupantId, targetCells, targets, targetColor, ...(effectSource ? { cause: effectSource } : {}) })
        pending.push({ cells: targets.map(target => target.cell), targets, source })
      } else {
        const cells = specialCells(game, index, special)
        presentation.push({ kind: 'special', special, anchor: index, occupantId, targetCells: cells, ...(effectSource ? { cause: effectSource } : {}) })
        pending.push({ cells: cells.filter(cell => cell !== index), source })
      }
    }
    presentation.push({
      kind: 'damage',
      ...(wave.origin === 'match' && cursor === 0 ? { match: true as const } : {}),
      cells: [...new Set([...effect.cells, ...(effect.adjacent ?? [])])],
      removedIds: [...result.removedIds],
      ...(result.layers.length ? { layers: result.layers } : {}),
      ...(effectSource ? { cause: effectSource } : {}),
    })
    const removalCells = new Map<number, number>()
    for (const [cell, occupant] of beforeDamage.board.entries()) {
      if (occupant && result.removedIds.has(occupant.id)) removalCells.set(occupant.id, cell)
    }
    for (const occupantId of [...result.removedIds].sort((first, second) => (removalCells.get(first) ?? 0) - (removalCells.get(second) ?? 0))) {
      const cell = removalCells.get(occupantId)
      if (cell === undefined) continue
      const remove: RemovePresentationEvent = { kind: 'remove', occupantId, cell, ...(effectSource ? { cause: effectSource } : {}) }
      presentation.push(remove)
    }
    for (const layer of result.layers) {
      const before = { jelly: beforeDamage.jelly[layer.index] ?? 0, frosting: beforeDamage.frosting[layer.index] ?? 0, chocolate: beforeDamage.chocolate[layer.index] ?? false, overlay: beforeDamage.overlay[layer.index] ?? 0 }
      if (before.jelly === layer.jelly && before.frosting === layer.frosting && before.chocolate === layer.chocolate && before.overlay === layer.overlay) continue
      const payload: LayerPresentationEvent = { kind: 'layer', index: layer.index, jelly: layer.jelly, frosting: layer.frosting, chocolate: layer.chocolate, overlay: layer.overlay }
      presentation.push(payload)
    }
    presentation.push(hudPresentation(game))
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, temporaryWrapped, presentation, wave: { ...wave, activatedIds: activated } }
}
