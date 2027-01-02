import { validateCommand } from '../../src/domain/interaction'
import { resolveBoosterTurn, resolveSwapTurn, type TurnRecording } from '../../src/domain/recording'
import { boardLayout, createFixture, type Fixture } from '../../tests/domain/fixtures'
import type { FixtureName } from './contract'

const inventory = { hammer: 1, shuffle: 1, extraMoves: 1 } as const

const FLASH_A_ROWS = [
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
  'BGBPRYBGO',
  'OBRBBGOPR',
  'RYBGOPRYB',
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
]

const FLASH_B_ROWS = [
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
  'BGOBRYBGO',
  'OBBRBGOPR',
  'RYBGOPRYB',
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
]

type Cell = readonly [x: number, y: number]

function flashLayout(rows: readonly string[], wrapped: readonly Cell[], overrides: Readonly<Record<string, string>> = {}): string[] {
  const wrappedSet = new Set(wrapped.map(([x, y]) => `${x},${y}`))
  return rows.slice(0, 8).map((row, y) =>
    [...row.slice(0, 8)].map((char, x) => `${overrides[`${x},${y}`] ?? char}${wrappedSet.has(`${x},${y}`) ? ':w' : ''}`).join(' '),
  )
}

function swapRecording(fixture: Fixture, from: Cell, to: Cell): TurnRecording {
  const first = { index: fixture.index(from[1], from[0]), id: fixture.idAt(from[1], from[0]) }
  const second = { index: fixture.index(to[1], to[0]), id: fixture.idAt(to[1], to[0]) }
  const command = { first, second }
  if (!validateCommand(fixture.game, new Set(), command, fixture.level.topology.columns, fixture.level.topology.rows)) throw new Error(`Fixture swap ${from.join(',')} -> ${to.join(',')} is not legal`)
  return resolveSwapTurn(fixture.game, command).recording
}

function horizontalFixture(): Fixture {
  return createFixture({
    layout: boardLayout({ '3,1': 'P', '3,2': 'P:h', '3,3': 'G', '2,3': 'P' }),
    seed: 11,
  })
}

function verticalFixture(): Fixture {
  return createFixture({
    layout: boardLayout({ '1,3': 'P', '2,3': 'P:v', '3,3': 'G', '3,2': 'P' }),
    seed: 13,
  })
}

const fixtures = new Map<FixtureName, Fixture>()
fixtures.set('horizontal', horizontalFixture())
fixtures.set('vertical', verticalFixture())
fixtures.set('bombStripe', createFixture({ layout: boardLayout({ '0,0': 'P:b', '0,1': 'P:h', '3,3': 'P' }), seed: 17 }))
fixtures.set('wrapped12345', createFixture({ layout: flashLayout(FLASH_A_ROWS, [[3, 4]]), seed: 12345 }))
fixtures.set('wrapped2', createFixture({ layout: flashLayout(FLASH_B_ROWS, [[3, 3]]), seed: 2 }))
fixtures.set('wrapped3', createFixture({ layout: flashLayout(FLASH_B_ROWS, [[3, 3]], { '2,2': 'R' }), seed: 3 }))
fixtures.set('fish', createFixture({ layout: boardLayout({ '2,3': 'B', '3,3': 'P:f', '4,3': 'B' }), seed: 19 }))
fixtures.set('hammer', createFixture({ layout: boardLayout(), seed: 23 }))
fixtures.set('shuffle', createFixture({ layout: boardLayout(), seed: 29 }))
fixtures.set('extraMoves', createFixture({ layout: boardLayout(), seed: 31 }))
fixtures.set('terminal', createFixture({ layout: boardLayout({ '3,1': 'P', '3,2': 'P:h', '3,3': 'G', '2,3': 'P' }), seed: 37, level: { moves: 1 } }))
fixtures.set('independent', createFixture({ layout: boardLayout({ '3,2': 'P', '3,3': 'R', '3,4': 'P', '4,2': 'R', '4,3': 'P', '4,4': 'R' }), seed: 41 }))
fixtures.set('invalidSwap', createFixture({ layout: boardLayout(), seed: 43 }))

function resolveFixture(name: FixtureName): TurnRecording {
  const fixture = fixtures.get(name)
  if (!fixture) throw new Error(`Unknown fixture ${name}`)
  switch (name) {
    case 'horizontal':
    case 'terminal':
      return swapRecording(fixture, [3, 3], [3, 2])
    case 'vertical':
      return swapRecording(fixture, [3, 3], [2, 3])
    case 'bombStripe':
      return swapRecording(fixture, [0, 0], [1, 0])
    case 'wrapped12345':
      return swapRecording(fixture, [2, 3], [2, 4])
    case 'wrapped2':
    case 'wrapped3':
      return swapRecording(fixture, [3, 3], [3, 4])
    case 'fish':
      return swapRecording(fixture, [3, 3], [4, 3])
    case 'independent':
      return swapRecording(fixture, [3, 3], [3, 4])
    case 'invalidSwap':
      return swapRecording(fixture, [0, 0], [1, 0])
    case 'hammer': {
      const target = { index: fixture.index(0, 0), id: fixture.idAt(0, 0) }
      const result = resolveBoosterTurn(fixture.game, { booster: 'hammer', target }, inventory)
      if (!result.accepted) throw new Error('Expected hammer acceptance')
      return result.recording
    }
    case 'shuffle': {
      const result = resolveBoosterTurn(fixture.game, { booster: 'shuffle' }, inventory)
      if (!result.accepted) throw new Error('Expected shuffle acceptance')
      return result.recording
    }
    case 'extraMoves': {
      const result = resolveBoosterTurn(fixture.game, { booster: 'extraMoves' }, inventory)
      if (!result.accepted) throw new Error('Expected extra moves acceptance')
      return result.recording
    }
  }
}

export const fixtureRecordings: Readonly<Record<FixtureName, () => TurnRecording>> = {
  horizontal: () => resolveFixture('horizontal'),
  vertical: () => resolveFixture('vertical'),
  bombStripe: () => resolveFixture('bombStripe'),
  wrapped12345: () => resolveFixture('wrapped12345'),
  wrapped2: () => resolveFixture('wrapped2'),
  wrapped3: () => resolveFixture('wrapped3'),
  fish: () => resolveFixture('fish'),
  hammer: () => resolveFixture('hammer'),
  shuffle: () => resolveFixture('shuffle'),
  extraMoves: () => resolveFixture('extraMoves'),
  terminal: () => resolveFixture('terminal'),
  independent: () => resolveFixture('independent'),
  invalidSwap: () => resolveFixture('invalidSwap'),
}

export { fixtures,resolveFixture, swapRecording }
