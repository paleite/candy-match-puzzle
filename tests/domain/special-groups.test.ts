import { describe, expect, it } from 'vitest'

import { resolveMatches } from '../../src/domain/match-resolution'
import { groups } from '../../src/domain/specials'
import { createFixture } from './fixtures'

function sparseLayout(cells: Readonly<Record<string, string>>): string[] {
  const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => '.'))
  for (const [key, token] of Object.entries(cells)) {
    const [row, column] = key.split(',').map(Number)
    grid[row!]![column!] = token
  }
  return grid.map(row => row.join(' '))
}

function classify(overrides: Readonly<Record<string, string>>) {
  const fixture = createFixture({ layout: sparseLayout(overrides) })
  const found = groups(fixture.game.board, 8)
  expect(found).toHaveLength(1)
  return found[0]!
}

describe('[reference-conformance] Flash match classification and cell consumption', () => {
  it('classifies a six-line as a Color Bomb', () => {
    const group = classify({ '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.pattern).toBe(5)
    expect(group.special).toBe('bomb')
    expect(group.cells).toHaveLength(6)
    expect(group.x).toBe(0)
    expect(group.y).toBe(3)
  })

  it('classifies a three-line plus as Wrapped', () => {
    const group = classify({ '3,2': 'B', '3,3': 'B', '3,4': 'B', '2,3': 'B', '4,3': 'B' })
    expect(group.pattern).toBe('torl')
    expect(group.special).toBe('wrapped')
    expect(group.intersections).toEqual([27])
    expect(group.cells).toEqual([19, 26, 27, 28, 35])
  })

  it('classifies an L-shaped T/L at its anchor row and column', () => {
    const group = classify({
      '1,4': 'B', '2,4': 'B',
      '3,2': 'B', '3,3': 'B', '3,4': 'B',
    })
    expect(group.pattern).toBe('torl')
    expect(group.special).toBe('wrapped')
    expect(group.x).toBe(4)
    expect(group.y).toBe(3)
    expect(group.cells).toEqual([12, 20, 26, 27, 28])
    expect(group.intersections).toEqual([28])
  })

  it('classifies a straight four as pattern 4 without merging perpendicular same-color arms', () => {
    const group = classify({ '2,2': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.pattern).toBe(4)
    expect(group.cells).toEqual([26, 27, 28, 29])
    expect(group.west).toBe(2)
    expect(group.east).toBe(5)
    expect(group.north).toBe(3)
    expect(group.south).toBe(3)
  })

  it('classifies a straight three without a special', () => {
    const group = classify({ '3,1': 'B', '3,2': 'B', '3,3': 'B' })
    expect(group.pattern).toBe(3)
    expect(group.special).toBeUndefined()
    expect(group.cells).toEqual([25, 26, 27])
  })

  it('classifies a 4x3 intersection as T/L Wrapped rather than a stripe', () => {
    const group = classify({ '1,2': 'G', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '2,2': 'B', '4,2': 'B' })
    expect(group.pattern).toBe('torl')
    expect(group.special).toBe('wrapped')
    expect(group.cells).toEqual([18, 25, 26, 27, 28, 34])
    expect(group.intersections).toEqual([26])
  })

  it('checks five before T/L and consumes five-line anchor cells while lower-priority anchors may still match', () => {
    const fixture = createFixture({
      layout: sparseLayout({ '1,1': 'B', '2,1': 'B', '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }),
    })
    const found = groups(fixture.game.board, 8)
    expect(found.map(group => ({ pattern: group.pattern, special: group.special, anchor: group.intersections, cells: group.cells }))).toEqual([
      { pattern: 5, special: 'bomb', anchor: [24], cells: [24, 25, 26, 27, 28] },
      { pattern: 3, special: undefined, anchor: [9], cells: [9, 17, 25] },
    ])
  })

  it('classifies a square with a three-line as Fish', () => {
    const group = classify({ '1,2': 'G', '4,2': 'G', '2,2': 'B', '2,3': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' })
    expect(group.pattern).toBe('fish')
    expect(group.special).toBe('fish')
    expect(group.cells).toEqual([18, 19, 26, 27, 28])
    expect(group.intersections).toEqual([])
  })

  it('keeps four-line precedence over a square extension', () => {
    const group = classify({ '1,2': 'G', '4,2': 'G', '2,2': 'B', '2,3': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.pattern).toBe(4)
    expect(group.special).toBe('vertical')
    expect(group.cells).toEqual([26, 27, 28, 29])
  })

  it('keeps five-line precedence over a square extension', () => {
    const group = classify({ '1,2': 'G', '4,2': 'G', '2,2': 'B', '2,3': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.pattern).toBe(5)
    expect(group.special).toBe('bomb')
  })

  it('classifies a 2x3 block with overlapping squares as one Fish group', () => {
    const group = classify({ '1,2': 'G', '2,2': 'B', '2,3': 'B', '2,4': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '4,2': 'G' })
    expect(group.pattern).toBe('fish')
    expect(group.special).toBe('fish')
    expect(group.cells).toEqual([18, 19, 20, 26, 27, 28])
  })

  it('classifies a 3x3 block as unmerged overlapping T/L matches in scan order', () => {
    const fixture = createFixture({
      layout: sparseLayout({
        '2,2': 'B', '2,3': 'B', '2,4': 'B',
        '3,2': 'B', '3,3': 'B', '3,4': 'B',
        '4,2': 'B', '4,3': 'B', '4,4': 'B',
      }),
    })
    const found = groups(fixture.game.board, 8)
    expect(found.map(group => ({ pattern: group.pattern, special: group.special, anchor: group.intersections, cells: group.cells }))).toEqual([
      { pattern: 'torl', special: 'wrapped', anchor: [18], cells: [18, 19, 20, 26, 34] },
      { pattern: 'torl', special: 'wrapped', anchor: [27], cells: [19, 26, 27, 28, 35] },
      { pattern: 'torl', special: 'wrapped', anchor: [36], cells: [20, 28, 34, 35, 36] },
    ])
  })

  it('classifies a 3x2 block with two overlapping squares as one Fish group before a plain three', () => {
    const group = classify({ '1,2': 'G', '1,3': 'G', '2,2': 'B', '2,3': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'G', '4,2': 'B', '4,3': 'B', '5,2': 'G', '5,3': 'G' })
    expect(group.pattern).toBe('fish')
    expect(group.special).toBe('fish')
    expect(group.cells).toEqual([18, 19, 26, 27, 34, 35])
  })

  it('keeps disjoint adjacent triples as separate groups without specials', () => {
    const fixture = createFixture({
      layout: sparseLayout({
        '2,0': 'R', '2,1': 'R', '2,2': 'R',
        '3,0': 'G', '3,1': 'G', '3,2': 'G',
      }),
    })
    const found = groups(fixture.game.board, 8)
    expect(found).toHaveLength(2)
    expect(found.map(group => group.special)).toEqual([undefined, undefined])
  })

  it('resolves overlapping Flash match groups immediately without movers', () => {
    const fixture = createFixture({
      layout: sparseLayout({
        '1,1': 'B', '2,1': 'B',
        '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B',
      }),
    })
    expect(groups(fixture.game.board, 8).map(group => group.pattern)).toEqual([5, 3])
    const resolved = resolveMatches(fixture.resolution)
    expect(resolved.matchContext.deferred.size).toBe(0)
    expect(resolved.game.board.filter(occupant => occupant?.special === 'bomb')).toHaveLength(1)
    expect(resolved.game.board[fixture.index(1, 1)]).toBeNull()
    expect(resolved.game.board[fixture.index(2, 1)]).toBeNull()
  })
})
