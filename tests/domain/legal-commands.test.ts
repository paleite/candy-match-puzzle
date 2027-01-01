import { describe, expect, it } from 'vitest'

import type { Game } from '../../src/domain/core'
import { findHint } from '../../src/domain/hint'
import { type SwapCommand, validateCommand } from '../../src/domain/interaction'
import { compareCommands, findLegalCommand, hasLegalCommand, legalCommands } from '../../src/domain/legal-commands'
import { boardLayout, createFixture, type Fixture } from './fixtures'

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

/** Independent reference over every adjacent ordered pair, right/down canonical scan. */
function bruteForceCommands(game: Game, inFlight: ReadonlySet<number> = new Set()): SwapCommand[] {
  const commands: SwapCommand[] = []
  for (let index = 0; index < game.board.length; index++) {
    const first = game.board[index]
    if (!first) continue
    const column = index % 8
    const neighbors = [column + 1 < 8 ? index + 1 : -1, index + 8 < game.board.length ? index + 8 : -1]
    for (const neighbor of neighbors) {
      if (neighbor < 0) continue
      const second = game.board[neighbor]
      if (!second) continue
      const canonical: SwapCommand = { first: { index, id: first.id }, second: { index: neighbor, id: second.id } }
      const reverse: SwapCommand = { first: { index: neighbor, id: second.id }, second: { index, id: first.id } }
      for (const command of [canonical, reverse]) {
        if (validateCommand(game, inFlight, command, 8)) commands.push(command)
      }
    }
  }
  return commands
}

function commandKey(command: SwapCommand): string {
  return `${command.first.index}:${command.first.id}>${command.second.index}:${command.second.id}`
}

function fixtureId(fixture: Fixture, row: number, column: number): number {
  return fixture.idAt(row, column)
}

const FIXTURES: readonly [string, Fixture][] = [
  ['deadlock', createFixture({ layout: [...DEADLOCK] })],
  ['fish activation', createFixture({ layout: deadlockWith({ '3,0': 'P:f' }) })],
  ['striped pair', createFixture({ layout: deadlockWith({ '3,3': 'G:h', '3,4': 'Y:v' }) })],
  ['fish and bomb pair', createFixture({
    layout: deadlockWith({
      '3,3': 'G:f', '3,4': 'Y:b',
      '3,2': 'B:overlay1', '2,3': 'B:overlay1', '4,3': 'Y:overlay1',
      '2,4': 'G:overlay1', '4,4': 'R:overlay1', '3,5': 'R:overlay1',
    }),
  })],
  ['licorice match swap', createFixture({
    layout: boardLayout({ '3,1': 'G', '3,2': 'G', '3,3': 'B:l', '3,4': 'G' }),
  })],
]

describe('[architectural-invariant] shared legal command enumeration', () => {
  for (const [name, fixture] of FIXTURES) {
    it(`matches validateCommand for every adjacent ordering on ${name}`, () => {
      const expected = bruteForceCommands(fixture.game)
      const commands = [...legalCommands(fixture.game)]
      expect(commands.map(commandKey)).toEqual(expected.map(commandKey))
      for (const command of commands) {
        expect(command.first.id).toBe(fixture.game.board[command.first.index]?.id)
        expect(command.second.id).toBe(fixture.game.board[command.second.index]?.id)
        expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
      }
      expect(hasLegalCommand(fixture.game)).toBe(expected.length > 0)
      if (expected.length) {
        const first = expected[0]!
        expect(findLegalCommand(fixture.game)).toEqual(first)
        expect(findHint(fixture.game)).toEqual([first.first.index, first.second.index])
      } else {
        expect(findLegalCommand(fixture.game)).toBeUndefined()
        expect(findHint(fixture.game)).toBeNull()
      }
    })
  }

  it('enumerates both directions for a legal adjacent pair in deterministic order', () => {
    const fixture = createFixture({ layout: deadlockWith({ '3,3': 'G:h', '3,4': 'Y:v' }) })
    const commands = [...legalCommands(fixture.game)]
    const forward: SwapCommand = {
      first: { index: fixture.index(3, 3), id: fixtureId(fixture, 3, 3) },
      second: { index: fixture.index(3, 4), id: fixtureId(fixture, 3, 4) },
    }
    const reverse: SwapCommand = {
      first: { index: fixture.index(3, 4), id: fixtureId(fixture, 3, 4) },
      second: { index: fixture.index(3, 3), id: fixtureId(fixture, 3, 3) },
    }
    expect(commands).toEqual([forward, reverse])
    expect(compareCommands(forward, reverse)).toBeLessThan(0)
    expect(compareCommands(reverse, forward)).toBeGreaterThan(0)
    expect(compareCommands(forward, forward)).toBe(0)
  })

  it('respects in-flight occupant identities for existence and enumeration', () => {
    const fixture = createFixture({ layout: deadlockWith({ '3,0': 'P:f' }) })
    const fishId = fixtureId(fixture, 3, 0)
    const expected = bruteForceCommands(fixture.game, new Set([fishId]))
    expect([...legalCommands(fixture.game, new Set([fishId]))].map(commandKey)).toEqual(expected.map(commandKey))
    expect(hasLegalCommand(fixture.game, new Set([fishId]))).toBe(expected.length > 0)
    expect(hasLegalCommand(fixture.game)).toBe(true)
  })

  it('rejects non-playing and out-of-moves boards', () => {
    const fixture = createFixture({ layout: deadlockWith({ '3,0': 'P:f' }) })
    for (const game of [
      { ...fixture.game, moves: 0 },
      { ...fixture.game, status: 'won' as const },
      { ...fixture.game, status: 'failed' as const },
    ]) {
      expect([...legalCommands(game)]).toEqual([])
      expect(findLegalCommand(game)).toBeUndefined()
      expect(hasLegalCommand(game)).toBe(false)
      expect(findHint(game)).toBeNull()
    }
  })
})
