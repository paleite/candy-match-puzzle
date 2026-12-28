import { describe, expect, it } from 'vitest'

import { drainResolution } from '../../src/domain/drain-resolution'
import { executeEffects } from '../../src/domain/execute-effects'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { startWave } from '../../src/domain/match-wave'
import { advanceResolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, withEvents } from './fixtures'

describe('[reference-conformance] destruction/creation ordering and wrapped lifecycle', () => {
  it('inserts a newly created special after the first blast target snapshot so it survives', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,0': 'B', '3,1': 'B', '3,2': 'B:w', '3,3': 'B', '3,4': 'G',
      }),
    })
    const result = resolveMatches(fixture.resolution)
    const creation = result.presentation.events.find(event => event.kind === 'creation')
    expect(creation?.kind).toBe('creation')
    if (!creation) return
    expect(creation.special).toBe('vertical')
    expect(result.game.board[creation.anchor]).toMatchObject({ id: creation.occupantId, special: 'vertical' })
    expect(result.game.board[fixture.index(3, 2)]).toMatchObject({ temporary: { kind: 'wrapped', countdown: 5 } })
    expect(result.queue.pending.some(event => event.payload.kind === 'stability')).toBe(true)
  })

  it('does not create a blanket protection for an existing special hit in the same wave', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B:v', '3,4': 'B' }),
    })
    const result = resolveMatches(fixture.resolution)
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'vertical' && event.anchor === fixture.index(3, 3))).toBe(true)
  })

  it('keeps a pending temporary wrapped intact when an independent ordinary blast hits its cell', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:temp' }) })
    const cell = fixture.index(3, 3)
    const occupantId = fixture.idAt(3, 3)
    const started = startWave(fixture.resolution, 'command')
    const result = executeEffects(fixture.game, [{ cells: [cell] }], started.wave)
    expect(result.game.board[cell]).toMatchObject({ id: occupantId, temporary: { kind: 'wrapped', countdown: 5 } })
    expect(result.removedIds.has(occupantId)).toBe(false)
    expect(result.temporaryWrapped).toHaveLength(0)
  })

  it('activates an existing wrapped special once when hit by multiple simultaneous effects', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:w' }) })
    const started = startWave(fixture.resolution, 'command')
    const cell = fixture.index(3, 3)
    const result = executeEffects(fixture.game, [{ cells: [cell, cell + 1] }, { cells: [cell, cell - 1] }], started.wave)
    expect(result.presentation.filter(event => event.kind === 'special' && event.special === 'wrapped')).toHaveLength(1)
    expect(result.temporaryWrapped).toHaveLength(1)
    expect(result.temporaryWrapped[0]).toMatchObject({ index: cell, color: 'purple', radius: 1 })
    expect(result.game.board[cell]).toBeNull()
  })

  it('runs independent pending wrapped explosions exactly once each', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'G', '1,1': 'G:w', '1,2': 'G',
        '5,5': 'Y', '5,6': 'Y:w', '5,7': 'Y',
      }),
    })
    const resolved = resolveMatches(fixture.resolution)
    expect(resolved.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'first')).toHaveLength(2)
    expect(resolved.game.board.filter(occupant => occupant?.temporary?.kind === 'wrapped')).toHaveLength(2)
    const final = drainResolution(resolved, gameplayRules)
    expect(final.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'first')).toHaveLength(2)
    expect(final.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')).toHaveLength(2)
    expect(final.game.board.some(occupant => occupant?.temporary?.kind === 'wrapped')).toBe(false)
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
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'G' }),
    })
    const originalIds = new Set(fixture.game.board.flatMap(occupant => occupant ? [occupant.id] : []))
    const result = resolveMatches(fixture.resolution)
    const creation = result.presentation.events.find(event => event.kind === 'creation')
    expect(creation?.kind).toBe('creation')
    if (!creation) return
    expect(originalIds.has(result.game.board[creation.anchor]!.id)).toBe(false)
    expect(result.game.board[creation.anchor]?.id).toBe(creation.occupantId)
    expect(result.game.board[creation.anchor]?.special).toBeDefined()
  })
})
