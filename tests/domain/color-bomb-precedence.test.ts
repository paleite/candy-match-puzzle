import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import { type SwapCommand,validateCommand } from '../../src/domain/interaction'
import { resolveSwapTurn } from '../../src/domain/recording'
import { createResolution, type Resolution } from '../../src/domain/resolution'
import { groups, type Special } from '../../src/domain/specials'
import { buildPresentationPlan, type PlanOperation } from '../../src/presentation/plan'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { createFixture, type Fixture } from './fixtures'
import { operationFor } from './presentation-helpers'

type Cell = readonly [row: number, column: number]

type LineScenario = Readonly<{
  name: string
  matchedCount: 0 | 3 | 4 | 5
  bomb: Cell
  partner: Cell
  lineBlues: readonly Cell[]
  expectedSpecial?: Special
}>

const BASE_COLORS = ['R', 'G', 'Y', 'P', 'O'] as const
const EXTRAS: readonly Cell[] = [[0, 0], [7, 7]]

const SCENARIOS: readonly LineScenario[] = [
  { name: 'h5_up', matchedCount: 5, bomb: [4, 4], partner: [3, 4], lineBlues: [[4, 2], [4, 3], [4, 5], [4, 6]], expectedSpecial: 'bomb' },
  { name: 'h5_down', matchedCount: 5, bomb: [3, 4], partner: [4, 4], lineBlues: [[3, 2], [3, 3], [3, 5], [3, 6]], expectedSpecial: 'bomb' },
  { name: 'v5_left', matchedCount: 5, bomb: [4, 4], partner: [4, 3], lineBlues: [[2, 4], [3, 4], [5, 4], [6, 4]], expectedSpecial: 'bomb' },
  { name: 'v5_right', matchedCount: 5, bomb: [4, 4], partner: [4, 5], lineBlues: [[2, 4], [3, 4], [5, 4], [6, 4]], expectedSpecial: 'bomb' },
  { name: 'h4_up', matchedCount: 4, bomb: [4, 4], partner: [3, 4], lineBlues: [[4, 2], [4, 3], [4, 5]], expectedSpecial: 'vertical' },
  { name: 'h4_down', matchedCount: 4, bomb: [3, 4], partner: [4, 4], lineBlues: [[3, 2], [3, 3], [3, 5]], expectedSpecial: 'vertical' },
  { name: 'v4_left', matchedCount: 4, bomb: [4, 4], partner: [4, 3], lineBlues: [[2, 4], [3, 4], [5, 4]], expectedSpecial: 'horizontal' },
  { name: 'v4_right', matchedCount: 4, bomb: [4, 4], partner: [4, 5], lineBlues: [[2, 4], [3, 4], [5, 4]], expectedSpecial: 'horizontal' },
  { name: 'h3_up', matchedCount: 3, bomb: [4, 4], partner: [3, 4], lineBlues: [[4, 3], [4, 5]] },
  { name: 'h3_down', matchedCount: 3, bomb: [3, 4], partner: [4, 4], lineBlues: [[3, 3], [3, 5]] },
  { name: 'v3_left', matchedCount: 3, bomb: [4, 4], partner: [4, 3], lineBlues: [[3, 4], [5, 4]] },
  { name: 'v3_right', matchedCount: 3, bomb: [4, 4], partner: [4, 5], lineBlues: [[3, 4], [5, 4]] },
  { name: 'control_up', matchedCount: 0, bomb: [4, 4], partner: [3, 4], lineBlues: [] },
  { name: 'control_down', matchedCount: 0, bomb: [3, 4], partner: [4, 4], lineBlues: [] },
]

function layoutWith(overrides: Readonly<Record<string, string>>): string[] {
  const grid: string[][] = Array.from({ length: 8 }, (_row, row) =>
    Array.from({ length: 8 }, (_column, column) => BASE_COLORS[(column + row * 2) % BASE_COLORS.length]!))
  for (const [key, token] of Object.entries(overrides)) {
    const [row, column] = key.split(',').map(Number)
    grid[row!]![column!] = token
  }
  return grid.map(row => row.join(' '))
}

function fixtureFor(scenario: LineScenario): Fixture {
  const key = (cell: Cell): string => `${cell[0]},${cell[1]}`
  const overrides: Record<string, string> = {}
  for (const cell of EXTRAS) overrides[key(cell)] = 'B'
  for (const cell of scenario.lineBlues) overrides[key(cell)] = 'B'
  overrides[key(scenario.bomb)] = 'Y:b'
  overrides[key(scenario.partner)] = 'B'
  const fixture = createFixture({ layout: layoutWith(overrides), seed: 12345 })
  expect(groups(fixture.game.board, 8)).toEqual([])
  return fixture
}

function indexOf([row, column]: Cell): number {
  return row * 8 + column
}

function sortedNumbers(values: Iterable<number>): number[] {
  return [...values].sort((first, second) => first - second)
}

