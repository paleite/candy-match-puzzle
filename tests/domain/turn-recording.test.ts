import { describe, expect, it } from 'vitest'

import type { PresentationEvent } from '../../src/domain/presentation'
import { type RecordingState, resolveBoosterTurn, resolveSwapTurn, type TurnRecording } from '../../src/domain/recording'
import { boardLayout, createFixture, type Fixture } from './fixtures'

const inventory = { hammer: 1, shuffle: 1, extraMoves: 1 } as const

type MutableState = {
  occupants: Map<number, { id: number; cell: number; appearance: RecordedAppearance }>
  layers: { jelly: number[]; frosting: number[]; chocolate: boolean[]; overlay: number[] }
  hud: RecordingState['hud']
}

type RecordedAppearance = RecordingState['occupants'][number]['appearance']

function canonical(state: RecordingState): RecordingState {
  return {
    occupants: [...state.occupants].sort((first, second) => first.id - second.id),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function reconstruct(recording: TurnRecording): RecordingState {
  const occupants = new Map(recording.initial.occupants.map(occupant => [occupant.id, { id: occupant.id, cell: occupant.cell, appearance: { ...occupant.appearance } }]))
  const layers = {
    jelly: [...recording.initial.layers.jelly],
    frosting: [...recording.initial.layers.frosting],
    chocolate: [...recording.initial.layers.chocolate],
    overlay: [...recording.initial.layers.overlay],
  }
  let hud: RecordingState['hud'] = { ...recording.initial.hud }
  const seen = new Set<string>()
  let previousTick = -Infinity

  const applyEvent = (event: PresentationEvent): void => {
    switch (event.kind) {
      case 'swap': {
        if (!event.accepted) return
        const first = occupants.get(event.command.first.id)
        const second = occupants.get(event.command.second.id)
        expect(first?.cell).toBe(event.command.first.index)
        expect(second?.cell).toBe(event.command.second.index)
        if (!first || !second) throw new Error('Swap references missing occupant')
        first.cell = event.command.second.index
        second.cell = event.command.first.index
        return
      }
      case 'move': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.from)
        if (!occupant) throw new Error('Move references missing occupant')
        occupant.cell = event.to
        return
      }
      case 'remove': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.cell)
        occupants.delete(event.occupantId)
        return
      }
      case 'spawn': {
        expect(occupants.has(event.occupantId)).toBe(false)
        occupants.set(event.occupantId, {
          id: event.occupantId,
          cell: event.cell,
          appearance: {
            color: event.color,
            ...(event.special ? { special: event.special } : {}),
            ...(event.licorice ? { licorice: true as const } : {}),
            ...(event.temporary ? { temporary: event.temporary } : {}),
          },
        })
        return
      }
      case 'creation': {
        // Native ConfigureBoardItem reconfigures the matched anchor in place:
        // the occupant ID persists and its appearance changes to the special.
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.anchor)
        if (!occupant) throw new Error('Creation references missing occupant')
        occupant.appearance = { color: event.color, special: event.special }
        return
      }
      case 'conversion': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.anchor)
        if (!occupant) throw new Error('Conversion references missing occupant')
        occupant.appearance = { ...occupant.appearance, color: event.color, special: event.special }
        return
      }
      case 'layer': {
        layers.jelly[event.index] = event.jelly
        layers.frosting[event.index] = event.frosting
        layers.chocolate[event.index] = event.chocolate
        layers.overlay[event.index] = event.overlay
        return
      }
      case 'hud': {
        hud = { score: event.score, moves: event.moves, remaining: event.remaining, status: event.status }
        return
      }
      case 'damage':
      case 'combo':
      case 'special':
      case 'booster':
        return
    }
  }

  for (const event of recording.events) {
    expect(seen.has(event.id)).toBe(false)
    expect(event.tick).toBeGreaterThanOrEqual(previousTick)
    previousTick = event.tick
    for (const cause of event.causes) expect(seen.has(cause)).toBe(true)
    seen.add(event.id)
    applyEvent(event)
  }
  const state: MutableState = { occupants, layers, hud }
  return canonical({ occupants: [...state.occupants.values()], layers: state.layers, hud: state.hud })
}

function swap(fixture: Fixture, first: readonly [number, number], second: readonly [number, number]): TurnRecording {
  return resolveSwapTurn(fixture.game, {
    first: { index: fixture.index(first[0], first[1]), id: fixture.idAt(first[0], first[1]) },
    second: { index: fixture.index(second[0], second[1]), id: fixture.idAt(second[0], second[1]) },
  }).recording
}

function assertIntegrity(recording: TurnRecording): void {
  expect(reconstruct(recording)).toEqual(canonical(recording.final))
  const ids = new Set(recording.events.map(event => event.id))
  expect(ids.size).toBe(recording.events.length)
  const seen = new Set<string>()
  for (const event of recording.events) {
    for (const cause of event.causes) expect(seen.has(cause)).toBe(true)
    seen.add(event.id)
  }
}

const bombFixture = createFixture({ layout: boardLayout({ '0,0': 'P:b', '0,1': 'P:h', '3,3': 'P' }), seed: 5 })
const wrappedFixture = createFixture({ layout: boardLayout({ '3,1': 'P:w', '3,2': 'P:h' }), seed: 7 })
const hammerFixture = createFixture({ layout: boardLayout(), seed: 11 })
const shuffleFixture = createFixture({ layout: boardLayout(), seed: 13 })
const extraFixture = createFixture({ layout: boardLayout(), seed: 17 })

describe('TurnRecording contract', () => {
  it('reconstructs the final state from structural deltas for a cascade', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,1': 'P', '3,2': 'P:h', '3,3': 'G', '2,3': 'P' }), seed: 3 })
    const original = structuredClone(fixture.game)
    const recording = swap(fixture, [3, 3], [2, 3])
    expect(fixture.game).toEqual(original)
    expect(recording.events.length).toBeGreaterThan(0)
    assertIntegrity(recording)
  })

  it('is deterministic for identical inputs', () => {
    const first = swap(bombFixture, [0, 0], [0, 1])
    const second = swap(bombFixture, [0, 0], [0, 1])
    expect(second).toEqual(first)
  })

  it('keeps unique IDs and valid causal references across specials and boosters', () => {
    const recordings: TurnRecording[] = [
      swap(bombFixture, [0, 0], [0, 1]),
      swap(wrappedFixture, [3, 1], [3, 2]),
    ]
    const hammer = resolveBoosterTurn(hammerFixture.game, { booster: 'hammer', target: { index: hammerFixture.index(0, 0), id: hammerFixture.idAt(0, 0) } }, inventory)
    if (hammer.accepted) recordings.push(hammer.recording)
    const shuffle = resolveBoosterTurn(shuffleFixture.game, { booster: 'shuffle' }, inventory)
    if (shuffle.accepted) recordings.push(shuffle.recording)
    const extra = resolveBoosterTurn(extraFixture.game, { booster: 'extraMoves' }, inventory)
    if (extra.accepted) recordings.push(extra.recording)
    expect(recordings).toHaveLength(5)
    for (const recording of recordings) assertIntegrity(recording)
  })
})
