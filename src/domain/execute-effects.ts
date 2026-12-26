import type { Game } from './core'
import { applyDamage } from './damage'
import type { DamageEffect } from './effects'
import { type MatchWave, protectedIndices } from './match-wave'
import { nextRandom } from './random'
import { awardScore, finalizeAttempt, scoreDamage, scorePoints } from './scoring'
import { fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type DamagePresentationEvent = Readonly<{ kind: 'damage'; cells: readonly number[]; removedIds: readonly number[] }> | Readonly<{ kind: 'special'; special: Special; anchor: number; target?: number }>
export type Effect = (DamageEffect & { suppressActivation?: ReadonlySet<number> }) | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number> }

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
    let effect: DamageEffect & { suppressActivation?: ReadonlySet<number> }
    if ('fish' in queued) {
      const protectedCells = protectedIndices(game, wave)
      const candidates = fishCandidates(game, new Set([...queued.excluded, ...(queued.reservations ?? []), ...protectedCells]))
      if (!candidates.length) continue
      const [random, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(random * candidates.length)]!
      queued.reservations?.add(target)
      presentation.push({ kind: 'special', special: 'fish', anchor: [...queued.excluded][0] ?? target, target })
      const occupant = game.board[target]
      if (queued.special === 'wrapped' && occupant && !occupant.special && !occupant.licorice && !occupant.armed && !game.overlay[target] && !protectedCells.has(target)) {
        game = awardScore({ ...game, board: game.board.map((item, index) => index === target ? { id: occupant.id, color: occupant.color, special: 'wrapped' as const } : item) }, scorePoints.specialCreation.wrapped)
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
      if (special !== 'fish') presentation.push({ kind: 'special', special, anchor: index })
      if (special === 'fish') {
        pending.push({ fish: true, excluded: new Set(effect.cells) })
      } else {
        const color = special === 'bomb' ? game.level.weights.map((_, colorIndex) => (['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const)[colorIndex]!).reduce((best, candidate) => game.board.filter(item => item && !item.armed && !item.licorice && item.special !== 'bomb' && item.color === candidate).length > game.board.filter(item => item && !item.armed && !item.licorice && item.special !== 'bomb' && item.color === best).length ? candidate : best) : undefined
        pending.push({ cells: specialCells(game, index, special, color).filter(cell => cell !== index) })
        if (special === 'wrapped') {
          retained.set(index, { id: occupant.id, color: occupant.color, armed: true })
          delayed.push({ occupantId: occupant.id, radius: 1 })
        }
      }
    }
    const direct = effect.cells.filter(index => !retained.has(index) && !protectedCells.has(index))
    const adjacent = effect.adjacent?.filter(index => !retained.has(index) && !protectedCells.has(index))
    const damageEffect: DamageEffect = adjacent?.length ? { cells: direct, adjacent } : { cells: direct }
    const result = applyDamage(game, [damageEffect])
    const scored = scoreDamage(game, result.game, result.removedIds)
    game = { ...scored, board: scored.board.map((occupant, index) => retained.get(index) ?? occupant) }
    presentation.push({ kind: 'damage', cells: [...new Set([...effect.cells, ...(effect.adjacent ?? [])])], removedIds: [...result.removedIds] })
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)), presentation, wave: { ...wave, activatedIds: activated } }
}
