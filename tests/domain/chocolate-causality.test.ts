import { describe, expect, it } from 'vitest'

import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { boardLayout, createFixture, flagGrid, withPendingArrival } from './fixtures'

function chocolateGrid(): boolean[] {
  return flagGrid(Array.from({ length: 8 }, (_rowIndex, row) =>
    Array.from({ length: 8 }, (_columnIndex, column) => row === 3 && column === 4 ? '1' : '0').join(''),
  ))
}

describe('[characterization] P2 chocolate causality', () => {
  it('completes a chocolate command when only unrelated candy movement remains', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,3': '.', '3,4': '.' }),
      level: { chocolate: chocolateGrid() },
    })
    const state = {
      ...fixture.resolution,
      moving: new Set([fixture.idAt(1, 1)]),
      chocolateCommands: [false],
      cellCauses: new Map([[fixture.index(3, 3), [0]]]),
    }
    const completed = gameplayRules.complete(state)
    expect(completed.chocolateCommands).toEqual([null])
    expect(completed.game.chocolate.filter(Boolean)).toHaveLength(2)
  })

  it('still waits when a pending arrival carries the command cause', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,3': '.', '3,4': '.' }),
      level: { chocolate: chocolateGrid() },
    })
    const movingId = fixture.idAt(1, 1)
    const base = {
      ...fixture.resolution,
      chocolateCommands: [false],
      cellCauses: new Map([[fixture.index(3, 3), [0]]]),
    }
    const state = withPendingArrival(base, movingId, fixture.index(3, 3), 1)
    const completed = gameplayRules.complete(state)
    expect(completed.chocolateCommands).toEqual([false])
    expect(completed.game.chocolate.filter(Boolean)).toHaveLength(1)
  })

  it('completes one command while a pending arrival carrying another command cause remains', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,3': '.', '3,4': '.' }),
      level: { chocolate: chocolateGrid() },
    })
    const movingId = fixture.idAt(1, 1)
    const base = {
      ...fixture.resolution,
      chocolateCommands: [false, false],
      cellCauses: new Map([
        [fixture.index(3, 3), [0]],
        [0, [1]],
      ]),
    }
    const state = withPendingArrival(base, movingId, 0, 1)
    const completed = gameplayRules.complete(state)
    expect(completed.chocolateCommands).toEqual([null, false])
    expect(completed.game.chocolate.filter(Boolean)).toHaveLength(2)
  })

  it('waits while a temporary wrapped occupant carries the command cause', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,3': '.', '3,4': '.' }),
      level: { chocolate: chocolateGrid() },
    })
    const board = [...fixture.game.board]
    const source = board[1]!
    board[1] = { id: source.id, color: source.color, temporary: { kind: 'wrapped', countdown: 5, radius: 1, sourceId: source.id, createdTick: 0, causes: [0] } }
    const state = {
      ...fixture.resolution,
      game: { ...fixture.game, board },
      chocolateCommands: [false],
    }
    const completed = gameplayRules.complete(state)
    expect(completed.chocolateCommands).toEqual([false])
    expect(completed.game.chocolate.filter(Boolean)).toHaveLength(1)
  })

  it('keeps a command pending while its match is deferred behind a transport arrival', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': '.',
      }),
      level: { chocolate: chocolateGrid() },
    })
    const mover = fixture.idAt(3, 3)
    const patternCells = [fixture.index(3, 0), fixture.index(3, 1), fixture.index(3, 2)]
    const state = withPendingArrival(
      { ...fixture.resolution, chocolateCommands: [false], cellCauses: new Map(patternCells.map(index => [index, [0]])) },
      mover,
      fixture.index(3, 3),
      1,
    )
    const deferred = resolveMatches(state)
    expect(deferred.queue.pending.some(event => event.payload.kind === 'match')).toBe(true)
    const completed = gameplayRules.complete(deferred)
    expect(completed.chocolateCommands).toEqual([false])
    expect(completed.game.chocolate.filter(Boolean)).toHaveLength(1)
  })

  it('does not spread chocolate for a command that already destroyed chocolate', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,3': '.', '3,4': '.' }),
      level: { chocolate: chocolateGrid() },
    })
    const state = {
      ...fixture.resolution,
      chocolateCommands: [true],
    }
    const completed = gameplayRules.complete(state)
    expect(completed.chocolateCommands).toEqual([null])
    expect(completed.game.chocolate.filter(Boolean)).toHaveLength(1)
  })
})