function swapCommand(fixture: Fixture, from: Cell, to: Cell): SwapCommand {
  return {
    first: { index: fixture.index(from[0], from[1]), id: fixture.idAt(from[0], from[1]) },
    second: { index: fixture.index(to[0], to[1]), id: fixture.idAt(to[0], to[1]) },
  }
}

function accepted(fixture: Fixture, command: SwapCommand): Resolution {
  expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
  return acceptCommand(createResolution(fixture.game), command)
}

function creationPoints(special: Special | undefined): number {
  return special === 'bomb' ? 80 : special === 'horizontal' || special === 'vertical' ? 40 : 0
}

describe('[reference-conformance] Color Bomb + regular swap precedence', () => {
  it.each(SCENARIOS)('$name resolves the match and Color Bomb snapshot before activation', (scenario) => {
    const fixture = fixtureFor(scenario)
    const bombId = fixture.idAt(...scenario.bomb)
    const partnerId = fixture.idAt(...scenario.partner)
    const lineIds = scenario.lineBlues.map(cell => fixture.idAt(...cell))
    const anchor = indexOf(scenario.bomb)
    const oldBombCell = indexOf(scenario.partner)
    const matchedIds = scenario.matchedCount ? [partnerId, ...lineIds] : []
    const matchedCells = scenario.matchedCount ? sortedNumbers([anchor, ...scenario.lineBlues.map(indexOf)]) : []
    const survivorTargets = (scenario.matchedCount
      ? EXTRAS.map(cell => ({ cell: indexOf(cell), occupantId: fixture.idAt(...cell) }))
      : [{ cell: anchor, occupantId: partnerId }, ...EXTRAS.map(cell => ({ cell: indexOf(cell), occupantId: fixture.idAt(...cell) }))]
    ).sort((first, second) => first.cell - second.cell)
    const survivorIds = survivorTargets.map(target => target.occupantId)
    const survivorCells = survivorTargets.map(target => target.cell)
    const removedIds = sortedNumbers([...matchedIds, bombId, ...survivorIds])
    const expectedSpecial = scenario.expectedSpecial
    // Native ConfigureBoardItem reconfigures the matched anchor in place, so
    // the created special keeps the partner's occupant identity.
    const creationId = expectedSpecial ? partnerId : fixture.game.nextId
    const expectedRemovedByEvents = expectedSpecial
      ? removedIds.filter(id => id !== creationId)
      : removedIds
    const matchedScore = scenario.matchedCount * 20
    const createdScore = creationPoints(expectedSpecial)
    const activationRemoval = 60 + survivorIds.length * 20
    const expectedScore = scenario.matchedCount === 0
      ? 80 + activationRemoval
      : matchedScore + createdScore + 80 + activationRemoval
    const expectedHud = scenario.matchedCount === 0
      ? [expectedScore]
      : expectedSpecial
        ? [matchedScore, matchedScore + createdScore, expectedScore]
        : [matchedScore, expectedScore]
    const forwardCommand = swapCommand(fixture, scenario.bomb, scenario.partner)
    const reverseCommand = swapCommand(fixture, scenario.partner, scenario.bomb)
    const state = accepted(fixture, forwardCommand)
    const reverse = accepted(fixture, reverseCommand)

    expect(state.game.moves).toBe(fixture.game.moves - 1)
    expect(state.game.score).toBe(expectedScore)
    expect(state.game.board[oldBombCell]).toBeNull()
    for (const cell of EXTRAS) expect(state.game.board[indexOf(cell)]).toBeNull()
    if (expectedSpecial) {
      expect(state.game.board[anchor]).toEqual({ id: creationId, color: 'blue', special: expectedSpecial })
    } else {
      expect(state.game.board[anchor]).toBeNull()
    }
    expect(state.game.board.some(occupant => occupant?.id === bombId)).toBe(false)

    const events = state.presentation.events
    const matchDamages = events.filter(event => event.kind === 'damage' && event.match === true)
    const creations = events.filter(event => event.kind === 'creation')
    const bomb = events.find(event => event.kind === 'special' && event.special === 'bomb')
    const activationDamage = events.find(event => event.kind === 'damage' && event.cause?.special === 'bomb')
    expect(bomb).toBeDefined()
    expect(activationDamage).toBeDefined()
    if (!bomb || bomb.kind !== 'special' || bomb.special === 'wrapped' || !activationDamage || activationDamage.kind !== 'damage') throw new Error('Expected bomb activation events')

    if (scenario.matchedCount) {
      expect(matchDamages).toHaveLength(1)
      const match = matchDamages[0]
      if (!match || match.kind !== 'damage') throw new Error('Expected match damage')
      expect(sortedNumbers(match.removedIds)).toEqual(sortedNumbers(matchedIds))
      expect(sortedNumbers(match.cells)).toEqual(matchedCells)
    } else {
      expect(matchDamages).toHaveLength(0)
    }

    if (expectedSpecial) {
      expect(creations).toHaveLength(1)
      const creation = creations[0]
      if (!creation) throw new Error('Expected creation')
      expect(creation).toMatchObject({ anchor, occupantId: creationId, color: 'blue', special: expectedSpecial })
      expect(creation.sequence).toBeLessThan(bomb.sequence)
    } else {
      expect(creations).toHaveLength(0)
    }

    expect(bomb).toMatchObject({
      anchor: oldBombCell,
      occupantId: bombId,
      targetColor: 'blue',
    })
    const bombTargets = bomb.targets ?? []
    expect(sortedNumbers(bomb.targetCells ?? [])).toEqual(sortedNumbers([oldBombCell, ...survivorCells]))
    expect(sortedNumbers(bombTargets.map(target => target.occupantId))).toEqual(sortedNumbers(survivorIds))
    expect(sortedNumbers(bombTargets.map(target => target.cell))).toEqual(sortedNumbers(survivorCells))
    expect(sortedNumbers(activationDamage.cells)).toEqual(sortedNumbers([oldBombCell, ...survivorCells]))
    expect(sortedNumbers(activationDamage.removedIds)).toEqual(sortedNumbers([bombId, ...survivorIds]))
    expect(activationDamage.removedIds.some(id => matchedIds.includes(id))).toBe(false)
    expect(activationDamage.removedIds.some(id => id === creationId)).toBe(false)
    expect(bomb.sequence).toBeLessThan(activationDamage.sequence)
    if (scenario.matchedCount) expect(matchDamages[0]!.sequence).toBeLessThan(bomb.sequence)
    if (expectedSpecial) expect(events.find(event => event.kind === 'creation')!.sequence).toBeLessThan(bomb.sequence)

    const removedByEvents = events.flatMap(event => event.kind === 'remove' ? [event.occupantId] : [])
    expect(new Set(removedByEvents).size).toBe(removedByEvents.length)
    expect(sortedNumbers(removedByEvents)).toEqual(expectedRemovedByEvents)
    expect(removedByEvents).not.toContain(creationId)
    expect(events.filter(event => event.kind === 'hud').map(event => event.score)).toEqual(expectedHud)

    // Reversed drag direction reaches the same anchor, survivor set, events and score.
    expect(reverse.game.board).toEqual(state.game.board)
    expect(reverse.game.score).toBe(state.game.score)
    expect(reverse.game.nextId).toBe(state.game.nextId)
    expect(reverse.presentation.events).toEqual(state.presentation.events)
  })

  it.each(SCENARIOS.filter(scenario => scenario.expectedSpecial !== undefined))('$name keeps the created special in the recording and presentation plan', (scenario) => {
    const fixture = fixtureFor(scenario)
    const turn = resolveSwapTurn(fixture.game, swapCommand(fixture, scenario.bomb, scenario.partner))
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    const anchor = indexOf(scenario.bomb)
    const oldBombCell = indexOf(scenario.partner)
    const bombId = fixture.idAt(...scenario.bomb)
    const creation = turn.recording.events.find(event => event.kind === 'creation' && event.anchor === anchor)
    const bomb = turn.recording.events.find(event => event.kind === 'special' && event.special === 'bomb' && event.anchor === oldBombCell)
    const activationDamage = turn.recording.events.find(event =>
      event.kind === 'damage' && event.cause?.special === 'bomb' && event.cause.occupantId === bombId)
    expect(creation).toBeDefined()
    expect(bomb).toBeDefined()
    expect(activationDamage).toBeDefined()
    if (!creation || creation.kind !== 'creation' || !bomb || !activationDamage || activationDamage.kind !== 'damage') {
      throw new Error('Expected creation and old Color Bomb activation events')
    }
    expect(creation.special).toBe(scenario.expectedSpecial)
    expect(creation.sequence).toBeLessThan(bomb.sequence)
    expect(bomb.sequence).toBeLessThan(activationDamage.sequence)
    expect(activationDamage.removedIds).not.toContain(creation.occupantId)
    expect(turn.recording.events.some(event => event.kind === 'remove' && event.occupantId === creation.occupantId)).toBe(false)
    expect(turn.recording.final.occupants.some(occupant => occupant.id === creation.occupantId)).toBe(true)
    expect(plan.final.occupants.some(occupant => occupant.id === creation.occupantId)).toBe(true)

    const creationOp = operationFor(plan, creation.id)
    const bombOp = operationFor(plan, bomb.id)
    const damageOp = operationFor(plan, activationDamage.id)
    expect(creationOp.kind).toBe('creation')
    expect(bombOp.kind).toBe('effect')
    expect(bombOp.event.kind).toBe('special')
    expect(damageOp.kind).toBe('effect')
    expect(damageOp.event.kind).toBe('damage')
    expect(plan.operations.some((operation): operation is Extract<PlanOperation, { kind: 'clear' }> =>
      operation.kind === 'clear' && operation.event.occupantId === creation.occupantId)).toBe(false)
    const impact = bombOp.milestones.impact ?? 0
    expect(damageOp.start + 1e-8).toBeGreaterThanOrEqual(bombOp.start + impact)
  })
})
