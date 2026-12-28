import { describe, expect, it } from 'vitest'

import { planCombination } from '../../src/domain/combinations'
import { acceptCommand } from '../../src/domain/command-resolution'
import type { Game } from '../../src/domain/core'
import { type SwapCommand,validateCommand } from '../../src/domain/interaction'
import { createResolution } from '../../src/domain/resolution'
import type { Special } from '../../src/domain/specials'
import { boardLayout, createFixture, type Fixture } from './fixtures'

const SPECIALS: readonly Special[] = ['horizontal', 'vertical', 'wrapped', 'bomb', 'fish']
const TOKEN: Record<Special, string> = { horizontal: 'h', vertical: 'v', wrapped: 'w', bomb: 'b', fish: 'f' }

const PAIRS: readonly (readonly [Special, Special])[] = SPECIALS.flatMap((left, leftIndex) =>
  SPECIALS.slice(leftIndex).map(right => [left, right] as const),
)

function pairFixture(left: Special, right: Special): Fixture {
  return createFixture({
    layout: boardLayout({
      '3,3': `P:${TOKEN[left]}`,
      '3,4': `B:${TOKEN[right]}`,
    }),
  })
}

function commandFor(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number): SwapCommand {
  return {
    first: { index: fixture.index(firstRow, firstColumn), id: fixture.idAt(firstRow, firstColumn) },
    second: { index: fixture.index(secondRow, secondColumn), id: fixture.idAt(secondRow, secondColumn) },
  }
}

function swappedGame(fixture: Fixture, command: SwapCommand): Game {
  const board = [...fixture.game.board]
  const left = fixture.game.board[command.first.index] ?? null
  const right = fixture.game.board[command.second.index] ?? null
  board[command.first.index] = right
  board[command.second.index] = left
  return { ...fixture.game, board }
}

describe('[characterization] P1 special candy combinations: all 15 pairs in both swap directions', () => {
  for (const [left, right] of PAIRS) {
    for (const direction of ['forward', 'reverse'] as const) {
      it(`${left} + ${right} (${direction})`, () => {
        const fixture = pairFixture(left, right)
        const first = direction === 'forward' ? [3, 3] : [3, 4]
        const second = direction === 'forward' ? [3, 4] : [3, 3]
        const command = commandFor(fixture, first[0]!, first[1]!, second[0]!, second[1]!)
        expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)

        const plan = planCombination(swappedGame(fixture, command), command.first.index, command.second.index)
        const partnerSpecial = left === 'fish' && right !== 'fish' ? right : right === 'fish' && left !== 'fish' ? left : undefined
        if (left === 'bomb' && right === 'fish') {
          expect(plan.fish).toEqual([])
          expect(plan.conversions.length).toBeGreaterThan(0)
          expect(plan.conversions.every(conversion => conversion.special === 'fish')).toBe(true)
        } else if (left === 'fish' || right === 'fish') {
          const fishCount = left === 'fish' && right === 'fish' ? 3 : 1
          expect(plan.fish).toHaveLength(fishCount)
          expect(plan.fish.every(entry => entry === partnerSpecial)).toBe(true)
        } else {
          expect(plan.fish).toEqual([])
        }

        const accepted = acceptCommand(createResolution(fixture.game), command)
        expect(accepted.presentation.events.some(event => event.kind === 'damage')).toBe(true)
        const originalIds = new Set([command.first.id, command.second.id])
        const survivors = accepted.game.board.filter(occupant => occupant && originalIds.has(occupant.id))
        if (left === 'wrapped' && right === 'wrapped') {
          expect(survivors).toHaveLength(0)
          const pending = accepted.game.board.find(occupant => occupant?.temporary?.kind === 'wrapped')
          expect(pending?.temporary).toMatchObject({ kind: 'wrapped', radius: 2, sourceId: command.first.id, countdown: 5 })
        } else {
          expect(survivors).toHaveLength(0)
        }
        if ((left === 'fish' || right === 'fish') && left !== 'bomb' && right !== 'bomb') {
          const fishEvents = accepted.presentation.events.filter(event => event.kind === 'special' && event.special === 'fish')
          expect(fishEvents).toHaveLength(left === 'fish' && right === 'fish' ? 3 : 1)
          if (left === 'fish' && right === 'fish') {
            expect(fishEvents.every(event => event.kind === 'special' && event.special === 'fish' && event.impact === undefined)).toBe(true)
          }
        }
        const fishWrappedPair = (left === 'fish' && right === 'wrapped') || (right === 'fish' && left === 'wrapped')
        if (fishWrappedPair) {
          expect(accepted.presentation.events.some(event => event.kind === 'conversion' && event.special === 'wrapped')).toBe(false)
          expect(accepted.presentation.events.some(event => event.kind === 'special' && event.special === 'fish' && event.impact === 'wrapped' && (event.targetCells?.length ?? 0) > 0)).toBe(true)
        }
        const fishStripePair = (left === 'fish' && (right === 'horizontal' || right === 'vertical')) || (right === 'fish' && (left === 'horizontal' || left === 'vertical'))
        if (fishStripePair) {
          const stripe = left === 'horizontal' || left === 'vertical' ? left : right
          expect(accepted.presentation.events.some(event => event.kind === 'special' && event.special === 'fish' && event.impact === stripe && (event.targetCells?.length ?? 0) > 0)).toBe(true)
        }
        if (left === 'bomb' && right === 'bomb') {
          expect(accepted.game.board.every(occupant => occupant === null)).toBe(true)
        }
        const wrappedStripePair = (left === 'wrapped' && (right === 'horizontal' || right === 'vertical')) || (right === 'wrapped' && (left === 'horizontal' || left === 'vertical'))
        if (wrappedStripePair) {
          const combo = accepted.presentation.events.find(event => event.kind === 'combo')
          expect(combo?.kind === 'combo' ? combo.combo : null).toBe('wrapped-stripe')
          const lineEvents = accepted.presentation.events.filter(event => event.kind === 'damage' && event.cause && (event.cause.special === 'horizontal' || event.cause.special === 'vertical'))
          expect(lineEvents).toHaveLength(6)
          if (combo?.kind === 'combo') {
            expect(lineEvents.slice(0, 3).every(event => event.kind === 'damage' && event.cause?.special === combo.stripe)).toBe(true)
          }
        }
      })
    }
  }
})

