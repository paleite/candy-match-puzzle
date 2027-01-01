import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import { chooseCreationAnchor } from '../../src/domain/creation-anchor'
import { createSwapDescriptor, type SwapCommand, validateCommand } from '../../src/domain/interaction'
import { resolveSwapTurn } from '../../src/domain/recording'
import { createResolution } from '../../src/domain/resolution'
import { scorePoints } from '../../src/domain/scoring'
import { groups, type MatchGroup } from '../../src/domain/specials'
import { createFixture, type Fixture } from './fixtures'

type Cell = readonly [row: number, column: number]
type Orientation = 'horizontal' | 'vertical'

const BASE_COLORS = ['R', 'G', 'Y', 'P', 'O'] as const
const SEED = 12345
const FISH: Cell = [4, 4]
const STRIPE: Cell = [3, 4]
const BLUE_CELLS: readonly Cell[] = [[3, 2], [3, 3], [3, 5], [3, 6]]
const FISH_INDEX = FISH[0] * 8 + FISH[1]
const STRIPE_INDEX = STRIPE[0] * 8 + STRIPE[1]
const MATCH_INDICES = [26, 27, 28, 29, 30]
const MATCH_ANCHOR = 28
const FISH_TARGET = 62

function layout(orientation: Orientation): string[] {
  const grid: string[][] = Array.from({ length: 8 }, (_row, row) =>
    Array.from({ length: 8 }, (_column, column) => BASE_COLORS[(column + row * 2) % 5]!),
  )
  for (const [row, column] of BLUE_CELLS) grid[row]![column] = 'B'
  grid[STRIPE[0]]![STRIPE[1]] = orientation === 'horizontal' ? 'Y:h' : 'Y:v'
  grid[FISH[0]]![FISH[1]] = 'B:f'
  return grid.map(row => row.join(' '))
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

function swappedBoard(fixture: Fixture, command: SwapCommand): Fixture['game']['board'] {
  const board = [...fixture.game.board]
  board[command.first.index] = fixture.game.board[command.second.index] ?? null
  board[command.second.index] = fixture.game.board[command.first.index] ?? null
  return board
}

function lineCells(orientation: Orientation, target: number): number[] {
  const targetRow = Math.floor(target / 8)
  const targetColumn = target % 8
  return orientation === 'horizontal'
    ? Array.from({ length: 8 }, (_, column) => targetRow * 8 + column)
    : Array.from({ length: 8 }, (_, row) => row * 8 + targetColumn)
}

function normalizeDamageOrder(events: ReturnType<typeof acceptCommand>['presentation']['events']) {
  return events.map(event =>
    event.kind === 'damage'
      ? {
          ...event,
          cells: sortedNumbers(event.cells),
          removedIds: sortedNumbers(event.removedIds),
          ...(event.layers ? { layers: [...event.layers].sort((first, second) => first.index - second.index) } : {}),
        }
      : event,
  )
}

function postSwapMatchGroup(fixture: Fixture, command: SwapCommand): MatchGroup {
  const board = swappedBoard(fixture, command)
  const group = groups(board, 8).find(candidate => candidate.pattern === 5 && candidate.cells.includes(MATCH_ANCHOR))
  if (!group) throw new Error('Expected a post-swap five-match containing the Fish')
  return group
}

describe('[reference-conformance] Fish + Striped swap suppresses a simultaneous five-match', () => {
  const cases = (['horizontal', 'vertical'] as const).flatMap(orientation =>
    (['up', 'down'] as const).map(direction => ({
      orientation,
      direction,
      from: direction === 'up' ? FISH : STRIPE,
      to: direction === 'up' ? STRIPE : FISH,
    })),
  )

  it.each(cases)('$orientation stripe, Fish dragged $direction: combination wins, no Color Bomb', ({ orientation, from, to }) => {
    const fixture = createFixture({ layout: layout(orientation), seed: SEED })
    const fishId = fixture.idAt(...FISH)
    const stripeId = fixture.idAt(...STRIPE)
    const blueIds = BLUE_CELLS.map(cell => fixture.idAt(...cell))
    const targetIds = lineCells(orientation, FISH_TARGET).map(index => fixture.idAt(Math.floor(index / 8), index % 8))
    const command = swapCommand(fixture, from, to)
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)

    const group = postSwapMatchGroup(fixture, command)
    expect(group).toMatchObject({ pattern: 5, special: 'bomb' })
    expect(group.cells).toEqual(MATCH_INDICES)

    const state = acceptCommand(createResolution(fixture.game), command)
    const events = state.presentation.events
    const damageEvents = events.filter(event => event.kind === 'damage')
    const fishEvents = events.filter(event => event.kind === 'special' && event.special === 'fish')
    const hudScores = events.filter(event => event.kind === 'hud').map(event => event.score)

    expect(state.game.moves).toBe(fixture.game.moves - 1)
    expect(state.game.nextId).toBe(fixture.game.nextId)
    expect(state.game.board.some(occupant => occupant?.special === 'bomb')).toBe(false)
    expect(state.game.board.some(occupant => occupant?.id === fishId || occupant?.id === stripeId)).toBe(false)
    expect(events.some(event => event.kind === 'creation')).toBe(false)
    expect(events.some(event => event.kind === 'damage' && event.match === true)).toBe(false)
    expect(events.some(event => event.kind === 'special' && event.special === 'bomb')).toBe(false)
    expect(events.some(event => event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical'))).toBe(false)

    expect(damageEvents).toHaveLength(2)
    const partnerDamage = damageEvents[0]
    const targetDamage = damageEvents[1]
    if (partnerDamage?.kind !== 'damage' || targetDamage?.kind !== 'damage') throw new Error('Expected combo damage events')
    expect(sortedNumbers(partnerDamage.cells)).toEqual(sortedNumbers([FISH_INDEX, STRIPE_INDEX]))
    expect(sortedNumbers(partnerDamage.removedIds)).toEqual(sortedNumbers([fishId, stripeId]))
    expect(partnerDamage.match).toBeUndefined()
    expect(partnerDamage.cause).toBeUndefined()
    expect(sortedNumbers(targetDamage.cells)).toEqual(lineCells(orientation, FISH_TARGET))
    expect(sortedNumbers(targetDamage.removedIds)).toEqual(sortedNumbers(targetIds))
    expect(targetDamage.cause).toMatchObject({ special: 'fish', anchor: FISH_TARGET })

    expect(fishEvents).toHaveLength(1)
    const fishEvent = fishEvents[0]
    if (!fishEvent || fishEvent.kind !== 'special' || fishEvent.special === 'wrapped') throw new Error('Expected Fish event')
    expect(fishEvent).toMatchObject({
      special: 'fish',
      anchor: MATCH_ANCHOR,
      impact: orientation,
      color: 'blue',
      target: FISH_TARGET,
    })
    expect(sortedNumbers(fishEvent.targetCells ?? [])).toEqual(lineCells(orientation, FISH_TARGET))
    expect(partnerDamage.sequence).toBeLessThan(fishEvent.sequence)
    expect(fishEvent.sequence).toBeLessThan(targetDamage.sequence)

    const expectedActivation = scorePoints.specialActivation.fish + scorePoints.specialActivation[orientation]
    const expectedRemoval = 2 * scorePoints.specialRemoval + lineCells(orientation, FISH_TARGET).length * scorePoints.candyRemoval
    const expectedScore = expectedActivation + expectedRemoval
    expect(expectedScore).toBe(340)
    expect(state.game.score).toBe(expectedScore)
    expect(hudScores).toEqual([expectedActivation + 2 * scorePoints.specialRemoval, expectedScore])

    const removedByEvents = events.flatMap(event => event.kind === 'remove' ? [event.occupantId] : [])
    expect(new Set(removedByEvents).size).toBe(removedByEvents.length)
    expect(sortedNumbers(removedByEvents)).toEqual(sortedNumbers([fishId, stripeId, ...targetIds]))

    for (const [blueIndex, cell] of BLUE_CELLS.entries()) {
      const index = indexOf(cell)
      if (orientation === 'vertical' && cell[0] === 3 && cell[1] === 6) {
        expect(state.game.board[index]).toBeNull()
      } else {
        expect(state.game.board[index]).toMatchObject({ id: blueIds[blueIndex]!, color: 'blue' })
        expect(state.game.board[index]?.special).toBeUndefined()
      }
    }

    const turn = resolveSwapTurn(fixture.game, command)
    expect(turn.recording.events.some(event => event.kind === 'creation')).toBe(false)
    expect(turn.recording.events.some(event => event.kind === 'special' && event.special === 'bomb')).toBe(false)
    expect(turn.game.board.some(occupant => occupant?.special === 'bomb')).toBe(false)
    expect(turn.recording.final.occupants.some(occupant => occupant.appearance.special === 'bomb')).toBe(false)

    const forward = acceptCommand(createResolution(fixture.game), swapCommand(fixture, FISH, STRIPE))
    const reverse = acceptCommand(createResolution(fixture.game), swapCommand(fixture, STRIPE, FISH))
    expect(reverse.game.board).toEqual(forward.game.board)
    expect(reverse.game.score).toBe(forward.game.score)
    expect(reverse.game.nextId).toBe(forward.game.nextId)
    expect(reverse.game.seed).toBe(forward.game.seed)
    expect(reverse.game.itemRng).toEqual(forward.game.itemRng)
    expect(normalizeDamageOrder(reverse.presentation.events)).toEqual(normalizeDamageOrder(forward.presentation.events))
  })

  it('if a five-match containing a Fish were classified, Fish is not an eligible creation anchor', () => {
    const fixture = createFixture({ layout: layout('horizontal'), seed: SEED })
    const command = swapCommand(fixture, FISH, STRIPE)
    const board = swappedBoard(fixture, command)
    const group = postSwapMatchGroup(fixture, command)
    const selection = chooseCreationAnchor(
      group,
      board,
      fixture.game.overlay,
      createSwapDescriptor(command, false),
      new Set(),
      fixture.game.itemRng,
    )
    expect(selection.index).toBe(27)
    expect([26, 27, 29, 30]).toContain(selection.index)
    expect(selection.index).not.toBe(MATCH_ANCHOR)
    expect(selection.rng).not.toEqual(fixture.game.itemRng)
  })
})
