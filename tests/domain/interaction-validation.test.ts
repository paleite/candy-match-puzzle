import { describe, expect, it } from 'vitest'

import { hasLegalCommand } from '../../src/domain/gameplay-rules'
import { type SwapCommand, validateCommand } from '../../src/domain/interaction'
import { boardLayout, createFixture, type Fixture } from './fixtures'

function swap(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number): SwapCommand {
  return {
    first: { index: fixture.index(firstRow, firstColumn), id: fixture.idAt(firstRow, firstColumn) },
    second: { index: fixture.index(secondRow, secondColumn), id: fixture.idAt(secondRow, secondColumn) },
  }
}

describe('[reference-conformance] P0 Fish swap validation', () => {
  it('accepts Fish swapped with an adjacent ordinary candy without a match', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(true)
  })

  it('accepts Fish swapped with an adjacent ordinary candy while creating a match', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'B:f', '3,4': 'G', '3,5': 'B', '3,6': 'B' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(true)
  })

  it('accepts Fish swapped with an adjacent special as a special combination', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f', '3,4': 'B:w' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(true)
  })

  it('rejects Fish swapped with a locked overlay occupant', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f', '3,4': 'B:overlay1' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(false)
  })

  it('rejects Fish swapped with licorice when no match is created', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f', '3,4': 'B:l' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(false)
  })

  it('rejects an ordinary match that exists only with a moving occupant', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,0': 'B', '3,1': 'R', '3,2': 'B', '3,3': 'B',
      }),
    })
    const movingId = fixture.idAt(3, 3)
    expect(validateCommand(fixture.game, new Set([movingId]), swap(fixture, 3, 0, 3, 1), 8)).toBe(false)
  })

  it('reports a legal command when the only legal action is a Fish activation', () => {
    const deadlock = [
      'R B G Y R B G Y',
      'B G Y R B G Y R',
      'G Y R B G Y R B',
      'Y R B G Y R B G',
      'R B G Y R B G Y',
      'B G Y R B G Y R',
      'G Y R B G Y R B',
      'Y R B G Y R B G',
    ]
    const base = createFixture({ layout: deadlock })
    expect(hasLegalCommand(base.game)).toBe(false)
    const withFish = createFixture({ layout: deadlock.map((row, index) => index === 3 ? row.replace('Y R B', 'P:f R B') : row) })
    expect(hasLegalCommand(withFish.game)).toBe(true)
    expect(validateCommand(withFish.game, new Set(), swap(withFish, 3, 0, 3, 1), 8)).toBe(true)
  })
})

describe('[reference-conformance] P0 licorice swap eligibility', () => {
  it('accepts a licorice swap with a candy that completes a match in either direction', () => {
    const layout = boardLayout({
      '3,1': 'G',
      '3,2': 'G',
      '3,3': 'B:l',
      '3,4': 'G',
    })
    const fixture = createFixture({ layout })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(true)
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 4, 3, 3), 8)).toBe(true)
  })

  it('rejects a licorice swap that creates no match', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'B:l' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(false)
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 4, 3, 3), 8)).toBe(false)
  })

  it('rejects Color Bomb and licorice swaps in both directions', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:b', '3,4': 'B:l' }) })
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 3, 3, 4), 8)).toBe(false)
    expect(validateCommand(fixture.game, new Set(), swap(fixture, 3, 4, 3, 3), 8)).toBe(false)
  })

  it('keeps hasLegalCommand consistent for a licorice-only match move', () => {
    const layout = boardLayout({
      '3,1': 'G',
      '3,2': 'G',
      '3,3': 'B:l',
      '3,4': 'G',
    })
    const fixture = createFixture({ layout })
    const command = swap(fixture, 3, 3, 3, 4)
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
    expect(hasLegalCommand(fixture.game)).toBe(true)
  })
})
