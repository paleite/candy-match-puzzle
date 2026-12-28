import { describe, expect, it } from 'vitest'

import { submitBooster } from '../../src/domain/boosters'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import type { PresentationEffectEvent } from '../../src/domain/presentation'
import { PresentationDriver, type PresentationHost } from '../../src/presentation/driver'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { boardLayout, createFixture } from './fixtures'

const inventory = { hammer: 1, shuffle: 1, extraMoves: 1 } as const

function captureHost(shown: { event: PresentationEffectEvent; delay: number }[], moves: { occupantId: number; cell: number; duration: number }[] = []): PresentationHost {
  return {
    reconcile: () => undefined,
    snapOccupant: () => undefined,
    animateOccupant: (occupantId, cell, duration) => {
      moves.push({ occupantId, cell, duration })
      return null
    },
    animateSwap: () => null,
    showEffect: (event, _onComplete, delay = 0) => {
      shown.push({ event, delay })
      return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
    },
    terminalPresented: () => undefined,
  }
}

describe('[reference-conformance] Booster presentation events', () => {
  it('emits explicit Extra Moves feedback with the authoritative before/after counts', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const submission = submitBooster(fixture.resolution, { booster: 'extraMoves' }, inventory, gameplayRules)
    expect(submission.accepted).toBe(true)
    expect(submission.resolution.game.moves).toBe(fixture.game.moves + 3)
    expect(submission.resolution.presentation.events.at(-1)).toMatchObject({
      kind: 'booster',
      booster: 'extraMoves',
      phase: 'complete',
      amount: 3,
      movesBefore: fixture.game.moves,
      movesAfter: fixture.game.moves + 3,
    })
  })

  it('emits a shuffle movement plan that preserves occupant identities', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const submission = submitBooster(fixture.resolution, { booster: 'shuffle' }, inventory, gameplayRules)
    expect(submission.accepted).toBe(true)
    const events = submission.resolution.presentation.events
    expect(events.map(event => event.kind === 'booster' ? `${event.booster}:${event.phase}` : event.kind)).toEqual([
      'shuffle:activate',
      'shuffle:move',
      'shuffle:complete',
    ])
    const moveEvent = events[1]
    if (!moveEvent || moveEvent.kind !== 'booster' || moveEvent.booster !== 'shuffle' || moveEvent.phase !== 'move') throw new Error('Expected shuffle move event')
    expect(moveEvent.moves.length).toBeGreaterThan(0)
    for (const move of moveEvent.moves) {
      expect(fixture.game.board[move.from]?.id).toBe(move.occupantId)
      expect(move.from).not.toBe(move.to)
    }
    const movedIds = new Set(moveEvent.moves.map(move => move.occupantId))
    expect(movedIds.size).toBe(moveEvent.moves.length)
    for (const move of moveEvent.moves) expect(submission.resolution.game.board[move.to]?.id).toBe(move.occupantId)
  })

  it('emits hammer activation, impact, damage and completion around the target', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const target = { index: fixture.index(0, 0), id: fixture.idAt(0, 0) }
    const submission = submitBooster(fixture.resolution, { booster: 'hammer', target }, inventory, gameplayRules)
    expect(submission.accepted).toBe(true)
    const relevant = submission.resolution.presentation.events.filter(event =>
      event.kind === 'booster'
      || (event.kind === 'damage' && event.cells.includes(target.index)),
    )
    expect(relevant.slice(0, 4).map(event => event.kind === 'booster' ? `${event.booster}:${event.phase}` : event.kind)).toEqual([
      'hammer:activate',
      'hammer:impact',
      'damage',
      'hammer:complete',
    ])
    expect(submission.resolution.game.board[target.index]?.id).not.toBe(target.id)
  })
})

