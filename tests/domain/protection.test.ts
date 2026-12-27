import { describe, expect, it } from 'vitest'

import { resolveWrappedEffect } from '../../src/domain/delayed-effects'
import { executeEffects } from '../../src/domain/execute-effects'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { startWave } from '../../src/domain/match-wave'
import { advanceResolution, createResolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, withEvents } from './fixtures'

describe('[characterization] P1 effect execution and protection', () => {
  it('preserves a newly created special at a cell hit by another group in the same wave', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'B', '1,1': 'B', '1,2': 'B', '1,3': 'B',
        '2,2': 'R:w', '2,3': 'R', '2,4': 'R',
      }),
    })
    const anchor = fixture.index(1, 2)
    const result = resolveMatches(fixture.resolution, { preferredAnchors: [anchor] })
    expect(result.game.board[anchor]?.special).toBe('vertical')
  })

  it('preserves a newly created special hit by a delayed effect from the same wave', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'B', '1,1': 'B', '1,2': 'B', '1,3': 'B',
        '2,2': 'R:w', '2,3': 'R', '2,4': 'R',
      }),
    })
    const anchor = fixture.index(1, 2)
    const wrappedId = fixture.idAt(2, 2)
    const resolved = resolveMatches(fixture.resolution, { preferredAnchors: [anchor] })
    const delayed = resolveWrappedEffect(resolved, wrappedId, 1)
    expect(delayed.game.board[anchor]?.special).toBe('vertical')
  })

  it('does not protect an existing special from an independent subsequent wave', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B:v', '3,4': 'G' }),
    })
    const result = resolveMatches(createResolution(fixture.game))
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'vertical' && event.anchor === fixture.index(3, 3))).toBe(true)
  })

  it('activates an existing special once when hit by multiple simultaneous effects', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:w' }) })
    const started = startWave(fixture.resolution, 'command')
    const cell = fixture.index(3, 3)
    const result = executeEffects(fixture.game, [{ cells: [cell, cell + 1] }, { cells: [cell, cell - 1] }], started.wave)
    expect(result.presentation.filter(event => event.kind === 'special' && event.special === 'wrapped')).toHaveLength(1)
    expect(result.delayed).toHaveLength(1)
    expect(result.game.board[cell]?.armed).toBe(true)
  })

  it('keeps multiple delayed wrapped effects in one wave distinct and once each', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'G', '1,1': 'G:w', '1,2': 'G',
        '4,5': 'Y', '4,6': 'Y:w', '4,7': 'Y',
      }),
    })
    const firstId = fixture.idAt(1, 1)
    const secondId = fixture.idAt(4, 6)
    const resolved = resolveMatches(createResolution(fixture.game))
    const effects = resolved.queue.pending.filter(event => event.payload.kind === 'effect')
    expect(effects).toHaveLength(2)
    expect(effects[0]!.payload.kind === 'effect' && effects[1]!.payload.kind === 'effect' ? [effects[0]!.payload.waveId, effects[1]!.payload.waveId] : []).toEqual([
      resolved.wave.activeId,
      resolved.wave.activeId,
    ])
    const afterFirst = resolveWrappedEffect(resolved, firstId, 1)
    const afterSecond = resolveWrappedEffect(afterFirst, secondId, 1)
    expect(afterSecond.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped')).toHaveLength(4)
  })

  it('activates a special that moves into a match through gravity', () => {
    const fixture = createFixture({
      layout: boardLayout({ '0,3': 'B:v', '1,2': 'B', '1,3': '.', '1,4': 'B' }),
    })
    const state = withEvents(fixture.resolution, { tick: 0, phase: 'transport', payload: { kind: 'transport' } })
    const result = advanceResolution(state, 2, gameplayRules)
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'vertical' && event.anchor === fixture.index(1, 3))).toBe(true)
  })

  it('replaces the original anchor occupant identity when creating a special', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }),
    })
    const anchor = fixture.index(3, 3)
    const originalId = fixture.idAt(3, 3)
    const result = resolveMatches(fixture.resolution, { preferredAnchors: [anchor] })
    expect(result.game.board[anchor]?.special).toBe('vertical')
    expect(result.game.board[anchor]?.id).not.toBe(originalId)
    expect(result.game.board.some(occupant => occupant?.id === originalId)).toBe(false)
  })
})
