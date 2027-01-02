import { type BoardOccupant, type Color, type Game, isCandy } from './core'
import { type DamageEffect, effectTargets } from './effects'
import { canBeRemovedByEffect } from './eligibility'
import { applyFeatureDamage, type FeatureHit } from './feature-effects'

export type CellLayerSnapshot = Readonly<{ index: number; jelly: number; frosting: number; chocolate: boolean; overlay: number }>

export type DamageResult = Readonly<{
  game: Game
  removedIds: ReadonlySet<number>
  chocolateRemoved: boolean
  touched: readonly number[]
  layers: readonly CellLayerSnapshot[]
}>

const COLOR_SET: Record<string, true> = { red: true, blue: true, green: true, yellow: true, purple: true, orange: true }

/** Apply each effect once per cell. Direct hits damage layers and occupants. Adjacent hits damage blockers only. */
export function applyDamage(game: Game, effects: readonly DamageEffect[]): DamageResult {
  let state = game
  const removedIds = new Set<number>()
  const touched = new Set<number>()
  let chocolateRemoved = false
  const pending: DamageEffect[] = [...effects]
  let extraWaves = 0
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (extraWaves > 128) break
    const effect = pending[cursor]!
    const beforeEffect = state
    const board: (BoardOccupant | null)[] = [...beforeEffect.board]
    const jelly = [...beforeEffect.jelly]
    const frosting = [...beforeEffect.frosting]
    const overlay = [...beforeEffect.overlay]
    const chocolate = [...beforeEffect.chocolate]
    const effectRemoved = new Set<number>()
    let remaining = beforeEffect.remaining
    const removeOccupant = (index: number): void => {
      const occupant = board[index]
      if (!occupant || !isCandy(occupant)) return
      board[index] = null
      effectRemoved.add(occupant.id)
      removedIds.add(occupant.id)
      if (!occupant.licorice && occupant.special !== 'bomb' && occupant.color === beforeEffect.level.targetColor) remaining = Math.max(0, remaining - 1)
    }
    const targets = effectTargets(effect, board.length)
    const hits = new Map<number, FeatureHit>()
    const color = effect.matchColor && COLOR_SET[effect.matchColor] ? effect.matchColor as Color : undefined
    const source = effect.hitSource ?? 'special'
    const addHit = (cell: number, direct: boolean): void => {
      const existing = hits.get(cell)
      if (!existing) {
        hits.set(cell, { cell, direct, ...(color ? { matchColor: color } : {}), source })
        return
      }
      const nextSource = direct && source !== 'match' ? source : existing.source
      hits.set(cell, {
        ...existing,
        direct: existing.direct || direct,
        ...(existing.matchColor ?? color ? { matchColor: existing.matchColor ?? color } : {}),
        source: nextSource,
      })
    }
    for (const index of targets.cells) {
      touched.add(index)
      addHit(index, true)
      if (overlay[index]! > 0) overlay[index] = overlay[index]! - 1
      else {
        const occupant = board[index]
        if (canBeRemovedByEffect(occupant)) removeOccupant(index)
      }
      if (frosting[index]! > 0) frosting[index] = frosting[index]! - 1
      if (chocolate[index]) { chocolate[index] = false; chocolateRemoved = true }
      if (jelly[index]! > 0) jelly[index] = jelly[index]! - 1
    }
    for (const index of targets.adjacent) {
      touched.add(index)
      addHit(index, false)
      const occupant = board[index]
      if (isCandy(occupant) && occupant.licorice) {
        removeOccupant(index)
        if (jelly[index]! > 0) jelly[index] = jelly[index]! - 1
      }
      if (frosting[index]! > 0) frosting[index] = frosting[index]! - 1
      if (chocolate[index]) { chocolate[index] = false; chocolateRemoved = true }
    }
    const baseState: Game = {
      ...beforeEffect,
      board,
      remaining,
      chocolate,
      frosting,
      overlay,
      jelly,
    }
    const feature = applyFeatureDamage(baseState, {
      hits: [...hits.values()],
      beforeGame: beforeEffect,
      removedIds: effectRemoved,
    })
    state = feature.game
    if (feature.extraCells.length) {
      extraWaves += 1
      for (const cell of feature.extraCells) touched.add(cell)
      pending.push({ cells: [...feature.extraCells], hitSource: 'special' })
    }
  }
  const touchedCells = [...touched]
  return {
    game: state,
    removedIds,
    chocolateRemoved,
    touched: touchedCells,
    layers: touchedCells.map(index => ({
      index,
      jelly: state.jelly[index] ?? 0,
      frosting: state.frosting[index] ?? 0,
      chocolate: state.chocolate[index] ?? false,
      overlay: state.overlay[index] ?? 0,
    })),
  }
}