describe('[reference-conformance] Booster presentation scheduling', () => {
  it('schedules hammer marking, impact, destruction and completion on one anticipation clock', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const target = { index: fixture.index(0, 0), id: fixture.idAt(0, 0) }
    const submission = submitBooster(fixture.resolution, { booster: 'hammer', target }, inventory, gameplayRules)
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const cues: { sound: string; delay: number }[] = []
    const driver = new PresentationDriver({
      ...captureHost(shown),
      cueSound: (sound, delay) => { cues.push({ sound, delay }); return null },
    }, PRESENTATION_TIMING, () => 0)
    driver.update({ generation: 1, log: submission.resolution.presentation, snapshot: { game: submission.resolution.game, moving: new Set(), selected: null } })
    const hammer = shown.filter(entry => entry.event.kind === 'booster' && entry.event.booster === 'hammer')
    expect(hammer.map(entry => entry.event.kind === 'booster' ? entry.event.phase : '')).toEqual(['activate', 'impact', 'complete'])
    expect(hammer[0]?.delay).toBe(0)
    expect(hammer[1]?.delay).toBeCloseTo(0.32, 8)
    expect(hammer[2]?.delay).toBeCloseTo(0.58, 8)
    const damage = shown.find(entry => entry.event.kind === 'damage' && entry.event.cells.includes(target.index))
    expect(damage?.delay).toBeCloseTo(0.32, 8)
    expect(damage?.event).toMatchObject({ layers: [{ index: target.index, jelly: 0, frosting: 0, chocolate: false, overlay: 0 }] })
    expect(cues).toEqual([{ sound: 'sfx-ui-click', delay: 0 }, { sound: 'sfx-match', delay: 0.32 }])
    driver.dispose()
  })

  it('animates every shuffle move for the shuffle duration instead of generic move time', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const submission = submitBooster(fixture.resolution, { booster: 'shuffle' }, inventory, gameplayRules)
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const moves: { occupantId: number; cell: number; duration: number }[] = []
    const cues: { sound: string; delay: number }[] = []
    const host: PresentationHost = {
      ...captureHost(shown),
      cueSound: (sound, delay) => { cues.push({ sound, delay }); return null },
      animateOccupant: (occupantId, cell, duration) => {
        if (duration !== PRESENTATION_TIMING.reshuffleSeconds) return null
        moves.push({ occupantId, cell, duration })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
    }
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => 0)
    driver.update({ generation: 1, log: submission.resolution.presentation, snapshot: { game: submission.resolution.game, moving: new Set(), selected: null } })
    const moveEvent = shown.find(entry => entry.event.kind === 'booster' && entry.event.booster === 'shuffle' && entry.event.phase === 'move')
    expect(shown.map(entry => [entry.event.kind === 'booster' && entry.event.phase, entry.delay])).toEqual([['activate', 0], ['move', 0], ['complete', 0.42]])
    expect(cues).toEqual([{ sound: 'sfx-ui-click', delay: 0 }, { sound: 'sfx-swap', delay: 0 }])
    if (!moveEvent || moveEvent.event.kind !== 'booster' || moveEvent.event.booster !== 'shuffle' || moveEvent.event.phase !== 'move') throw new Error('Expected shuffle move effect')
    expect(moves).toHaveLength(moveEvent.event.moves.length)
    expect(moves.every(move => move.duration === PRESENTATION_TIMING.reshuffleSeconds)).toBe(true)
    driver.dispose()
  })

  it('presents Extra Moves feedback immediately', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const submission = submitBooster(fixture.resolution, { booster: 'extraMoves' }, inventory, gameplayRules)
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const cues: { sound: string; delay: number }[] = []
    const driver = new PresentationDriver({
      ...captureHost(shown),
      cueSound: (sound, delay) => { cues.push({ sound, delay }); return null },
    }, PRESENTATION_TIMING, () => 0)
    driver.update({ generation: 1, log: submission.resolution.presentation, snapshot: { game: submission.resolution.game, moving: new Set(), selected: null } })
    expect(shown).toHaveLength(1)
    expect(shown[0]?.delay).toBe(0)
    expect(shown[0]?.event).toMatchObject({ kind: 'booster', booster: 'extraMoves', phase: 'complete' })
    expect(cues).toEqual([{ sound: 'sfx-ui-click', delay: 0 }])
    driver.dispose()
  })
})
