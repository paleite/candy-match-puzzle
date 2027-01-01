import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import type { Game } from '../../src/domain/core'
import { legalCommands } from '../../src/domain/legal-commands'
import { createResolution } from '../../src/domain/resolution'
import { chooseMove } from '../../src/simulation/simulator'
import { swaps } from '../../src/solver/beam'
import { chooseRollout } from '../../src/solver/rollout'
import { createFixture, type Fixture } from './fixtures'

const DEADLOCK = [
  'R B G Y R B G Y',
  'B G Y R B G Y R',
  'G Y R B G Y R B',
  'Y R B G Y R B G',
  'R B G Y R B G Y',
  'B G Y R B G Y R',
  'G Y R B G Y R B',
  'Y R B G Y R B G',
] as const

function deadlockWith(overrides: Readonly<Record<string, string>>): string[] {
  const grid = DEADLOCK.map(row => row.split(' '))
  for (const [key, token] of Object.entries(overrides)) {
    const [rowText, columnText] = key.split(',')
    grid[Number(rowText)]![Number(columnText)] = token
  }
  return grid.map(row => row.join(' '))
}

function swapAt(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number) {
  return {
    first: { index: fixture.index(firstRow, firstColumn), id: fixture.idAt(firstRow, firstColumn) },
    second: { index: fixture.index(secondRow, secondColumn), id: fixture.idAt(secondRow, secondColumn) },
  }
}

function acceptedJelly(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number): number {
  const accepted = acceptCommand(createResolution(fixture.game), swapAt(fixture, firstRow, firstColumn, secondRow, secondColumn))
  return accepted.game.jelly.reduce((total, layers) => total + layers, 0)
}

describe('[reference-conformance] combination origins depend on swap direction', () => {
  it('anchors Striped + Striped cross at the second command cell', () => {
    const fixture = createFixture({ layout: deadlockWith({ '3,3': 'G:h', '3,4': 'Y:v' }) })
    for (const [firstRow, firstColumn, secondRow, secondColumn] of [[3, 3, 3, 4], [3, 4, 3, 3]] as const) {
      const command = swapAt(fixture, firstRow, firstColumn, secondRow, secondColumn)
      const accepted = acceptCommand(createResolution(fixture.game), command)
      const anchors = accepted.presentation.events.flatMap(event =>
        event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical') ? [event.anchor] : [],
      )
      const origins = accepted.presentation.events.flatMap(event =>
        event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical') ? [event.occupantId] : [],
      )
      expect(anchors).toEqual([command.second.index, command.second.index])
      expect(origins).toEqual([command.first.id, command.first.id])
    }
  })
})

describe('[characterization] directional greedy scoring on constructed boards', () => {
  it('prefers the Striped + Striped direction whose destination column clears jelly', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:h', '3,4': 'Y:v',
        '0,3': 'Y:jelly1', '2,3': 'B:jelly1', '4,3': 'Y:jelly1', '6,3': 'B:jelly1',
      }),
    })
    const forwardJelly = acceptedJelly(fixture, 3, 3, 3, 4)
    const reverseJelly = acceptedJelly(fixture, 3, 4, 3, 3)
    expect(reverseJelly).toBe(0)
    expect(forwardJelly).toBe(4)
    expect([...legalCommands(fixture.game)]).toHaveLength(2)
    expect(chooseMove(fixture.game)).toEqual(swapAt(fixture, 3, 4, 3, 3))
  })

  it('prefers the Wrapped + Wrapped direction whose 5x5 blast center clears jelly', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:w', '3,4': 'Y:w',
        '1,1': 'G:jelly1', '2,1': 'Y:jelly1', '3,1': 'R:jelly1', '4,1': 'B:jelly1', '5,1': 'G:jelly1',
      }),
    })
    const forwardJelly = acceptedJelly(fixture, 3, 3, 3, 4)
    const reverseJelly = acceptedJelly(fixture, 3, 4, 3, 3)
    expect(reverseJelly).toBe(0)
    expect(forwardJelly).toBe(5)
    expect([...legalCommands(fixture.game)]).toHaveLength(2)
    expect(chooseMove(fixture.game)).toEqual(swapAt(fixture, 3, 4, 3, 3))
  })

  it('prefers the Wrapped + Striped direction whose cleared columns include objective jelly', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:w', '3,4': 'Y:h',
        '0,2': 'G:jelly1', '1,2': 'Y:jelly1', '6,2': 'R:jelly1', '7,2': 'B:jelly1',
      }),
    })
    const forwardJelly = acceptedJelly(fixture, 3, 3, 3, 4)
    const reverseJelly = acceptedJelly(fixture, 3, 4, 3, 3)
    expect(reverseJelly).toBe(0)
    expect(forwardJelly).toBe(4)
    expect([...legalCommands(fixture.game)]).toHaveLength(2)
    expect(chooseMove(fixture.game)).toEqual(swapAt(fixture, 3, 4, 3, 3))
  })

  it('scores actual affected geometry when licorice truncates a stripe', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:h', '3,4': 'Y:v',
        '0,3': 'Y:jelly1', '7,3': 'G:jelly1',
        '2,4': 'G:l', '4,4': 'R:l',
      }),
    })
    const forwardJelly = acceptedJelly(fixture, 3, 3, 3, 4)
    const reverseJelly = acceptedJelly(fixture, 3, 4, 3, 3)
    expect(reverseJelly).toBe(0)
    expect(forwardJelly).toBe(2)
    expect([...legalCommands(fixture.game)]).toHaveLength(2)
    expect(chooseMove(fixture.game)).toEqual(swapAt(fixture, 3, 4, 3, 3))
  })

  it('breaks equal-score directional ties deterministically without left-special bias', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:f', '3,4': 'Y:b',
        '3,2': 'B:overlay1', '2,3': 'B:overlay1', '4,3': 'Y:overlay1',
        '2,4': 'G:overlay1', '4,4': 'R:overlay1', '3,5': 'R:overlay1',
      }),
    })
    expect([...legalCommands(fixture.game)]).toHaveLength(2)
    const first = chooseMove(fixture.game)
    const second = chooseMove(fixture.game)
    expect(first).toEqual(swapAt(fixture, 3, 3, 3, 4))
    expect(second).toEqual(first)
  })
})

describe('[architectural-invariant] solver consumers enumerate both directions', () => {
  it('beam swaps include both directional orderings of a special pair', () => {
    const fixture = createFixture({ layout: deadlockWith({ '3,3': 'G:h', '3,4': 'Y:v' }) })
    const enumerated = [...swaps(fixture.game)].map(([first, second]) => `${first}->${second}`)
    expect(enumerated).toEqual([
      `${fixture.index(3, 3)}->${fixture.index(3, 4)}`,
      `${fixture.index(3, 4)}->${fixture.index(3, 3)}`,
    ])
  })
  it('chooses the directionally better Striped + Striped swap from visible outcomes', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:h', '3,4': 'Y:v',
        '0,3': 'Y:jelly1', '2,3': 'B:jelly1', '4,3': 'Y:jelly1', '6,3': 'B:jelly1',
      }),
    })
    const board: Omit<Game, 'seed' | 'itemRng'> = fixture.game
    const swap = chooseRollout(board, { samples: 1, depth: 1 })
    expect(swap).toEqual([fixture.index(3, 4), fixture.index(3, 3)])
  })
})
