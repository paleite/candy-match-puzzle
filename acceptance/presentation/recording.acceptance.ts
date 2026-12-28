import { describe, expect, it } from 'vitest'

import { createGame, size } from '../../src/domain/core'
import { validateCommand } from '../../src/domain/interaction'
import { projectRecordingState, resolveBoosterTurn, resolveSwapTurn, type TurnRecording } from '../../src/domain/recording'
import { levels } from '../../src/levels/campaign'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { names } from './contract'
import { resolveFixture } from './fixtures'
import { canonical, reconstruct, validate } from './oracle'
import { adapter } from './repository-adapter'

function assertRecordingIntegrity(recording: TurnRecording): void {
  expect(reconstruct(recording)).toEqual(canonical(recording.final))
  const ids = new Set<string>()
  let previousSequence = -1
  let previousTick = -Infinity
  for (const event of recording.events) {
    expect(ids.has(event.id)).toBe(false)
    expect(event.id).toBe(`e${event.sequence}`)
    expect(event.sequence).toBeGreaterThan(previousSequence)
    expect(event.tick).toBeGreaterThanOrEqual(previousTick)
    for (const cause of event.causes) expect(ids.has(cause), `cause ${cause} precedes ${event.id}`).toBe(true)
    ids.add(event.id)
    previousSequence = event.sequence
    previousTick = event.tick
  }
  const occupantIds = new Set(recording.initial.occupants.map(occupant => occupant.id))
  expect(occupantIds.size).toBe(recording.initial.occupants.length)
  const cells = new Set(recording.initial.occupants.map(occupant => occupant.cell))
  expect(cells.size).toBe(recording.initial.occupants.length)
}

function firstLegalSwap(game: ReturnType<typeof createGame>) {
  for (let index = 0; index < size * size; index++) {
    const first = game.board[index]
    if (!first) continue
    for (const secondIndex of [index % size < size - 1 ? index + 1 : -1, index + size < game.board.length ? index + size : -1]) {
      if (secondIndex < 0) continue
      const second = game.board[secondIndex]
      if (!second) continue
      const command = { first: { index, id: first.id }, second: { index: secondIndex, id: second.id } }
      if (validateCommand(game, new Set(), command, size)) return command
    }
  }
  return null
}

describe('turn recording acceptance', () => {
  it.each(names)('records fixture %s completely, causally and deterministically', name => {
    const recording = resolveFixture(name)
    expect(resolveFixture(name)).toEqual(recording)
    assertRecordingIntegrity(recording)
    expect(recording.events.length).toBeGreaterThan(0)
    expect(recording.initial).toEqual(canonical(recording.initial))
    const before = structuredClone(recording)
    const plan = adapter.plan(recording, PRESENTATION_TIMING)
    validate(recording, plan)
    expect(recording).toEqual(before)
    const projected = projectRecordingState(createGame(1, levels[0]))
    expect(projected.occupants.length).toBeGreaterThan(0)
  })

  it('records every fixture with immutable initial and final states', () => {
    for (const name of names) {
      const recording = resolveFixture(name)
      const initialHud = { ...recording.initial.hud }
      const finalHud = { ...recording.final.hud }
      const plan = adapter.plan(recording, PRESENTATION_TIMING)
      validate(recording, plan)
      expect(recording.initial.hud).toEqual(initialHud)
      expect(recording.final.hud).toEqual(finalHud)
    }
  })

  it('reconstructs and validates multiple seeded production turns per seed', () => {
    let acceptedTurns = 0
    for (const seed of [1, 2, 3, 5, 8, 13]) {
      let game = createGame(seed, levels[0])
      for (let turn = 0; turn < 2; turn++) {
        if (game.status !== 'playing') break
        const command = firstLegalSwap(game)
        if (!command) break
        const resolved = resolveSwapTurn(game, command)
        const recording = resolved.recording
        assertRecordingIntegrity(recording)
        const plan = adapter.plan(recording, PRESENTATION_TIMING)
        validate(recording, plan)
        expect(plan.operations.length).toBe(recording.events.length)
        game = resolved.game
        acceptedTurns++
      }
      if (game.status === 'playing') {
        const booster = resolveBoosterTurn(game, { booster: 'extraMoves' }, { hammer: 1, shuffle: 1, extraMoves: 1 })
        expect(booster.accepted).toBe(true)
        if (booster.accepted) {
          assertRecordingIntegrity(booster.recording)
          validate(booster.recording, adapter.plan(booster.recording, PRESENTATION_TIMING))
        }
      }
    }
    expect(acceptedTurns).toBeGreaterThanOrEqual(6)
  })
})
