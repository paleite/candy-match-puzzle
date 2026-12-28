import type { Color, Game } from './core'
import { applyDamage } from './damage'
import type { DamageEffect } from './effects'
import { type MatchWave, protectedIndices } from './match-wave'
import { nextRandom } from './random'
import { awardScore, finalizeAttempt, scoreDamage, scorePoints } from './scoring'
import { bombTargetColor, fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type PresentationCause = Readonly<{ special: Special; anchor: number }>
export type CreationPresentationEvent = Readonly<{ kind: 'creation'; anchor: number; occupantId: number; color: Color; special: Special }>
export type DamagePresentationEvent =
  | Readonly<{ kind: 'damage'; cells: readonly number[]; removedIds: readonly number[]; cause?: PresentationCause }>
  | Readonly<{ kind: 'conversion'; anchor: number; occupantId: number; color: Color; special: Special; cause?: PresentationCause }>
  | Readonly<{ kind: 'combo'; combo: 'wrapped-stripe'; anchor: number; color: Color; stripeColor: Color; stripe: 'horizontal' | 'vertical'; rows: readonly number[]; columns: readonly number[] }>
  | CreationPresentationEvent
  | Readonly<{ kind: 'special'; special: 'wrapped'; anchor: number; occupantId: number; phase: 'first' | 'second'; targetCells: readonly number[]; cause?: PresentationCause }>
  | Readonly<{ kind: 'special'; special: Exclude<Special, 'wrapped'>; anchor: number; occupantId?: number; target?: number; targetColor?: Color; targetCells?: readonly number[]; cause?: PresentationCause }>
export type Effect =
  | (DamageEffect & { suppressActivation?: ReadonlySet<number>; source?: PresentationCause })
  | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number>; source?: PresentationCause; occupantId?: number }

export function executeEffects(initial: Game, initialEffects: readonly Effect[], initialWave: MatchWave) {
  let game = initial
  const wave = initialWave
  const presentation: DamagePresentationEvent[] = []
  const pending = [...initialEffects]
  const activated = new Set(wave.activatedIds)
  const removedIds = new Set<number>()
  let chocolateRemoved = false
  const delayed: { occupantId: number; radius: number }[] = []
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (cursor >= 4096) return { game: finalizeAttempt(game, 'failed'), removedIds, chocolateRemoved, delayed, presentation, wave: { ...wave, activatedIds: activated } }
    const queued = pending[cursor]!
    const parentSource = queued.source
    let effect: DamageEffect & { suppressActivation?: ReadonlySet<number> }
    if ('fish' in queued) {
      const protectedCells = protectedIndices(game, wave)
      const candidates = fishCandidates(game, new Set([...queued.excluded, ...(queued.reservations ?? []), ...protectedCells]))
      if (!candidates.length) continue
      const [random, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(random * candidates.length)]!
      queued.reservations?.add(target)
      presentation.push({ kind: 'special', special: 'fish', anchor: [...queued.excluded][0] ?? target, ...(queued.occupantId !== undefined ? { occupantId: queued.occupantId } : {}), target, ...(parentSource ? { cause: parentSource } : {}) })
      const occupant = game.board[target]
      if (queued.special === 'wrapped' && occupant && !occupant.special && !occupant.licorice && !occupant.armed && !game.overlay[target] && !protectedCells.has(target)) {
        game = awardScore({ ...game, board: game.board.map((item, index) => index === target ? { id: occupant.id, color: occupant.color, special: 'wrapped' as const } : item) }, scorePoints.specialCreation.wrapped)
        presentation.push({ kind: 'conversion', anchor: target, occupantId: occupant.id, color: occupant.color, special: 'wrapped' })
        effect = { cells: [target] }
      } else {
        effect = { cells: queued.special && queued.special !== 'fish' ? specialCells(game, target, queued.special) : [target] }
      }
    } else effect = queued
    const retained = new Map<number, NonNullable<Game['board'][number]>>()
    const protectedCells = protectedIndices(game, wave)
    for (const index of new Set(effect.cells)) {
      const occupant = game.board[index]
      if (!occupant?.special || game.overlay[index] || protectedCells.has(index) || activated.has(occupant.id) || effect.suppressActivation?.has(occupant.id)) continue
      const special: Special = occupant.special
      activated.add(occupant.id)
      game = awardScore(game, scorePoints.specialActivation[special])
      if (special === 'fish') {
        pending.push({ fish: true, excluded: new Set(effect.cells), source: { special, anchor: index }, occupantId: occupant.id })
      } else if (special === 'wrapped') {
        const cells = specialCells(game, index, special)
        retained.set(index, { id: occupant.id, color: occupant.color, armed: true })
        delayed.push({ occupantId: occupant.id, radius: 1 })
        presentation.push({ kind: 'special', special: 'wrapped', anchor: index, occupantId: occupant.id, phase: 'first', targetCells: cells, ...(parentSource ? { cause: parentSource } : {}) })
        pending.push({ cells: cells.filter(cell => cell !== index), source: { special, anchor: index } })
      } else {
        const targetColor = special === 'bomb' ? bombTargetColor(game) : undefined
        const cells = specialCells(game, index, special, targetColor)
        presentation.push({ kind: 'special', special, anchor: index, occupantId: occupant.id, targetCells: cells, ...(targetColor ? { targetColor } : {}), ...(parentSource ? { cause: parentSource } : {}) })
        pending.push({ cells: cells.filter(cell => cell !== index), source: { special, anchor: index } })
      }
    }
    const direct = effect.cells.filter(index => !retained.has(index) && !protectedCells.has(index))
    const adjacent = effect.adjacent?.filter(index => !retained.has(index) && !protectedCells.has(index))
    const damageEffect: DamageEffect = adjacent?.length ? { cells: direct, adjacent } : { cells: direct }
    const result = applyDamage(game, [damageEffect])
    const scored = scoreDamage(game, result.game, result.removedIds)
    game = { ...scored, board: scored.board.map((occupant, index) => retained.get(index) ?? occupant) }
    presentation.push({ kind: 'damage', cells: [...new Set([...effect.cells, ...(effect.adjacent ?? [])])], removedIds: [...result.removedIds], ...(parentSource ? { cause: parentSource } : {}) })
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)), presentation, wave: { ...wave, activatedIds: activated } }
}
