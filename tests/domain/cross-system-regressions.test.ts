import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { advanceResolution, createResolution } from '../../src/domain/resolution'
import { createFixture, withPendingArrival } from './fixtures'

const DEADLOCK = [
  'R B G Y R B G Y',
  'B G Y R B G Y R',
  'G Y R B G Y R B',
  'Y R B G Y R B G',
  'R B G Y R B G Y',
  'B G Y R B G Y R',
  'G Y R B G Y R B',
  'Y R B G Y R B G',
] as const

function deadlockWith(overrides: Readonly<Record<string, string>>): string[] {
  const grid = DEADLOCK.map(row => row.split(' '))
  for (const [key, token] of Object.entries(overrides)) {
    const [rowText, columnText] = key.split(',')
    grid[Number(rowText)]![Number(columnText)] = token
  }
  return grid.map(row => row.join(' '))
}

describe('[architectural-invariant] permanent cross-system regression scenarios', () => {
  it('simultaneously creates a Fish from a square and a Striped from a four-line without identity collisions', () => {
    const layout = deadlockWith({
      '0,1': 'R',
      '1,0': 'R',
      '1,1': 'R',
      '4,0': 'B',
      '4,1': 'B',
      '4,2': 'B',
      '4,3': 'B',
    })
    const fixture = createFixture({ layout, seed: 7 })
    expect(fixture.game.board[0]?.id).toBeDefined()
    const beforeNextId = fixture.game.nextId
    const result = resolveMatches(createResolution(fixture.game), { causes: [0] })
    const creations = result.presentation.events.filter(event => event.kind === 'creation')
    expect(creations).toHaveLength(2)
    const specials = creations.map(event => event.special)
    expect(specials).toContain('fish')
    expect(specials.some(special => special === 'horizontal' || special === 'vertical')).toBe(true)
    expect(new Set(creations.map(event => event.occupantId)).size).toBe(2)
    for (const creation of creations) {
      expect(result.game.board[creation.anchor]).toMatchObject({ id: creation.occupantId, special: creation.special })
      expect(creation.occupantId).toBe(fixture.game.board[creation.anchor]?.id)
    }
    expect(result.game.nextId).toBe(beforeNextId)
  })

  it('cancels a pending arrival when a Color Bomb blast hits a moving occupant', () => {
    const fixture = createFixture({
      layout: deadlockWith({ '4,3': 'B', '4,4': 'R:b' }),
      seed: 11,
    })
    const movingCell = fixture.index(4, 5)
    const movingId = fixture.idAt(4, 5)
    const base = createResolution(fixture.game)
    const state = withPendingArrival(base, movingId, movingCell, 2)
    const command = {
      first: { index: fixture.index(4, 4), id: fixture.idAt(4, 4) },
      second: { index: fixture.index(4, 3), id: fixture.idAt(4, 3) },
    }
    const accepted = acceptCommand(state, command)
    expect(accepted.moving.has(movingId)).toBe(false)
    expect(accepted.game.board.some(occupant => occupant?.id === movingId)).toBe(false)
    const settled = advanceResolution(accepted, 2, gameplayRules)
    expect(settled.game.board.some(occupant => occupant?.id === movingId)).toBe(false)
    expect(settled.moving.has(movingId)).toBe(false)
  })
})
