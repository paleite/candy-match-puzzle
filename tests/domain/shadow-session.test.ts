import { describe, expect, it } from 'vitest'

import type { Game } from '../../src/domain/core'
import { drainResolution } from '../../src/domain/drain-resolution'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import type { SwapCommand } from '../../src/domain/interaction'
import { decodeIdleSamples, idleSamples } from '../../src/domain/lifecycle'
import {
  createResolution,
  enqueueCommand,
  type Resolution,
  type ResolutionOptions,
  shadowDiagnosticSession,
} from '../../src/domain/resolution'
import { groups } from '../../src/domain/specials'
import { boardLayout, createFixture, type Fixture } from './fixtures'

function command(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number): SwapCommand {
  return {
    first: { index: fixture.index(firstRow, firstColumn), id: fixture.idAt(firstRow, firstColumn) },
    second: { index: fixture.index(secondRow, secondColumn), id: fixture.idAt(secondRow, secondColumn) },
  }
}

function resolveTurn(game: Game, swap: SwapCommand, options?: ResolutionOptions): Resolution {
  return drainResolution(enqueueCommand(createResolution(game, options), swap), gameplayRules)
}

function swapBetween(game: Game, first: number, second: number): SwapCommand {
  const left = game.board[first]
  const right = game.board[second]
  if (!left || !right) throw new Error('Swap requires two occupants')
  return { first: { index: first, id: left.id }, second: { index: second, id: right.id } }
}

function matchingSwap(game: Game): SwapCommand | undefined {
  for (let index = 0; index < 64; index++) {
    const row = Math.floor(index / 8)
    const column = index % 8
    const neighbors = [
      ...(column < 7 ? [index + 1] : []),
      ...(row < 7 ? [index + 8] : []),
    ]
    for (const neighbor of neighbors) {
      const left = game.board[index]
      const right = game.board[neighbor]
      if (!left || !right || left.color === right.color) continue
      const board = [...game.board]
      board[index] = right
      board[neighbor] = left
      if (groups(board, 8).length > 0) return swapBetween(game, index, neighbor)
    }
  }
  return undefined
}

const SHADOW = { mode: 'shadow', threshold: 2 } as const