describe('[characterization] P1 Color Bomb conversion ordering', () => {
  it('converts same-color candies to alternating horizontal and vertical stripes from top-left', () => {
    const layout = [
      'B:w B:overlay1 B:temp B:l B B . .',
      'B . B . . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
      'P:b B:h . . . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
    ]
    const fixture = createFixture({ layout })
    const command = commandFor(fixture, 4, 0, 4, 1)
    const plan = planCombination(swappedGame(fixture, command), command.first.index, command.second.index)
    const expected = [
      [fixture.index(0, 0), 'horizontal'],
      [fixture.index(0, 1), 'vertical'],
      [fixture.index(0, 4), 'horizontal'],
      [fixture.index(0, 5), 'vertical'],
      [fixture.index(1, 0), 'horizontal'],
      [fixture.index(1, 2), 'vertical'],
    ] as const
    for (const [index, special] of expected) {
      const occupant = fixture.game.board[index]
      expect(occupant).not.toBeNull()
      expect(plan.conversions).toContainEqual({ occupantId: occupant!.id, special })
    }
    expect(plan.conversions).toHaveLength(expected.length)
    expect(plan.conversions.map(conversion => conversion.special)).toEqual(['horizontal', 'vertical', 'horizontal', 'vertical', 'horizontal', 'vertical'])
  })

  it('activates converted specials in row-major conversion order', () => {
    const layout = [
      'B:w B:overlay1 B:temp B:l B B . .',
      'B . B . . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
      'P:b B:h . . . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
      '. . . . . . . .',
    ]
    const fixture = createFixture({ layout })
    const command = commandFor(fixture, 4, 0, 4, 1)
    const accepted = acceptCommand(createResolution(fixture.game), command)
    const specialEvents = accepted.presentation.events.flatMap(event => event.kind === 'special' ? [event] : [])
    const convertedEvents = specialEvents.filter(event => event.anchor === fixture.index(0, 0) || event.anchor === fixture.index(0, 1))
    expect(convertedEvents.map(event => `${event.special}:${event.anchor}`)).toEqual([
      `horizontal:${fixture.index(0, 0)}`,
      `vertical:${fixture.index(0, 1)}`,
    ])
  })
})

