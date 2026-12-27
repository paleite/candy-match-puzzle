import { describe, expect, it } from 'vitest'

import { spawnDispensers } from '../../src/domain/spawn'
import { canReceiveCandy, planTransport } from '../../src/domain/transport'
import { boardLayout, createFixture, digitGrid, flagGrid, makeTopology } from './fixtures'

function gridAt(row: number, column: number, value = '1'): string[] {
  return Array.from({ length: 8 }, (_rowIndex, currentRow) =>
    Array.from({ length: 8 }, (_columnIndex, currentColumn) => currentRow === row && currentColumn === column ? value : '0').join(''),
  )
}

function playable(...indices: number[]): boolean[] {
  const cells = Array<boolean>(64).fill(false)
  for (const index of indices) cells[index] = true
  return cells
}

describe('[characterization] P1 transport destination and source contract', () => {
  it('allows an overlay cell as an empty destination but not as a source', () => {
    const topology = makeTopology({
      playable: playable(9, 17),
      dispensers: [9],
      edges: [{ source: 9, destination: 17, kind: 'vertical' }],
    })
    const destinationFixture = createFixture({
      layout: boardLayout({ '1,1': 'R', '2,1': '.' }),
      level: {
        topology,
        overlay: digitGrid(gridAt(2, 1)),
        jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
        licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
      },
    })
    expect(canReceiveCandy(destinationFixture.game, 17)).toBe(true)
    expect(planTransport(destinationFixture.game, new Set())).toEqual([{ occupantId: destinationFixture.idAt(1, 1), source: 9, destination: 17 }])

    const sourceFixture = createFixture({
      layout: boardLayout({ '1,1': 'R:overlay1', '2,1': '.' }),
      level: {
        topology,
        jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
        licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
      },
    })
    expect(planTransport(sourceFixture.game, new Set())).toEqual([])
  })

  it('rejects blocked, occupied and unplayable destinations', () => {
    const topology = makeTopology({ playable: playable(9, 17), dispensers: [9], edges: [{ source: 9, destination: 17, kind: 'vertical' }] })
    const baseLevel = {
      topology,
      jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
      overlay: digitGrid(Array.from({ length: 8 }, () => '00000000')),
      chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
      licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
    }
    const blocked = createFixture({
      layout: boardLayout({ '1,1': 'R', '2,1': '.' }),
      level: { ...baseLevel, frosting: digitGrid(gridAt(2, 1)) },
    })
    expect(canReceiveCandy(blocked.game, 17)).toBe(false)
    const occupied = createFixture({
      layout: boardLayout({ '1,1': 'R', '2,1': 'B' }),
      level: { ...baseLevel, frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')) },
    })
    expect(canReceiveCandy(occupied.game, 17)).toBe(false)
    expect(canReceiveCandy(occupied.game, 3)).toBe(false)
  })

  it('allows dynamic diagonal fallback into an empty overlay destination', () => {
    const topology = makeTopology({
      playable: playable(9, 10, 11, 17, 18),
      dispensers: [9, 11],
      edges: [
        { source: 9, destination: 17, kind: 'vertical' },
        { source: 11, destination: 10, kind: 'diagonal' },
        { source: 10, destination: 18, kind: 'vertical' },
      ],
    })
    const fixture = createFixture({
      layout: boardLayout({ '1,1': 'R', '1,2': '.', '1,3': '.', '2,1': '.', '2,2': '.' }),
      level: {
        topology,
        overlay: digitGrid(gridAt(2, 2)),
        frosting: digitGrid(gridAt(2, 1)),
        jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
        licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
      },
    })
    expect(canReceiveCandy(fixture.game, 18)).toBe(true)
    expect(planTransport(fixture.game, new Set())).toEqual([{ occupantId: fixture.idAt(1, 1), source: 9, destination: 18 }])
  })

  it('applies vertical-supply priority to explicit diagonal edges', () => {
    const topology = makeTopology({
      playable: playable(9, 10, 18),
      dispensers: [9, 10],
      edges: [{ source: 9, destination: 18, kind: 'diagonal' }],
    })
    const fixture = createFixture({
      layout: boardLayout({ '1,1': 'R', '1,2': 'B', '2,2': '.' }),
      level: { topology },
    })
    expect(planTransport(fixture.game, new Set())).toEqual([])
  })

  it('treats an occupied overlay cell as blocking vertical supply', () => {
    const topology = makeTopology({
      playable: playable(9, 10, 18),
      dispensers: [9, 10],
      edges: [{ source: 10, destination: 18, kind: 'vertical' }],
    })
    const fixture = createFixture({
      layout: boardLayout({ '1,1': 'R', '1,2': 'B:overlay1', '2,2': '.' }),
      level: { topology },
    })
    expect(planTransport(fixture.game, new Set())).toEqual([{ occupantId: fixture.idAt(1, 1), source: 9, destination: 18 }])
  })

  it('spawns at an empty overlay dispenser and skips a frosted dispenser', () => {
    const topology = makeTopology({ playable: playable(17), dispensers: [17], edges: [] })
    const emptyLayout = Array.from({ length: 8 }, () => '. . . . . . . .')
    const overlayFixture = createFixture({
      layout: emptyLayout,
      level: {
        topology,
        overlay: digitGrid(gridAt(2, 1)),
        jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
        licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
      },
    })
    const spawned = spawnDispensers(overlayFixture.resolution)
    expect(spawned.game.board[17]).not.toBeNull()

    const frostedFixture = createFixture({
      layout: emptyLayout,
      level: {
        topology,
        jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
        frosting: digitGrid(gridAt(2, 1)),
        chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
        licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
      },
    })
    const blocked = spawnDispensers(frostedFixture.resolution)
    expect(blocked.game.board[17]).toBeNull()
  })
})
