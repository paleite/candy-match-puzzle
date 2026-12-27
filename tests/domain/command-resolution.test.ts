import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import { type SwapCommand } from '../../src/domain/interaction'
import { createResolution, type Resolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, type Fixture } from './fixtures'

function command(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number): SwapCommand {
  return {
    first: { index: fixture.index(firstRow, firstColumn), id: fixture.idAt(firstRow, firstColumn) },
    second: { index: fixture.index(secondRow, secondColumn), id: fixture.idAt(secondRow, secondColumn) },
  }
}

function accepted(fixture: Fixture, swap: SwapCommand): Resolution {
  return acceptCommand(createResolution(fixture.game), swap)
}

describe('P0 Fish explicit activation', () => {
  it('activates a Fish swapped with an ordinary candy without a match', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f' }) })
    const result = accepted(fixture, command(fixture, 3, 3, 3, 4))
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'fish')).toBe(true)
  })
})

describe('P0 special activation during ordinary swaps', () => {
  it('does not activate a special that is not in the resulting match (special at source)', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,1': 'G',
        '3,2': 'G',
        '3,3': 'P:w',
        '3,4': 'G',
      }),
    })
    const result = accepted(fixture, command(fixture, 3, 3, 3, 4))
    const destination = result.game.board[fixture.index(3, 4)]
    expect(destination?.special).toBe('wrapped')
    expect(result.presentation.events.some(event => event.kind === 'special')).toBe(false)
  })

  it('does not activate a special that is not in the resulting match (special at destination)', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,3': 'G',
        '3,4': 'P:w',
        '3,5': 'G',
        '3,6': 'G',
      }),
    })
    const result = accepted(fixture, command(fixture, 3, 3, 3, 4))
    const destination = result.game.board[fixture.index(3, 3)]
    expect(destination?.special).toBe('wrapped')
    expect(result.presentation.events.some(event => event.kind === 'special')).toBe(false)
  })

  it('activates a special when the special belongs to the resulting match', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '2,4': 'P',
        '3,3': 'P:w',
        '4,4': 'P',
        '3,4': 'G',
      }),
    })
    const result = accepted(fixture, command(fixture, 3, 3, 3, 4))
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'wrapped')).toBe(true)
    expect(result.game.board[fixture.index(3, 4)]?.armed).toBe(true)
  })

  it('activates a special when it lands in the match from the other swap direction', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '2,4': 'P',
        '3,3': 'P:w',
        '4,4': 'P',
        '3,4': 'G',
      }),
    })
    const result = accepted(fixture, command(fixture, 3, 4, 3, 3))
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'wrapped')).toBe(true)
    expect(result.game.board[fixture.index(3, 4)]?.armed).toBe(true)
  })

  it('activates only the matching special when two independent matches resolve in one swap', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,1': 'G',
        '3,2': 'G',
        '3,3': 'P:v',
        '3,4': 'G',
        '2,4': 'P',
        '4,4': 'P',
      }),
    })
    const anchor = fixture.index(3, 4)
    const result = accepted(fixture, command(fixture, 3, 3, 3, 4))
    const specialEvents = result.presentation.events.filter(event => event.kind === 'special')
    expect(specialEvents).toHaveLength(1)
    expect(specialEvents[0]).toMatchObject({ special: 'vertical', anchor })
  })
})