describe('[reference-conformance] Fish combination order and effects', () => {
  for (const orientation of ['horizontal', 'vertical'] as const) {
    it(`Fish + ${orientation} striped: one striped fish, ordered partner clear, impact, then target damage`, () => {
      const fixture = createFixture({
        layout: boardLayout({ '3,3': 'P:f', '3,4': orientation === 'horizontal' ? 'B:h' : 'B:v' }),
      })
      const command = commandFor(fixture, 3, 3, 3, 4)
      const accepted = acceptCommand(createResolution(fixture.game), command)
      const events = accepted.presentation.events
      const fishIndex = events.findIndex(event => event.kind === 'special' && event.special === 'fish')
      expect(fishIndex).toBeGreaterThanOrEqual(0)
      const fishEvent = events[fishIndex]
      expect(fishEvent).toMatchObject({ kind: 'special', special: 'fish', anchor: fixture.index(3, 4), impact: orientation, color: 'purple' })
      if (fishEvent?.kind !== 'special' || fishEvent.special !== 'fish' || fishEvent.target === undefined) throw new Error('Expected fish event')
      expect(events.filter(event => event.kind === 'special' && event.special === 'fish')).toHaveLength(1)
      expect(events.some(event => event.kind === 'conversion')).toBe(false)
      expect(events.some(event => event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical'))).toBe(false)
      const target = fishEvent.target
      const line = orientation === 'horizontal'
        ? Array.from({ length: 8 }, (_, column) => Math.floor(target / 8) * 8 + column)
        : Array.from({ length: 8 }, (_, row) => row * 8 + target % 8)
      expect([...(fishEvent.targetCells ?? [])].sort((a, b) => a - b)).toEqual(line)

      const partnerDamageIndex = events.findIndex(event => event.kind === 'damage' && event.removedIds.includes(command.first.id) && event.removedIds.includes(command.second.id))
      expect(partnerDamageIndex).toBeGreaterThanOrEqual(0)
      expect(partnerDamageIndex).toBeLessThan(fishIndex)
      const targetDamageIndex = events.findIndex((event, index) => index > fishIndex && event.kind === 'damage' && event.cause?.special === 'fish' && event.cause.anchor === target)
      expect(targetDamageIndex).toBeGreaterThan(fishIndex)
      const targetDamage = events[targetDamageIndex]
      if (targetDamage?.kind !== 'damage') throw new Error('Expected target damage event')
      expect(targetDamage.cells).toEqual(expect.arrayContaining([...(fishEvent.targetCells ?? [])]))
    })
  }

  it('Fish + wrapped: one wrapped fish, single 5x5 impact, no target conversion or second wrapped phase', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f', '3,4': 'B:w' }) })
    const command = commandFor(fixture, 3, 3, 3, 4)
    const accepted = acceptCommand(createResolution(fixture.game), command)
    const events = accepted.presentation.events
    const fishIndex = events.findIndex(event => event.kind === 'special' && event.special === 'fish')
    expect(fishIndex).toBeGreaterThanOrEqual(0)
    const fishEvent = events[fishIndex]
    expect(fishEvent).toMatchObject({ kind: 'special', special: 'fish', anchor: fixture.index(3, 4), impact: 'wrapped', color: 'purple' })
    if (fishEvent?.kind !== 'special' || fishEvent.special !== 'fish' || fishEvent.target === undefined) throw new Error('Expected fish event')
    expect(events.filter(event => event.kind === 'special' && event.special === 'fish')).toHaveLength(1)
    expect(events.some(event => event.kind === 'conversion')).toBe(false)
    expect(events.filter(event => event.kind === 'special' && event.special === 'wrapped')).toHaveLength(0)
    const targetRow = Math.floor(fishEvent.target / 8), targetColumn = fishEvent.target % 8
    const expected = Array.from({ length: 64 }, (_, index) => index).filter(index => Math.abs(Math.floor(index / 8) - targetRow) <= 2 && Math.abs(index % 8 - targetColumn) <= 2)
    expect([...(fishEvent.targetCells ?? [])].sort((a, b) => a - b)).toEqual(expected)
    const partnerDamageIndex = events.findIndex(event => event.kind === 'damage' && event.removedIds.includes(command.first.id) && event.removedIds.includes(command.second.id))
    expect(partnerDamageIndex).toBeGreaterThanOrEqual(0)
    expect(partnerDamageIndex).toBeLessThan(fishIndex)
    const targetDamageIndex = events.findIndex((event, index) => index > fishIndex && event.kind === 'damage' && event.cause?.special === 'fish' && event.cause.anchor === fishEvent.target)
    expect(targetDamageIndex).toBeGreaterThan(fishIndex)
  })

  it('Color Bomb + fish converts same-color candies to fish that each activate once on distinct targets', () => {
    const layout = [
      'B R:jelly1 G:jelly1 B P:jelly1 R G Y',
      'G B:jelly1 Y P R G Y P',
      'R:jelly1 G Y P B G Y P:jelly1',
      'P R G P:b B:f R G Y',
      'B G Y P R Y:jelly1 G P',
      'R:jelly1 G Y P R B G Y',
      'Y P R G Y P R G',
      'P R G Y P R G Y',
    ]
    const fixture = createFixture({ layout, level: { targetColor: 'orange', targetCount: 0 } })
    const command = commandFor(fixture, 3, 3, 3, 4)
    const accepted = acceptCommand(createResolution(fixture.game), command)
    const events = accepted.presentation.events
    const bombIndex = events.findIndex(event => event.kind === 'special' && event.special === 'bomb')
    const conversions = events.flatMap((event, index) => event.kind === 'conversion' ? [{ event, index }] : [])
    const fishEvents = events.flatMap((event, index) => event.kind === 'special' && event.special === 'fish' ? [{ event, index }] : [])
    expect(bombIndex).toBeGreaterThanOrEqual(0)
    expect(conversions).toHaveLength(6)
    expect(conversions.every(({ event }) => event.special === 'fish' && event.color === 'blue')).toBe(true)
    expect(fishEvents).toHaveLength(6)
    expect(fishEvents.every(({ event }) => event.impact === undefined)).toBe(true)
    expect(conversions.every(({ index }) => index > bombIndex)).toBe(true)
    expect(fishEvents.every(({ index }) => index > bombIndex)).toBe(true)
    expect(new Set(fishEvents.map(({ event }) => event.target)).size).toBe(6)
    fishEvents.forEach(({ event, index }) => {
      if (event.target === undefined) throw new Error('Expected fish event')
      expect(event.cause).toMatchObject({ special: 'bomb' })
      expect(events.findIndex((candidate, candidateIndex) => candidateIndex > index && candidate.kind === 'damage' && candidate.cause?.special === 'fish' && candidate.cause.anchor === event.target)).toBeGreaterThan(index)
    })
  })
})
