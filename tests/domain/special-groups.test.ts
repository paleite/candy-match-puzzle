import { describe, expect, it } from 'vitest'

import { groups } from '../../src/domain/specials'
import { boardLayout, createFixture } from './fixtures'

function classify(overrides: Readonly<Record<string, string>>) {
  const fixture = createFixture({ layout: boardLayout(overrides) })
  const found = groups(fixture.game.board, 8)
  expect(found).toHaveLength(1)
  return found[0]!
}

describe('[characterization] P1 match classification and overlapping formations', () => {
  it('classifies a six-line as a Color Bomb', () => {
    const group = classify({ '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.special).toBe('bomb')
    expect(group.cells).toHaveLength(6)
  })

  it('classifies a three-line plus as Wrapped', () => {
    const group = classify({ '3,2': 'B', '3,3': 'B', '3,4': 'B', '2,3': 'B', '4,3': 'B' })
    expect(group.special).toBe('wrapped')
    expect(group.intersections).toEqual([27])
  })

  it('classifies a 4x3 intersection as Wrapped rather than a stripe', () => {
    const group = classify({ '1,2': 'G', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '2,2': 'B', '4,2': 'B' })
    expect(group.special).toBe('wrapped')
    expect(group.cells).toHaveLength(6)
    expect(group.intersections).toEqual([26])
  })

  it('classifies a 5x3 intersection as a Color Bomb', () => {
    const group = classify({ '1,1': 'B', '2,1': 'B', '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' })
    expect(group.special).toBe('bomb')
    expect(group.intersections).toEqual([25])
  })

  it('classifies a square with a three-line as Fish', () => {
    const group = classify({ '1,2': 'G', '4,2': 'G', '2,2': 'B', '2,3': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' })
    expect(group.special).toBe('fish')
    expect(group.cells).toEqual([18, 19, 26, 27, 28])
    expect(group.intersections).toEqual([])
  })

  it('keeps stripe precedence for a square with a four-line', () => {
    const group = classify({ '1,2': 'G', '4,2': 'G', '2,2': 'B', '2,3': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.special).toBe('vertical')
  })

  it('keeps Color Bomb precedence for a square with a five-line', () => {
    const group = classify({ '1,2': 'G', '4,2': 'G', '2,2': 'B', '2,3': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' })
    expect(group.special).toBe('bomb')
  })

  it('classifies a 2x3 block with overlapping squares as one Fish group', () => {
    const group = classify({ '1,2': 'G', '2,2': 'B', '2,3': 'B', '2,4': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '4,2': 'G' })
    expect(group.special).toBe('fish')
    expect(group.cells).toEqual([18, 19, 20, 26, 27, 28])
  })

  it('classifies a 3x3 block as Wrapped', () => {
    const group = classify({
      '1,2': 'G',
      '2,2': 'B', '2,3': 'B', '2,4': 'B',
      '3,2': 'B', '3,3': 'B', '3,4': 'B',
      '4,2': 'B', '4,3': 'B', '4,4': 'B',
    })
    expect(group.special).toBe('wrapped')
    expect(group.cells).toHaveLength(9)
    expect(group.intersections).toHaveLength(9)
  })

  it('classifies a 3x2 block with two overlapping squares as one Fish group', () => {
    const group = classify({ '1,2': 'G', '1,3': 'G', '2,2': 'B', '2,3': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'G', '4,2': 'B', '4,3': 'B', '5,2': 'G', '5,3': 'G' })
    expect(group.special).toBe('fish')
    expect(group.cells).toEqual([18, 19, 26, 27, 34, 35])
  })

  it('keeps disjoint adjacent triples as separate groups without specials', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '2,0': 'R', '2,1': 'R', '2,2': 'R',
        '3,0': 'G', '3,1': 'G', '3,2': 'G',
      }),
    })
    const found = groups(fixture.game.board, 8)
    expect(found).toHaveLength(2)
    expect(found.map(group => group.special)).toEqual([undefined, undefined])
  })
})
