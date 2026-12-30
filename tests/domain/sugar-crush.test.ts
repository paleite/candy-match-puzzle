import { describe, expect, it } from 'vitest'

import { createGame } from '../../src/domain/core'
import { drainResolution } from '../../src/domain/drain-resolution'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { createResolution } from '../../src/domain/resolution'
import { beginSugarCrush } from '../../src/domain/sugar-crush'
import { levels } from '../../src/levels/campaign'

function bonusFixture(mode: 'order' | 'light-up' | 'jelly-order', moves: number, special = false) {
  const initial = createGame(123, { ...levels[0]!, mode })
  const board = initial.board.map((occupant, index) =>
    occupant && index === 27 && special ? { id: occupant.id, color: occupant.color, special: 'horizontal' as const } : occupant)
  return { ...initial, board, remaining: 0, moves, score: 100 }
}

function resolveBonus(game: ReturnType<typeof bonusFixture>) {
  return drainResolution(beginSugarCrush(createResolution(game)), gameplayRules)
}

describe('Sugar Crush', () => {
  it('finalizes immediately when no moves or specials remain', () => {
    const result = resolveBonus(bonusFixture('order', 0))
    expect(result.game.status).toBe('won')
    expect(result.presentation.events.some(event => event.kind === 'sugarCrush')).toBe(false)
  })

  it('counts down moves, converts stripes, detonates them and records the final score', () => {
    const result = resolveBonus(bonusFixture('order', 3))
    const events = result.presentation.events
    const moves = events.filter(event => event.kind === 'sugarCrush' && event.phase === 'move')
    expect(moves).toHaveLength(3)
    expect(moves.map(event => event.points)).toEqual([3000, 3000, 3000])
    expect(moves.map(event => event.moves)).toEqual([2, 1, 0])
    expect(events.some(event => event.kind === 'conversion')).toBe(true)
    expect(events.some(event => event.kind === 'special')).toBe(true)
    expect(result.game.status).toBe('won')
    expect(result.game.score).toBeGreaterThanOrEqual(9100)
    expect(result.game.result?.score).toBe(result.game.score)
    expect(result.game.result?.movesRemaining).toBe(3)
    expect(result.game.moves).toBe(0)
    expect(resolveBonus(bonusFixture('order', 3)).game).toEqual(result.game)
  })

  it('detonates existing specials even with zero moves', () => {
    const result = resolveBonus(bonusFixture('order', 0, true))
    expect(result.presentation.events.some(event => event.kind === 'special')).toBe(true)
    expect(result.game.status).toBe('won')
    expect(result.game.result?.movesRemaining).toBe(0)
  })

  it('creates and detonates stripes from unused moves in Light up', () => {
    const result = resolveBonus(bonusFixture('light-up', 4))
    const events = result.presentation.events
    const moves = events.filter(event => event.kind === 'sugarCrush' && event.phase === 'move')
    expect(moves).toHaveLength(4)
    expect(moves.map(event => event.moves)).toEqual([3, 2, 1, 0])
    expect(events.some(event => event.kind === 'conversion')).toBe(true)
    expect(events.some(event => event.kind === 'special')).toBe(true)
    expect(result.game.score).toBeGreaterThanOrEqual(12100)
    expect(result.game.result?.movesRemaining).toBe(4)
    expect(result.game.status).toBe('won')
  })
})

describe('Sugar Crush presentation', () => {
  it('plans the intro, countdown and post phase before the final win HUD', async () => {
    const { buildTurnRecording } = await import('../../src/domain/recording')
    const { buildPresentationPlan } = await import('../../src/presentation/plan')
    const game = bonusFixture('order', 2, true)
    const result = resolveBonus(game)
    const plan = buildPresentationPlan(buildTurnRecording(game, result))
    const bonus = plan.operations.filter(operation => operation.kind === 'sugarCrush')
    expect(bonus[0]?.event.phase).toBe('intro')
    expect(bonus.at(-1)?.event.phase).toBe('post')
    expect(bonus.filter(operation => operation.event.phase === 'move')).toHaveLength(2)
    for (let index = 1; index < bonus.length; index++) {
      const previous = bonus[index - 1]!
      expect(bonus[index]!.start).toBeGreaterThanOrEqual(previous.start + previous.duration)
    }
    const finalHud = [...plan.operations].reverse().find(operation => operation.kind === 'hud' && operation.event.status === 'won')
    expect(finalHud?.start).toBeGreaterThanOrEqual(bonus.at(-1)!.start + bonus.at(-1)!.duration)
  })
})
