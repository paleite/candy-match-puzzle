import { describe, expect, it } from 'vitest'

import { applyDamage } from '../../src/domain/damage'
import { effectTargets, stripeCells } from '../../src/domain/effects'
import { executeEffects } from '../../src/domain/execute-effects'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { startWave, storeWave } from '../../src/domain/match-wave'
import { advanceResolution, createResolution } from '../../src/domain/resolution'
import { matchDamageEffect, specialCells } from '../../src/domain/special-effects'
import { groups } from '../../src/domain/specials'
import { ensureStabilityTick, insertTemporaryWrapped } from '../../src/domain/temporary-wrapped'
import { planTransport } from '../../src/domain/transport'
import { boardLayout, createFixture, digitGrid } from './fixtures'

function gridAt(row: number, column: number, value = '1'): string[] {
  return Array.from({ length: 8 }, (_rowIndex, currentRow) =>
    Array.from({ length: 8 }, (_columnIndex, currentColumn) => currentRow === row && currentColumn === column ? value : '0').join(''),
  )
}

describe('[characterization] P1 blocker layer damage interactions', () => {
  it('consumes overlay layers before removing the occupant while jelly takes direct hits', () => {
    const fixture = createFixture({
      layout: boardLayout(),
      level: { overlay: digitGrid(gridAt(3, 3, '2')), jelly: digitGrid(gridAt(3, 3, '2')) },
    })
    const index = fixture.index(3, 3)
    const originalId = fixture.idAt(3, 3)
    const first = applyDamage(fixture.game, [{ cells: [index] }])
    expect(first.game.overlay[index]).toBe(1)
    expect(first.game.jelly[index]).toBe(1)
    expect(first.game.board[index]?.id).toBe(originalId)
    const second = applyDamage(first.game, [{ cells: [index] }])
    expect(second.game.overlay[index]).toBe(0)
    expect(second.game.jelly[index]).toBe(0)
    expect(second.game.board[index]?.id).toBe(originalId)
    const third = applyDamage(second.game, [{ cells: [index] }])
    expect(third.game.board[index]).toBeNull()
  })

  it('decrements jelly for every direct hit and leaves adjacent jelly untouched', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,4': '.' }),
      level: { jelly: digitGrid(gridAt(3, 3, '2')) },
    })
    const index = fixture.index(3, 3)
    const first = applyDamage(fixture.game, [{ cells: [index] }])
    expect(first.game.jelly[index]).toBe(1)
    const second = applyDamage(first.game, [{ cells: [index] }])
    expect(second.game.jelly[index]).toBe(0)

    const adjacentFixture = createFixture({
      layout: boardLayout({ '3,4': 'G' }),
      level: { jelly: digitGrid(gridAt(3, 3)) },
    })
    const matched = [adjacentFixture.index(3, 4), adjacentFixture.index(3, 5), adjacentFixture.index(3, 6)]
    const effect = matchDamageEffect(adjacentFixture.game, matched)
    const blast = applyDamage(adjacentFixture.game, [effect])
    expect(adjacentFixture.game.jelly[adjacentFixture.index(3, 3)]).toBe(1)
    expect(blast.game.jelly[adjacentFixture.index(3, 3)]).toBe(1)
  })

  it('hits multilayer frosting once for a match adjacent from multiple directions', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,2': 'G', '2,3': 'G', '4,3': 'G', '3,3': '.' }),
      level: { frosting: digitGrid(gridAt(3, 3, '2')) },
    })
    const center = fixture.index(3, 3)
    const matched = [fixture.index(3, 2), fixture.index(2, 3), fixture.index(4, 3)]
    const effect = matchDamageEffect(fixture.game, matched)
    expect(effect.adjacent?.filter(index => index === center)).toHaveLength(1)
    const result = applyDamage(fixture.game, [effect])
    expect(result.game.frosting[center]).toBe(1)
  })

  it('applies damage from multiple independent match groups in one wave without universal deduplication', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '2,2': 'R', '2,3': 'R', '2,4': 'R',
        '3,4': 'B', '4,4': 'B', '5,4': 'B', '6,4': 'G',
      }),
      level: { frosting: digitGrid(gridAt(3, 3, '2')) },
    })
    const result = resolveMatches(createResolution(fixture.game))
    expect(result.game.frosting[fixture.index(3, 3)]).toBe(0)
  })

  it('applies repeated effects separately to blocker layers', () => {
    const fixture = createFixture({
      layout: boardLayout(),
      level: { overlay: digitGrid(gridAt(3, 3, '2')), jelly: digitGrid(gridAt(3, 3, '2')) },
    })
    const index = fixture.index(3, 3)
    const result = applyDamage(fixture.game, [{ cells: [index] }, { cells: [index] }])
    expect(result.game.overlay[index]).toBe(0)
    expect(result.game.jelly[index]).toBe(0)
    expect(result.game.board[index]).not.toBeNull()
  })

  it('runs both Wrapped pulses against blocker layers', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,3': 'P:w', '3,4': '.' }),
      level: { jelly: digitGrid(gridAt(3, 4, '2')) },
    })
    const started = startWave(fixture.resolution, 'command')
    const first = executeEffects(fixture.game, [{ cells: [fixture.index(3, 3)] }], started.wave)
    const jelly = fixture.index(3, 4)
    expect(first.game.jelly[jelly]).toBe(1)
    let state = storeWave({ ...started.state, game: first.game }, first.wave)
    state = insertTemporaryWrapped(state, first.temporaryWrapped)
    state = ensureStabilityTick(state, 0)
    const second = advanceResolution(state, 10, gameplayRules)
    expect(second.game.jelly[jelly]).toBe(0)
  })
})

