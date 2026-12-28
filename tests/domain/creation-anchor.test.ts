import { describe, expect, it } from 'vitest'

import { chooseCreationAnchor } from '../../src/domain/creation-anchor'
import { createSwapDescriptor } from '../../src/domain/interaction'
import { resolveMatches } from '../../src/domain/match-resolution'
import { deriveItemRng } from '../../src/domain/random'
import { boardLayout, createFixture } from './fixtures'

function swapDescriptor(firstIndex: number, secondIndex: number) {
  return createSwapDescriptor({
    first: { index: firstIndex, id: 1 },
    second: { index: secondIndex, id: 2 },
  })
}

describe('[reference-conformance] Flash creation-anchor selection', () => {
  it('selects the first eligible ordered cell matching either swapped coordinate', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const overlay = fixture.game.overlay.map(() => 0)
    const pattern = { orderedCells: [10, 11, 12, 13] }
    const rng = deriveItemRng(12345)
    const result = chooseCreationAnchor(pattern, fixture.game.board, overlay, swapDescriptor(9, 12), new Set(), rng)
    expect(result.index).toBe(12)
    expect(result.rng).toEqual(rng)
  })

  it('does not depend on reversed gesture labels for the same physical swap', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const overlay = fixture.game.overlay.map(() => 0)
    const pattern = { orderedCells: [10, 11, 12, 13] }
    const forward = chooseCreationAnchor(pattern, fixture.game.board, overlay, swapDescriptor(9, 12), new Set(), deriveItemRng(12345))
    const reverse = chooseCreationAnchor(pattern, fixture.game.board, overlay, swapDescriptor(12, 9), new Set(), deriveItemRng(12345))
    expect(forward.index).toBe(12)
    expect(reverse.index).toBe(12)
  })

  it('shuffles matched cells with the explicit item RNG when neither swapped cell is eligible', () => {
    const fixture = createFixture({
      layout: boardLayout({ '1,2': 'B', '1,3': 'B', '1,4': 'B:w', '1,5': 'B' }),
    })
    const overlay = fixture.game.overlay.map(() => 0)
    const pattern = { orderedCells: [10, 11, 12, 13] }
    const expected: readonly (readonly [number, number])[] = [[12345, 11], [2, 10], [3, 13]]
    for (const [seed, anchor] of expected) {
      const result = chooseCreationAnchor(pattern, fixture.game.board, overlay, null, new Set(), deriveItemRng(seed))
      expect(result.index).toBe(anchor)
      expect(result.rng).not.toEqual(deriveItemRng(seed))
    }
  })

  it('consumes shuffle randomness even when no cell is eligible', () => {
    const fixture = createFixture({
      layout: boardLayout({ '1,2': 'B:v', '1,3': 'B:temp', '1,4': 'B:l', '1,5': 'B' }),
    })
    const overlay = fixture.game.overlay.map(() => 0)
    const pattern = { orderedCells: [10, 11, 12, 13] }
    const rng = deriveItemRng(12345)
    const excluded = new Set([13])
    const result = chooseCreationAnchor(pattern, fixture.game.board, overlay, null, excluded, rng)
    expect(result.index).toBeUndefined()
    expect(result.rng).not.toEqual(rng)
  })

  it('respects overlay, reservation and ineligible occupant predicates', () => {
    const fixture = createFixture({
      layout: boardLayout({ '1,2': 'B:v', '1,3': 'B:temp', '1,4': 'B:l', '1,5': 'B' }),
    })
    const overlay = fixture.game.overlay.map((_, index) => index === 13 ? 1 : 0)
    const pattern = { orderedCells: [10, 11, 12, 13] }
    expect(chooseCreationAnchor(pattern, fixture.game.board, overlay, null, new Set(), deriveItemRng(12345)).index).toBeUndefined()
    expect(chooseCreationAnchor(pattern, fixture.game.board, fixture.game.overlay.map(() => 0), null, new Set([13]), deriveItemRng(12345)).index).toBeUndefined()
    expect(chooseCreationAnchor(pattern, fixture.game.board, fixture.game.overlay.map(() => 0), null, new Set(), deriveItemRng(12345)).index).toBe(13)
  })
})

describe('[reference-conformance] Stripe orientation and anchor from lastSwap', () => {
  function fourFixture(lastSwap = null as ReturnType<typeof swapDescriptor> | null) {
    return createFixture({
      layout: boardLayout({ '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'G' }),
      seed: 12345,
      lastSwap,
    })
  }

  it('creates a row-clearing stripe for a horizontal swap', () => {
    const fixture = fourFixture(swapDescriptor(24, 25))
    const result = resolveMatches(fixture.resolution)
    expect(result.game.board[24]?.special).toBe('horizontal')
    expect(result.game.board[24]?.id).not.toBe(fixture.idAt(3, 0))
    expect(result.game.board.some(occupant => occupant?.id === fixture.idAt(3, 0))).toBe(false)
  })

  it('creates a column-clearing stripe for a vertical swap and for no previous swap', () => {
    const vertical = fourFixture(swapDescriptor(16, 24))
    const verticalResult = resolveMatches(vertical.resolution)
    expect(verticalResult.game.board[24]?.special).toBe('vertical')

    const none = fourFixture(null)
    const noneResult = resolveMatches(none.resolution)
    expect(noneResult.game.board.some(occupant => occupant?.special === 'vertical')).toBe(true)
  })

  it('does not consume item RNG when a swapped match cell is eligible', () => {
    const fixture = fourFixture(swapDescriptor(16, 24))
    const result = resolveMatches(fixture.resolution)
    expect(result.game.itemRng).toEqual(fixture.game.itemRng)
  })

  it('prefers an eligible stale swapped coordinate later in the ordered cells before shuffling', () => {
    const fixture = fourFixture(swapDescriptor(16, 27))
    const result = resolveMatches(fixture.resolution)
    expect(result.game.board[27]).toMatchObject({ special: 'vertical' })
    expect(result.game.itemRng).toEqual(fixture.game.itemRng)
  })
})
