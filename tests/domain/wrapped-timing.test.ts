import { describe, expect, it } from 'vitest'

import { schedule } from '../../src/domain/event-queue'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { advanceResolution, type Resolution } from '../../src/domain/resolution'
import { ensureStabilityTick } from '../../src/domain/temporary-wrapped'
import { boardLayout, createFixture, digitGrid, flagGrid, makeTopology } from './fixtures'

function startTransport(fixture: ReturnType<typeof createFixture>): Resolution {
  let state: Resolution = { ...fixture.resolution, queue: schedule(fixture.resolution.queue, 0, 'transport', { kind: 'transport' }) }
  state = ensureStabilityTick(state, 0)
  return state
}

function wrappedAnchors(state: Resolution): number[] {
  return state.presentation.events.flatMap(event => event.kind === 'special' && event.special === 'wrapped' ? [event.anchor] : [])
}

function secondBlasts(state: Resolution) {
  return state.presentation.events.flatMap(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second' ? [event] : [])
}

const blankOverlay = {
  jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')),
  frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')),
  chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')),
  licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')),
}

describe('[reference-conformance] Wrapped temporary occupant stability countdown', () => {
  it('decrements only when the stored previous tick was reasonable-stable and never resets', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:temp' }) })
    const start = ensureStabilityTick(fixture.resolution, 0)
    const tick0 = advanceResolution(start, 0, gameplayRules)
    expect(tick0.game.board[fixture.index(3, 3)]?.temporary).toMatchObject({ countdown: 5 })
    const tick4 = advanceResolution(start, 4, gameplayRules)
    expect(tick4.game.board[fixture.index(3, 3)]?.temporary).toMatchObject({ countdown: 1 })
    expect(secondBlasts(tick4)).toHaveLength(0)
    const tick5 = advanceResolution(tick4, 5, gameplayRules)
    expect(secondBlasts(tick5)).toHaveLength(1)
    expect(secondBlasts(tick5)[0]).toMatchObject({ anchor: fixture.index(3, 3) })
    expect(tick5.game.board[fixture.index(3, 3)]).toBeNull()
  })

  it('pauses countdown while a one-cell fall is unstable and blasts at the settled position', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:temp', '4,3': '.' }) })
    const start = startTransport(fixture)
    const early = advanceResolution(start, 2, gameplayRules)
    expect(early.game.board.some(occupant => occupant?.temporary?.kind === 'wrapped')).toBe(true)
    const movingTemp = early.game.board.find(occupant => occupant?.temporary?.kind === 'wrapped')
    expect(movingTemp?.temporary).toMatchObject({ countdown: 5 })
    const settled = advanceResolution(early, 20, gameplayRules)
    expect(secondBlasts(settled)).toHaveLength(1)
    expect(wrappedAnchors(settled)).toContain(35)
    expect(wrappedAnchors(settled)).toEqual([35])
  })

  it('waits for a multi-cell fall through intermediate transport destinations', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,3': 'P:temp',
        '1,3': '.',
        '2,3': '.',
        '3,3': '.',
      }),
    })
    const settled = advanceResolution(startTransport(fixture), 20, gameplayRules)
    expect(secondBlasts(settled)).toHaveLength(1)
    expect(wrappedAnchors(settled)).toEqual([27])
  })

  it('waits for an explicit diagonal transport path to settle', () => {
    const playable = Array<boolean>(64).fill(false)
    playable[10] = true
    playable[19] = true
    const topology = makeTopology({
      playable,
      dispensers: [10],
      edges: [{ source: 10, destination: 19, kind: 'diagonal' }],
    })
    const fixture = createFixture({
      layout: boardLayout({ '1,2': 'P:temp', '2,3': '.' }),
      level: { topology, ...blankOverlay },
    })
    const settled = advanceResolution(startTransport(fixture), 20, gameplayRules)
    expect(secondBlasts(settled)).toHaveLength(1)
    expect(wrappedAnchors(settled)).toEqual([19])
  })

  it('settles two moving temporary wrapped occupants independently before their second blasts', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,1': 'P:temp', '1,1': '.', '2,1': '.', '3,1': '.',
        '0,6': 'P:temp', '1,6': '.', '2,6': '.', '3,6': '.',
      }),
    })
    expect(fixture.game.board.filter(occupant => occupant?.temporary?.kind === 'wrapped')).toHaveLength(2)
    const settled = advanceResolution(startTransport(fixture), 20, gameplayRules)
    expect(secondBlasts(settled)).toHaveLength(2)
    expect(wrappedAnchors(settled).sort((first, second) => first - second)).toEqual([25, 30])
  })

  it('waits for a portal transport path to settle', () => {
    const playable = Array<boolean>(64).fill(false)
    playable[10] = true
    playable[44] = true
    const topology = makeTopology({
      playable,
      dispensers: [10],
      edges: [{ source: 10, destination: 44, kind: 'portal' }],
    })
    const fixture = createFixture({
      layout: boardLayout({ '1,2': 'P:temp', '5,4': '.' }),
      level: { topology, ...blankOverlay },
    })
    const settled = advanceResolution(startTransport(fixture), 20, gameplayRules)
    expect(secondBlasts(settled)).toHaveLength(1)
    expect(wrappedAnchors(settled)).toEqual([44])
  })
})