describe('[reference-conformance] P1 licorice behavior', () => {
  it('is not matched as a color candy', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B:l' }),
    })
    expect(groups(fixture.game.board, 8)).toEqual([])
  })

  it('stops a stripe at licorice and does not damage cells beyond it', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,1': 'B:h', '3,4': 'B:l' }),
    })
    const stripe = stripeCells(fixture.game.board, 8, fixture.index(3, 1), 'horizontal')
    const licorice = fixture.index(3, 4)
    const beyond = fixture.index(3, 5)
    expect(stripe).toContain(licorice)
    expect(stripe).not.toContain(beyond)
    const started = startWave(fixture.resolution, 'command')
    const result = executeEffects(fixture.game, [{ cells: [fixture.index(3, 1)] }], started.wave)
    expect(result.game.board[licorice]).toBeNull()
    expect(result.game.board[beyond]).not.toBeNull()
  })

  it('is cleared by an adjacent match without being a direct match cell', () => {
    const fixture = createFixture({
      layout: boardLayout({ '2,2': 'B:l', '3,1': 'G', '3,2': 'G', '3,3': 'G' }),
    })
    const result = resolveMatches(createResolution(fixture.game))
    expect(result.game.board[fixture.index(2, 2)]).toBeNull()
  })

  it('drops by transport as a stable occupant identity', () => {
    const fixture = createFixture({
      layout: boardLayout({ '2,3': 'B:l', '3,3': '.' }),
    })
    const licoriceId = fixture.idAt(2, 3)
    expect(planTransport(fixture.game, new Set())).toEqual([
      { occupantId: licoriceId, source: fixture.index(2, 3), destination: fixture.index(3, 3) },
    ])
  })

  it('is excluded from Color Bomb color targets', () => {
    const fixture = createFixture({
      layout: boardLayout({ '1,1': 'B:b', '1,2': 'B:l', '1,3': 'B' }),
    })
    const cells = specialCells(fixture.game, fixture.index(1, 1), 'bomb', 'blue')
    expect(cells).not.toContain(fixture.index(1, 2))
    expect(cells).toContain(fixture.index(1, 3))
  })

  it('deduplicates direct cells inside an effect while keeping adjacent cells separate', () => {
    const targets = effectTargets({ cells: [1, 1, 2], adjacent: [1, 3, 3] }, 8)
    expect(targets.cells).toEqual([1, 2])
    expect(targets.adjacent).toEqual([3])
  })
})