describe('[reference-conformance] shadow diagnostic sessions', () => {
  it('keeps the returned authoritative game baseline-identical and free of experimental fields', () => {
    const fixture = createFixture({
      layout: boardLayout({ '2,1': 'B', '2,2': 'R', '2,3': 'B', '2,4': 'B' }),
    })
    const swap = command(fixture, 2, 2, 2, 3)
    const baseline = resolveTurn(fixture.game, swap)
    const shadow = resolveTurn(fixture.game, swap, { matchEligibility: SHADOW })

    expect(shadow.game).toEqual(baseline.game)
    expect('matchEligibility' in shadow.game).toBe(false)
    expect('lifecycle' in shadow.game).toBe(false)
    expect('boardAllIdle' in shadow.game).toBe(false)
    expect(Object.keys(shadow.game).sort()).toEqual(Object.keys(baseline.game).sort())
    expect(shadow.presentation.events).toEqual(baseline.presentation.events)
    expect(shadow.game.itemRng).toEqual(baseline.game.itemRng)
    expect(shadow.matchEligibility.mode).toBe('shadow')
    expect(shadow.matchObservations.length).toBeGreaterThan(0)
  })

  it('does not let a shadow-mode resolution inherit or leak a cached board-idle flag', () => {
    const fixture = createFixture({ layout: boardLayout({ '2,2': 'B' }) })
    const baseline = resolveTurn(fixture.game, command(fixture, 2, 2, 2, 3))
    const shadow = resolveTurn(fixture.game, command(fixture, 2, 2, 2, 3), { matchEligibility: SHADOW })
    expect(shadow.game).toEqual(baseline.game)
    expect(shadow.boardAllIdle).toBe(shadow.boardAllIdle)
    expect(shadow.game.boardAllIdle).toBeUndefined()
    // A fresh shadow resolution constructed through the public entry point
    // starts back on baseline rather than carrying hidden shadow state.
    expect(createResolution(shadow.game).matchEligibility.mode).toBe('baseline')
  })

  it('continues shadow observations and diagnostic lifetime across turns through an explicit session', () => {
    const fixture = createFixture({
      layout: boardLayout({ '2,1': 'B', '2,2': 'R', '2,3': 'B', '2,4': 'B' }),
    })
    const firstSwap = command(fixture, 2, 2, 2, 3)
    const baseline1 = resolveTurn(fixture.game, firstSwap)
    const shadow1 = resolveTurn(fixture.game, firstSwap, { matchEligibility: SHADOW })
    expect(shadow1.game).toEqual(baseline1.game)

    const session1 = shadowDiagnosticSession(shadow1)
    expect(session1.matchEligibility).toEqual(SHADOW)
    expect(session1.observations).toEqual(shadow1.matchObservations)
    expect(session1.boardAllIdle).toBe(true)
    expect(session1.boardAllIdle).toBe(shadow1.boardAllIdle)

    // Explicitly construct the next resolution from the returned game and the
    // session: shadow configuration, cached idle state and idle lifecycle all
    // continue without writing diagnostic state into the game.
    const continued = createResolution(shadow1.game, { shadowSession: session1 })
    expect(continued.matchEligibility).toEqual(SHADOW)
    expect(continued.boardAllIdle).toBe(session1.boardAllIdle)
    expect(continued.matchObservations).toEqual(session1.observations)
    const stored = decodeIdleSamples(session1.lifecycle)
    const liveIds = shadow1.game.board.flatMap(occupant => occupant ? [occupant.id] : [])
    for (const id of liveIds) {
      const expected = stored.get(id)
      if (expected === undefined) continue
      expect(continued.lifecycle.get(id)).toBe(expected)
    }
    expect(liveIds.length).toBeGreaterThan(0)
    expect(liveIds.some(id => {
      const since = continued.lifecycle.get(id)
      return since !== undefined && idleSamples(continued.lifecycle, id, 0, new Set()) !== Number.POSITIVE_INFINITY
    })).toBe(true)

    const nextSwap = matchingSwap(shadow1.game)
    expect(nextSwap).toBeDefined()
    if (!nextSwap) throw new Error('Expected a matching swap')
    const baseline2 = resolveTurn(baseline1.game, nextSwap)
    const shadow2 = resolveTurn(shadow1.game, nextSwap, { shadowSession: session1 })
    expect(shadow2.game).toEqual(baseline2.game)
    expect(shadow2.matchEligibility).toEqual(SHADOW)
    expect(shadow2.matchObservations.length).toBeGreaterThan(session1.observations.length)
    expect('boardAllIdle' in shadow2.game).toBe(false)
    const session2 = shadowDiagnosticSession(shadow2)
    expect(session2.observations).toEqual(shadow2.matchObservations)
    expect(session2.observations.length).toBeGreaterThan(session1.observations.length)
  })

  it('rejects a shadow session with a conflicting configuration or non-shadow resolution', () => {
    const fixture = createFixture({ layout: boardLayout({ '2,2': 'B' }) })
    const resolution = createResolution(fixture.game, { matchEligibility: SHADOW })
    const session = shadowDiagnosticSession(resolution)
    expect(() => createResolution(fixture.game, { shadowSession: session, matchEligibility: { mode: 'shadow', threshold: 3 } })).toThrow()
    expect(() => createResolution(fixture.game, { shadowSession: { ...session, matchEligibility: { mode: 'shadow', threshold: 0 } } })).toThrow()
    expect(() => createResolution(fixture.game, { shadowSession: { ...session, matchEligibility: { mode: 'age-gate' as 'shadow', threshold: 1 } } })).toThrow()
    expect(() => shadowDiagnosticSession(createResolution(fixture.game))).toThrow()
    expect(createResolution(fixture.game, {
      shadowSession: { ...session, matchEligibility: { mode: 'shadow', threshold: 1 } },
    }).matchEligibility).toEqual({ mode: 'shadow', threshold: 1 })
  })

  it('matches baseline outcomes and RNG across special combinations in shadow mode', () => {
    for (const layout of [
      boardLayout({ '3,3': 'P:h', '3,4': 'B:h' }),
      boardLayout({ '3,3': 'P:w', '3,4': 'B:h' }),
      boardLayout({ '3,3': 'P:b', '3,4': 'B' }),
    ]) {
      const fixture = createFixture({ layout })
      const swap = command(fixture, 3, 3, 3, 4)
      const baseline = resolveTurn(fixture.game, swap)
      const shadow = resolveTurn(fixture.game, swap, { matchEligibility: SHADOW })
      expect(shadow.game).toEqual(baseline.game)
      expect(shadow.presentation.events).toEqual(baseline.presentation.events)
      expect('boardAllIdle' in shadow.game).toBe(false)
    }
  })
})
