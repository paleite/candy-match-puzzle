import { describe, expect, it } from 'vitest'

import { gameplayRules } from '../../src/domain/gameplay-rules'
import { startWave } from '../../src/domain/match-wave'
import { advanceResolution, type Resolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, digitGrid, type Fixture, flagGrid, makeTopology, withEvents } from './fixtures'

function armedEffectState(fixture: Fixture): Resolution {
  const armed = fixture.game.board.find(occupant => occupant?.armed)
  if (!armed) throw new Error('Fixture must place an armed wrapped candy')
  const started = startWave(fixture.resolution, 'command')
  return withEvents(
    started.state,
    { tick: 0, phase: 'transport', payload: { kind: 'transport' } },
    { tick: 1, phase: 'effect', payload: { kind: 'effect', occupantId: armed.id, radius: 1, causes: [], waveId: started.wave.id } },
  )
}

function wrappedAnchors(state: Resolution): number[] {
  return state.presentation.events.flatMap(event => event.kind === 'special' && event.special === 'wrapped' ? [event.anchor] : [])
}

describe('[reference-conformance] P1 Wrapped second-blast timing', () => {
  it('waits for a one-cell fall to settle before the second blast', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,3': 'P:a',
        '4,3': '.',
      }),
    })
    const state = advanceResolution(armedEffectState(fixture), 4, gameplayRules)
    expect(wrappedAnchors(state)).toContain(35)
    expect(wrappedAnchors(state)).toEqual([35])
  })

  it('waits for a multi-cell fall through intermediate transport destinations', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,3': 'P:a',
        '1,3': '.',
        '2,3': '.',
        '3,3': '.',
      }),
    })
    const state = advanceResolution(armedEffectState(fixture), 6, gameplayRules)
    expect(wrappedAnchors(state)).toContain(27)
    expect(wrappedAnchors(state)).toEqual([27])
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
      layout: boardLayout({ '1,2': 'P:a', '2,3': '.' }),
      level: { topology, jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')), frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')), chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')), licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')) },
    })
    const state = advanceResolution(armedEffectState(fixture), 4, gameplayRules)
    expect(wrappedAnchors(state)).toContain(19)
    expect(wrappedAnchors(state)).toEqual([19])
  })

  it('settles two moving armed Wrapped candies independently before their second blasts', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,1': 'P:a', '1,1': '.', '2,1': '.', '3,1': '.',
        '0,6': 'P:a', '1,6': '.', '2,6': '.', '3,6': '.',
      }),
    })
    const armed = fixture.game.board.flatMap(occupant => occupant?.armed ? [occupant] : [])
    expect(armed).toHaveLength(2)
    const started = startWave(fixture.resolution, 'command')
    const state = withEvents(
      started.state,
      { tick: 0, phase: 'transport', payload: { kind: 'transport' } },
      ...armed.map(occupant => ({ tick: 1, phase: 'effect' as const, payload: { kind: 'effect' as const, occupantId: occupant.id, radius: 1, causes: [], waveId: started.wave.id } })),
    )
    const result = advanceResolution(state, 8, gameplayRules)
    expect(wrappedAnchors(result).sort((first, second) => first - second)).toEqual([25, 30])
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
      layout: boardLayout({ '1,2': 'P:a', '5,4': '.' }),
      level: { topology, jelly: digitGrid(Array.from({ length: 8 }, () => '00000000')), frosting: digitGrid(Array.from({ length: 8 }, () => '00000000')), chocolate: flagGrid(Array.from({ length: 8 }, () => '00000000')), licorice: flagGrid(Array.from({ length: 8 }, () => '00000000')) },
    })
    const state = advanceResolution(armedEffectState(fixture), 4, gameplayRules)
    expect(wrappedAnchors(state)).toContain(44)
    expect(wrappedAnchors(state)).toEqual([44])
  })
})
