import { describe, expect, it } from 'vitest'

import { resolveMatches } from '../../src/domain/match-resolution'
import { chooseCreationAnchor } from '../../src/domain/match-wave'
import { boardLayout, createFixture } from './fixtures'

describe('[characterization] P1 special creation anchors', () => {
  it('prefers the requested swap destination order within the pattern', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const pattern = { cells: [10, 11, 12], intersections: [] }
    expect(chooseCreationAnchor(pattern, [12, 10], fixture.game.board, fixture.game.overlay, new Set())).toBe(12)
  })

  it('falls back to the preferred source when the destination is outside the pattern', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const pattern = { cells: [10, 11, 12], intersections: [] }
    expect(chooseCreationAnchor(pattern, [9, 10], fixture.game.board, fixture.game.overlay, new Set())).toBe(10)
  })

  it('prefers an eligible intersection over other matched cells', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const overlay = fixture.game.overlay.map((value, index) => index === 27 ? 1 : value)
    const pattern = { cells: [19, 26, 27, 28, 35], intersections: [27, 28] }
    expect(chooseCreationAnchor(pattern, [], fixture.game.board, overlay, new Set())).toBe(28)
  })

  it('skips special, armed, licorice, overlay and reserved cells', () => {
    const fixture = createFixture({ layout: boardLayout({ '1,2': 'B:v', '1,3': 'B:a', '1,4': 'B:l', '1,5': 'B' }) })
    const overlayFree = fixture.game.overlay.map(() => 0)
    const pattern = { cells: [10, 11, 12, 13], intersections: [] }
    expect(chooseCreationAnchor(pattern, [], fixture.game.board, overlayFree, new Set())).toBe(13)
    expect(chooseCreationAnchor(pattern, [], fixture.game.board, overlayFree, new Set([13]))).toBe(undefined)
    const overlayAtEligible = fixture.game.overlay.map((_, index) => index === 13 ? 1 : 0)
    expect(chooseCreationAnchor(pattern, [], fixture.game.board, overlayAtEligible, new Set())).toBe(undefined)
  })

  it('uses row-major top-left bias for cascade matches without preference', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const pattern = { cells: [10, 11, 12, 13], intersections: [] }
    expect(chooseCreationAnchor(pattern, [], fixture.game.board, fixture.game.overlay, new Set())).toBe(10)
  })

  it('creates a vertical stripe for a horizontal four-match and a horizontal stripe for a vertical four-match', () => {
    const horizontal = createFixture({
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }),
    })
    const horizontalResult = resolveMatches(horizontal.resolution, { preferredAnchors: [horizontal.index(3, 4), horizontal.index(3, 3)] })
    expect(horizontalResult.game.board[horizontal.index(3, 4)]?.special).toBe('vertical')

    const vertical = createFixture({
      layout: boardLayout({ '1,3': 'B', '2,3': 'B', '3,3': 'B', '4,3': 'B', '1,2': 'G', '1,4': 'G' }),
    })
    const verticalResult = resolveMatches(vertical.resolution, { preferredAnchors: [vertical.index(4, 3), vertical.index(3, 3)] })
    expect(verticalResult.game.board[vertical.index(4, 3)]?.special).toBe('horizontal')
  })
})
