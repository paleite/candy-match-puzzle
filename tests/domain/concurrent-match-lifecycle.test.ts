import { describe, expect, it } from 'vitest'

import { recordDamage } from '../../src/domain/causality'
import { acceptCommand } from '../../src/domain/command-resolution'
import { type Candy, type Color, type Game } from '../../src/domain/core'
import { drainResolution } from '../../src/domain/drain-resolution'
import { executeEffects } from '../../src/domain/execute-effects'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { type SwapCommand, validateCommand } from '../../src/domain/interaction'
import { idleSamples } from '../../src/domain/lifecycle'
import { resolveMatches } from '../../src/domain/match-resolution'
import { startWave } from '../../src/domain/match-wave'
import {
  advanceResolution,
  createResolution,
  enqueueCommand,
  refreshBoardIdleCache,
  type Resolution,
  type ResolutionOptions,
  scheduleMatchWakeup,
} from '../../src/domain/resolution'
import { scorePoints } from '../../src/domain/scoring'
import { groups } from '../../src/domain/specials'
import { advanceSugarCrush, beginSugarCrush } from '../../src/domain/sugar-crush'
import { ensureStabilityTick, resolveStabilityTick } from '../../src/domain/temporary-wrapped'
import {
  boardLayout,
  createFixture,
  makeTopology,
  withPendingArrival,
} from './fixtures'

function mask(indices: readonly number[]): boolean[] {
  const cells = Array<boolean>(64).fill(false)
  for (const index of indices) cells[index] = true
  return cells
}

function occupiedTopology(indices: readonly number[]) {
  return makeTopology({ playable: mask(indices), dispensers: [...indices], edges: [] })
}

function candy(id: number, color: Color, extra: Partial<Candy> = {}): Candy {
  return { id, color, ...extra }
}

function emptyBoard(): (Candy | null)[] {
  return Array<Candy | null>(64).fill(null)
}

function swapCommand(game: Game, first: number, second: number): SwapCommand {
  const left = game.board[first]
  const right = game.board[second]
  if (!left || !right) throw new Error('Swap requires two occupants')
  return { first: { index: first, id: left.id }, second: { index: second, id: right.id } }
}

function resolveTurn(game: Game, swap: SwapCommand, options?: ResolutionOptions): Resolution {
  return drainResolution(enqueueCommand(createResolution(game, options), swap), gameplayRules)
}

function matchEvents(state: Resolution) {
  return state.queue.pending.filter(event => event.payload.kind === 'match')
}

function deferredRecords(state: Resolution) {
  return [...state.matchContext.deferred.values()]
}

function ageGate(game: Game, options: { threshold?: number; boardAllIdle?: boolean; lifecycle?: Readonly<Record<string, number | null>>; mode?: 'age-gate' | 'shadow' } = {}): Resolution {
  const { threshold = 2, boardAllIdle = false, lifecycle, mode = 'age-gate' } = options
  return createResolution(
    { ...game, boardAllIdle, ...(lifecycle ? { lifecycle } : {}) },
    { matchEligibility: { mode, threshold } },
  )
}

function storedSamples(board: readonly (Candy | null)[], values: Readonly<Record<number, number | null>>): Record<string, number | null> {
  const stored: Record<string, number | null> = {}
  for (const occupant of board) {
    if (!occupant) continue
    stored[String(occupant.id)] = values[occupant.id] ?? null
  }
  return stored
}

describe('[reference-conformance] concurrent independent swaps and cascade boundary', () => {
  it.each([
    ['baseline', undefined],
    ['shadow', { matchEligibility: { mode: 'shadow', threshold: 3 } }],
    ['age-gate', { matchEligibility: { mode: 'age-gate', threshold: 3 } }],
  ] as const)('resolves two independently enqueued swaps in either order (%s)', (_name, options) => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'B', '1,1': 'R', '1,2': 'B',
        '2,1': 'B',
        '6,4': 'P', '6,5': 'R', '6,6': 'P',
      }),
    })
    expect(groups(fixture.game.board, 8)).toEqual([])
    const firstSwap = swapCommand(fixture.game, fixture.index(1, 1), fixture.index(2, 1))
    const secondSwap = swapCommand(fixture.game, fixture.index(6, 5), fixture.index(5, 5))
    let forward = createResolution(fixture.game, options)
    forward = enqueueCommand(forward, firstSwap)
    forward = enqueueCommand(forward, secondSwap)
    forward = drainResolution(forward, gameplayRules)
    let reverse = createResolution(fixture.game, options)
    reverse = enqueueCommand(reverse, secondSwap)
    reverse = enqueueCommand(reverse, firstSwap)
    reverse = drainResolution(reverse, gameplayRules)
    expect(forward.game.moves).toBe(fixture.game.moves - 2)
    expect(forward.game.moves).toBe(reverse.game.moves)
    expect(forward.game.score).toBe(reverse.game.score)
    expect(forward.game.board).toEqual(reverse.game.board)
    expect(forward.game.result).toEqual(reverse.game.result)
    if (_name !== 'baseline') {
      expect(forward.matchObservations.length + reverse.matchObservations.length).toBeGreaterThanOrEqual(0)
    }
  })

  it('expires a swap coordinate exemption for later cascades at the same coordinates', () => {
    const board = emptyBoard()
    const line = [9, 10, 11]
    for (const [offset, index] of [...line, 0].entries()) board[index] = candy(offset + 1, index === 0 ? 'red' : 'blue')
    const fixture = createFixture({ board, level: { topology: occupiedTopology([...line, 0]) } })
    const youngIds = line.map(index => board[index]!.id)
    let state = ageGate(fixture.game, {
      threshold: 3,
      boardAllIdle: false,
      lifecycle: storedSamples(board, Object.fromEntries(youngIds.map(id => [id, 0]))),
    })
    state = withPendingArrival(state, board[0]!.id, 0, 5)
    state = scheduleMatchWakeup(state, 0, { causes: [1], swapCells: [9, 10] })
    const first = resolveMatches(state, { causes: [1], swapCells: [9, 10] })
    const firstObservation = first.matchObservations.at(-1)
    expect(firstObservation?.swapExempt).toBe(true)
    expect(firstObservation?.gateActive).toBe(true)
    for (const index of line) expect(first.game.board[index]).toBeNull()
    expect(first.boardAllIdle).toBe(false)

    // Replace the resolved cells with a new young formation at the same
    // coordinates and re-run the matcher in the same logical tick with no
    // swap request. The expired exemption must not apply.
    let nextId = first.game.nextId
    const replaced = [...first.game.board]
    for (const index of line) replaced[index] = candy(nextId++, 'blue')
    const replacementIds = line.map(index => replaced[index]!.id)
    const laterState: Resolution = {
      ...first,
      game: { ...first.game, board: replaced, nextId },
      lifecycle: new Map([...first.lifecycle, ...replacementIds.map(id => [id, 1] as const)]),
    }
    const second = resolveMatches(laterState)
    const observation = second.matchObservations.at(-1)
    expect(observation?.cells).toEqual(expect.arrayContaining(line))
    expect(observation?.swapExempt).toBe(false)
    expect(observation?.reasons).toContain('insufficient-samples')
    for (const index of line) expect(second.game.board[index]).not.toBeNull()
    expect(deferredRecords(second)).toHaveLength(1)
  })

  it('defers a delayed formation until its idle deadline and resolves it without a swap exemption', () => {
    const board = emptyBoard()
    const line = [24, 25, 26]
    for (const [offset, index] of [...line, 0].entries()) board[index] = candy(offset + 1, index === 0 ? 'red' : 'blue')
    const fixture = createFixture({
      board,
      level: { topology: occupiedTopology([...line, 0]) },
    })
    const youngIds = line.map(index => board[index]!.id)
    let state = ageGate(fixture.game, {
      threshold: 3,
      boardAllIdle: false,
      lifecycle: storedSamples(board, Object.fromEntries(youngIds.map(id => [id, 0]))),
    })
    state = withPendingArrival(state, board[0]!.id, 0, 5)
    state = scheduleMatchWakeup(state, 0)
    state = advanceResolution(state, 0, gameplayRules)
    expect(deferredRecords(state)).toHaveLength(1)
    const firstObservation = state.matchObservations[0]
    expect(firstObservation?.reasons).toContain('insufficient-samples')
    expect(firstObservation?.ageEligible).toBe(false)
    expect(firstObservation?.swapExempt).toBe(false)
    const scheduled = matchEvents(state)
    expect(scheduled).toHaveLength(1)
    expect(scheduled[0]!.tick).toBe(3)

    const beforeDeadline = advanceResolution(state, 2, gameplayRules)
    expect(deferredRecords(beforeDeadline)).toHaveLength(1)
    for (const index of line) expect(beforeDeadline.game.board[index]).not.toBeNull()

    const resolved = advanceResolution(beforeDeadline, 3, gameplayRules)
    const lastObservation = resolved.matchObservations.at(-1)
    expect(lastObservation?.ageEligible).toBe(true)
    expect(lastObservation?.reasons).not.toContain('insufficient-samples')
    expect(lastObservation?.swapExempt).toBe(false)
    expect(deferredRecords(resolved)).toHaveLength(0)
    const removedIds = resolved.presentation.events.flatMap(event => event.kind === 'remove' ? [event.occupantId] : [])
    for (const index of line) expect(removedIds).toContain(board[index]!.id)
  })

  it('releases deferred ownership when a member is destroyed and does not age-grant its replacement', () => {
    const board = emptyBoard()
    const line = [8, 9, 10, 11]
    for (const [offset, index] of [...line, 0].entries()) board[index] = candy(offset + 1, index === 0 ? 'red' : 'blue')
    const fixture = createFixture({
      board,
      level: { topology: occupiedTopology([...line, 0]) },
    })
    const youngIds = line.map(index => board[index]!.id)
    let state = ageGate(fixture.game, {
      threshold: 100,
      boardAllIdle: false,
      lifecycle: storedSamples(board, Object.fromEntries(youngIds.map(id => [id, 0]))),
    })
    state = withPendingArrival(state, board[0]!.id, 0, 5)
    state = scheduleMatchWakeup(state, 0, { causes: [0] })
    state = advanceResolution(state, 0, gameplayRules)
    const original = deferredRecords(state)
    expect(original).toHaveLength(1)
    expect(original[0]!.memberIds).toEqual(expect.arrayContaining([board[8]!.id, board[9]!.id, board[10]!.id, board[11]!.id]))
    expect(original[0]!.owners.flatMap(owner => owner.causes)).toContain(0)

    const started = startWave(state, 'command')
    const damage = executeEffects(started.state.game, [{ cells: [10, 11] }], started.wave)
    const damaged = recordDamage(started.state, damage.game, [0])
    expect(deferredRecords(damaged)).toHaveLength(0)
    const replacementId = damaged.game.nextId
    const replacedBoard = [...damaged.game.board]
    replacedBoard[10] = candy(replacementId, 'blue')
    replacedBoard[11] = candy(replacementId + 1, 'blue')
    state = { ...damaged, game: { ...damaged.game, board: replacedBoard, nextId: replacementId + 2 } }

    const advanced = advanceResolution(state, 5, gameplayRules)
    const newRecord = deferredRecords(advanced)[0]
    expect(newRecord).toBeDefined()
    expect(newRecord!.memberIds).not.toContain(board[10]!.id)
    expect(newRecord!.memberIds).not.toContain(board[11]!.id)
    expect(newRecord!.owners.flatMap(owner => owner.causes)).not.toContain(0)
    const replacementObservation = advanced.matchObservations.at(-1)
    expect(replacementObservation?.memberIds).toEqual(expect.arrayContaining([replacementId, replacementId + 1]))
    expect(replacementObservation?.reasons).toContain('insufficient-samples')
  })

  it('withholds idle credit across interrupted multi-step movement and rejects stale arrivals', () => {
    const playable = [0, 8, 16, 24, 25, 26]
    const topology = makeTopology({
      playable: mask(playable),
      dispensers: [0],
      edges: [
        { source: 0, destination: 8, kind: 'vertical' },
        { source: 8, destination: 16, kind: 'vertical' },
        { source: 16, destination: 24, kind: 'vertical' },
        { source: 24, destination: 25, kind: 'portal' },
        { source: 25, destination: 26, kind: 'portal' },
      ],
    })
    const board = emptyBoard()
    board[0] = candy(1, 'blue')
    board[25] = candy(2, 'blue')
    board[26] = candy(3, 'blue')
    const fixture = createFixture({
      board,
      level: { topology, frosting: Array.from({ length: 64 }, (_, index) => index === 0 ? 1 : 0) },
    })
    const dummyId = board[26].id
    let state = ageGate(fixture.game, {
      threshold: 5,
      boardAllIdle: false,
      lifecycle: storedSamples(board, {}),
    })
    state = { ...state, queue: { ...state.queue, pending: [] } }
    // Start a transport pass at tick 0; the top dispenser is frost-blocked so
    // the mover follows 0 -> 8 -> 16 -> 24 one logical tick at a time.
    state = {
      ...state,
      queue: {
        ...state.queue,
        pending: [{
          tick: 0,
          phase: 'transport' as const,
          sequence: state.queue.nextSequence,
          payload: { kind: 'transport' as const },
        }],
        nextSequence: state.queue.nextSequence + 1,
      },
    }
    state = advanceResolution(state, 0, gameplayRules)
    expect(state.game.board[0]).toBeNull()
    expect(state.game.board[8]?.id).toBe(1)
    expect(idleSamples(state.lifecycle, 1, state.queue.tick, state.moving)).toBe(0)
    expect(state.lifecycle.has(1)).toBe(false)
    const atTick1 = advanceResolution(state, 1, gameplayRules)
    expect(atTick1.game.board[16]?.id).toBe(1)
    expect(atTick1.lifecycle.has(1)).toBe(false)

    // Interrupt the mover mid-fall and give it a pending arrival that must be
    // ignored. Keep a harmless in-flight arrival pending to avoid ending the turn.
    let interrupted = withPendingArrival(atTick1, dummyId, 26, 5)
    interrupted = { ...interrupted, moving: new Set([...interrupted.moving, 1]) }
    const started = startWave(interrupted, 'command')
    const damage = executeEffects(started.state.game, [{ cells: [16] }], started.wave)
    const removed = new Set(damage.removedIds)
    const damaged = recordDamage(
      {
        ...started.state,
        moving: new Set([...started.state.moving].filter(id => !removed.has(id))),
        settling: new Set([...started.state.settling].filter(id => !removed.has(id))),
      },
      damage.game,
      [0],
    )
    expect(removed.has(1)).toBe(true)
    const later = advanceResolution(damaged, 2, gameplayRules)
    expect(later.moving.has(1)).toBe(false)
    expect(later.lifecycle.has(1)).toBe(false)
    expect(later.game.board.some(occupant => occupant?.id === 1)).toBe(false)
    expect(deferredRecords(later)).toHaveLength(0)
    expect(later.queue.pending.some(event => event.payload.kind === 'arrival' && event.payload.occupantId === 1)).toBe(false)
  })

  it('grants the first idle sample at final landing and defers a formation containing a freshly landed member', () => {
    const playable = [0, 8, 16, 24, 25, 26]
    const topology = makeTopology({
      playable: mask(playable),
      dispensers: [0],
      edges: [
        { source: 0, destination: 8, kind: 'vertical' },
        { source: 8, destination: 16, kind: 'vertical' },
        { source: 16, destination: 24, kind: 'vertical' },
        { source: 24, destination: 25, kind: 'portal' },
        { source: 25, destination: 26, kind: 'portal' },
      ],
    })
    const board = emptyBoard()
    board[0] = candy(1, 'blue')
    board[25] = candy(2, 'blue')
    board[26] = candy(3, 'blue')
    const fixture = createFixture({
      board,
      level: { topology, frosting: Array.from({ length: 64 }, (_, index) => index === 0 ? 1 : 0) },
    })
    let state = ageGate(fixture.game, {
      threshold: 5,
      boardAllIdle: false,
      lifecycle: storedSamples(board, {}),
    })
    state = {
      ...state,
      queue: {
        ...state.queue,
        pending: [{
          tick: 0,
          phase: 'transport' as const,
          sequence: state.queue.nextSequence,
          payload: { kind: 'transport' as const },
        }],
        nextSequence: state.queue.nextSequence + 1,
      },
    }
    let current = advanceResolution(state, 2, gameplayRules)
    expect(current.game.board[24]?.id).toBe(1)
    expect(current.lifecycle.has(1)).toBe(false)
    current = advanceResolution(current, 3, gameplayRules)
    expect(current.game.board[24]?.id).toBe(1)
    expect(current.lifecycle.has(1)).toBe(true)
    expect(idleSamples(current.lifecycle, 1, 3, new Set())).toBe(1)
    expect(deferredRecords(current)).toHaveLength(1)
    const observation = current.matchObservations.at(-1)
    expect(observation?.cells).toEqual(expect.arrayContaining([24, 25, 26]))
    expect(observation?.reasons).toContain('insufficient-samples')
    expect(observation?.swapExempt).toBe(false)
  })

  it('resets idle credit for sugar-crush in-place conversions', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const state = ageGate(fixture.game, { threshold: 3, boardAllIdle: false })
    const ordinary = fixture.game.board.find(occupant => occupant !== null)
    expect(ordinary).toBeDefined()
    expect(state.lifecycle.get(ordinary!.id)).toBe(Number.NEGATIVE_INFINITY)
    let bonus = beginSugarCrush(state)
    let conversion: Extract<Resolution['presentation']['events'][number], { kind: 'conversion' }> | undefined
    for (let step = 0; step < 4 && !conversion; step++) {
      bonus = advanceSugarCrush(bonus)
      conversion = bonus.presentation.events.find(event => event.kind === 'conversion')
    }
    expect(conversion).toBeDefined()
    if (!conversion) throw new Error('Expected conversion')
    expect(bonus.lifecycle.has(conversion.occupantId)).toBe(true)
    expect(idleSamples(bonus.lifecycle, conversion.occupantId, bonus.queue.tick, new Set())).toBe(0)
    expect(bonus.game.lifecycle?.[String(conversion.occupantId)]).toBe(0)
    expect(bonus.game.board.some(occupant => occupant?.id === conversion.occupantId && occupant.special === conversion.special)).toBe(true)
  })

  it('refreshes cached board-idle at logical tick boundaries through a cascade', () => {
    const fixture = createFixture({
      layout: boardLayout({ '2,1': 'B', '2,2': 'B', '2,3': 'B', '2,4': 'B', '2,5': 'B' }),
    })
    expect(groups(fixture.game.board, 8).length).toBeGreaterThan(0)
    let state = ageGate(fixture.game, { threshold: 3, boardAllIdle: true })
    state = scheduleMatchWakeup(state, 0)
    const atTick0 = advanceResolution(state, 0, gameplayRules)
    expect(atTick0.matchObservations[0]).toMatchObject({ boardAllIdle: true, gateActive: false })
    expect(atTick0.boardAllIdle).toBe(false)
    expect(atTick0.game.boardAllIdle).toBe(false)
    const drained = advanceResolution(atTick0, atTick0.queue.tick + 64, gameplayRules)
    expect(drained.boardAllIdle).toBe(true)
    expect(drained.game.boardAllIdle).toBe(true)
  })

  it('resets idle credit when a match-created special reuses its anchor identity', () => {
    const board = emptyBoard()
    const line = [8, 9, 10, 11]
    for (const [offset, index] of line.entries()) board[index] = candy(offset + 1, 'blue')
    const fixture = createFixture({ board })
    const state = ageGate(fixture.game, { threshold: 3, boardAllIdle: false })
    expect(state.lifecycle.get(board[8]!.id)).toBe(Number.NEGATIVE_INFINITY)
    const resolved = resolveMatches(state)
    const creation = resolved.presentation.events.find(event => event.kind === 'creation')
    expect(creation).toBeDefined()
    if (!creation) throw new Error('Expected creation')
    expect(idleSamples(resolved.lifecycle, creation.occupantId, resolved.queue.tick, new Set())).toBe(0)
    expect(resolved.game.lifecycle?.[String(creation.occupantId)]).toBe(0)
    expect(resolved.game.board.some(occupant => occupant?.id === creation.occupantId)).toBe(true)
  })

  it('tracks cached board-active transitions across multiple matcher passes in one tick', () => {
    const board = emptyBoard()
    const firstLine = [8, 9, 10]
    const secondLine = [40, 41, 42]
    const mover = 0
    for (const [offset, index] of [...firstLine, mover].entries()) board[index] = candy(offset + 1, index === mover ? 'red' : 'blue')
    const fixture = createFixture({
      board,
      level: { topology: occupiedTopology([...firstLine, ...secondLine, mover]) },
    })
    let state = ageGate(fixture.game, {
      threshold: 3,
      boardAllIdle: true,
      lifecycle: storedSamples(board, {}),
    })
    state = { ...state, moving: new Set([board[mover]!.id]) }
    state = withPendingArrival(state, board[mover]!.id, mover, 5)
    const first = resolveMatches(state)
    expect(first.matchObservations[0]?.boardAllIdle).toBe(true)
    expect(first.matchObservations[0]?.gateActive).toBe(false)
    expect(first.boardAllIdle).toBe(false)
    expect(first.game.boardAllIdle).toBe(false)
    for (const index of firstLine) expect(first.game.board[index]).toBeNull()

    const secondBoard = [...first.game.board]
    let nextId = first.game.nextId
    for (const index of secondLine) secondBoard[index] = candy(nextId++, 'blue')
    const secondState: Resolution = {
      ...first,
      game: { ...first.game, board: secondBoard, nextId },
      lifecycle: new Map([...first.lifecycle, ...[secondBoard[40]!.id, secondBoard[41]!.id, secondBoard[42]!.id].map(id => [id, 1] as const)]),
    }
    const second = resolveMatches(secondState)
    const secondObservation = second.matchObservations.at(-1)
    expect(secondObservation?.boardAllIdle).toBe(false)
    expect(secondObservation?.gateActive).toBe(true)
    expect(secondObservation?.reasons).toContain('insufficient-samples')
    expect(deferredRecords(second)).toHaveLength(1)
  })

  it('refreshes cached idle only for age-gate persistence and not for shadow games', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const shadow = createResolution(fixture.game, { matchEligibility: { mode: 'shadow', threshold: 2 } })
    const idleShadow = refreshBoardIdleCache(shadow)
    expect(idleShadow.boardAllIdle).toBe(true)
    expect('boardAllIdle' in idleShadow.game).toBe(false)
    expect(idleShadow.game).toBe(shadow.game)
    const age = createResolution({ ...fixture.game }, { matchEligibility: { mode: 'age-gate', threshold: 2 } })
    const idleAge = refreshBoardIdleCache(age)
    expect(idleAge.boardAllIdle).toBe(true)
    expect(idleAge.game.boardAllIdle).toBe(true)
    const persisted = createResolution({
      ...fixture.game,
      boardAllIdle: true,
      lifecycle: { [String(fixture.game.board[0]!.id)]: 0 },
    }, { matchEligibility: { mode: 'age-gate', threshold: 2 } })
    expect(persisted.boardAllIdle).toBe(true)
    expect(persisted.game.boardAllIdle).toBe(true)
    expect(persisted.game.matchEligibility).toEqual({ mode: 'age-gate', threshold: 2 })
    expect(persisted.game.lifecycle?.[String(fixture.game.board[0]!.id)]).toBe(0)
    expect(Object.values(persisted.game.lifecycle ?? {}).every(samples => samples === 0)).toBe(true)
  })
})

describe('[reference-conformance] concurrent special snapshots and temporary wrapped blasts', () => {
  it('scopes scheduled command match wakeups to the accepted command causes', () => {
    for (const layout of [
      boardLayout({ '3,3': 'P:w', '3,4': 'B:h' }),
      boardLayout({ '3,3': 'P:b', '3,4': 'B' }),
      boardLayout({ '3,3': 'P:h', '3,4': 'B:h' }),
    ]) {
      const fixture = createFixture({ layout })
      const command = swapCommand(fixture.game, fixture.index(3, 3), fixture.index(3, 4))
      const state = ageGate(fixture.game, { threshold: 3, boardAllIdle: false })
      const accepted = acceptCommand({ ...state, activeCauses: [0] }, command)
      const event = matchEvents(accepted)
      expect(event).toHaveLength(1)
      const payload = event[0]!.payload
      if (payload.kind !== 'match') throw new Error('Expected match wakeup')
      expect(payload.request).toEqual({
        swapExemptions: [{ causes: [0], swapCells: [command.first.index, command.second.index] }],
      })
    }
  })

  it('keeps Color Bomb activation snapshots consistent under age-gate deferral rules', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '2,4': 'B', '3,4': 'B', '5,4': 'B',
        '4,3': 'B',
        '4,4': 'Y:b',
        '0,0': 'B', '7,7': 'B',
      }),
      seed: 12345,
    })
    expect(groups(fixture.game.board, 8)).toEqual([])
    const command = swapCommand(fixture.game, fixture.index(4, 4), fixture.index(4, 3))
    const baseline = resolveTurn(fixture.game, command)
    const youngIds = [fixture.idAt(2, 4), fixture.idAt(3, 4), fixture.idAt(5, 4), fixture.idAt(4, 3)]
    const lifecycle = storedSamples(fixture.game.board, Object.fromEntries(youngIds.map(id => [id, 0])))
    const state = createResolution(
      { ...fixture.game, boardAllIdle: false, lifecycle },
      { matchEligibility: { mode: 'age-gate', threshold: 3 } },
    )
    expect(validateCommand(state.game, new Set(), command, 8)).toBe(true)
    const resolved = drainResolution(enqueueCommand(state, command), gameplayRules)
    type Event = Resolution['presentation']['events'][number]
    type CreationEvent = Extract<Event, { kind: 'creation' }>
    type BombEvent = Exclude<Extract<Event, { kind: 'special' }>, { special: 'wrapped' }>
    type DamageEvent = Extract<Event, { kind: 'damage' }>
    const creationOf = (events: readonly Event[]) =>
      events.find((event): event is CreationEvent => event.kind === 'creation')
    const bombOf = (events: readonly Event[]) =>
      events.find((event): event is BombEvent => event.kind === 'special' && event.special === 'bomb')
    const activationOf = (events: readonly Event[]) =>
      events.find((event): event is DamageEvent => event.kind === 'damage' && event.cause?.special === 'bomb')
    const baselineCreation = creationOf(baseline.presentation.events)
    const baselineBomb = bombOf(baseline.presentation.events)
    const creation = creationOf(resolved.presentation.events)
    const bomb = bombOf(resolved.presentation.events)
    const activation = activationOf(resolved.presentation.events)
    if (!creation || !bomb || !activation) {
      throw new Error('Expected created special, Color Bomb event and activation damage')
    }
    expect(baselineCreation).toMatchObject({
      kind: 'creation',
      anchor: creation.anchor,
      occupantId: creation.occupantId,
      color: creation.color,
      special: creation.special,
    })
    expect(baselineBomb).toMatchObject({
      kind: 'special',
      special: 'bomb',
      anchor: bomb.anchor,
      targetColor: bomb.targetColor,
      targets: bomb.targets,
      targetCells: bomb.targetCells,
    })
    expect(bomb.targets?.some(target => target.occupantId === creation.occupantId)).toBe(false)
    expect(bomb.targetCells?.includes(creation.anchor)).toBe(false)
    expect(activation.removedIds).not.toContain(creation.occupantId)
    expect(activation.removedIds).toContain(bomb.occupantId)
    expect(resolved.presentation.events.some(event => event.kind === 'conversion')).toBe(false)
    expect(resolved.game.board.some(occupant => occupant?.id === creation.occupantId && occupant.special === creation.special)).toBe(true)
    expect(resolved.game.moves).toBe(baseline.game.moves)
    expect(resolved.game.seed).toBe(baseline.game.seed)
  })

  it('matches baseline second-blast behavior in shadow mode and keeps the returned game clean', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:temp' }) })
    const baselineStart = ensureStabilityTick(fixture.resolution, 0)
    const baseline = advanceResolution(baselineStart, 5, gameplayRules)
    const shadow = advanceResolution(
      ensureStabilityTick(createResolution(fixture.game, { matchEligibility: { mode: 'shadow', threshold: 2 } }), 0),
      5,
      gameplayRules,
    )
    expect(shadow.game).toEqual(baseline.game)
    const baselineBlasts = baseline.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')
    const shadowBlasts = shadow.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')
    expect(shadowBlasts).toHaveLength(1)
    expect(baselineBlasts).toHaveLength(1)
    expect('boardAllIdle' in shadow.game).toBe(false)
  })

  it('prunes deferred ownership when a temporary wrapped second blast removes its member', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:temp' }) })
    const temp = fixture.game.board[fixture.index(3, 3)]!
    const state = ageGate(fixture.game, { threshold: 2, boardAllIdle: false })
    const seeded: Resolution = {
      ...state,
      matchContext: {
        ...state.matchContext,
        deferred: new Map([[1, { id: 1, memberIds: [temp.id], owners: [{ id: 1, causes: [0] }] }]]),
        nextDeferredId: 2,
      },
    }
    const result = advanceResolution(ensureStabilityTick(seeded, 0), 5, gameplayRules)
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')).toBe(true)
    expect(deferredRecords(result)).toHaveLength(0)
    expect(result.game.board[fixture.index(3, 3)]?.id).not.toBe(temp.id)
  })

  it('retires the temporary wrapped identity when overlay absorbs its second blast', () => {
    const build = (overlay: boolean) => {
      const fixture = createFixture({ layout: boardLayout({ '3,3': overlay ? 'R:temp:overlay1' : 'R:temp' }) })
      const index = fixture.index(3, 3)
      const occupant = fixture.game.board[index]!
      if (!occupant.temporary) throw new Error('Expected temporary wrapped')
      const board = fixture.game.board.map((current, cell) =>
        cell === index && current?.temporary
          ? { id: current.id, color: current.color, temporary: { ...current.temporary, countdown: 0 } }
          : current)
      const base = createResolution({ ...fixture.game, board })
      const state: Resolution = {
        ...base,
        queue: { ...base.queue, tick: 5 },
        moving: new Set([occupant.id]),
        settling: new Set([occupant.id]),
      }
      return { state, index, tempId: occupant.id }
    }
    const control = build(false)
    const overlay = build(true)
    const controlStart = control.state
    const controlResult = resolveStabilityTick(controlStart)
    const overlayResult = resolveStabilityTick(overlay.state)
    expect(controlResult.game.board[control.index]).toBeNull()
    expect(overlayResult.game.board[overlay.index]).toBeNull()
    expect(overlayResult.game.board.some(occupant => occupant?.id === overlay.tempId)).toBe(false)
    expect(controlResult.game.board.some(occupant => occupant?.id === overlay.tempId)).toBe(false)
    expect(overlayResult.game.overlay[overlay.index]).toBe(0)
    expect(overlayResult.moving.has(overlay.tempId)).toBe(false)
    expect(overlayResult.settling.has(overlay.tempId)).toBe(false)
    expect(controlResult.moving.has(control.tempId)).toBe(false)
    expect(controlResult.settling.has(control.tempId)).toBe(false)
    expect(overlayResult.game.remaining).toBe(controlResult.game.remaining)
    expect(overlayResult.game.remaining).toBeLessThan(controlStart.game.remaining)
    expect(overlayResult.game.score).toBe(controlResult.game.score + scorePoints.overlayLayer)
    const controlDamage = controlResult.presentation.events.find(event => event.kind === 'damage')
    const overlayDamage = overlayResult.presentation.events.find(event => event.kind === 'damage')
    if (controlDamage?.kind !== 'damage' || overlayDamage?.kind !== 'damage') throw new Error('Expected blast damage event')
    expect(controlDamage.removedIds).toContain(control.tempId)
    expect(overlayDamage.removedIds).toContain(overlay.tempId)
    expect(overlayDamage.removedIds).toEqual(controlDamage.removedIds)
    const controlRemoves = controlResult.presentation.events.filter(event => event.kind === 'remove')
    const overlayRemoves = overlayResult.presentation.events.filter(event => event.kind === 'remove')
    expect(overlayRemoves.map(event => [event.cell, event.occupantId])).toEqual(
      controlRemoves.map(event => [event.cell, event.occupantId]),
    )
    const tempRemoves = overlayRemoves.filter(event => event.occupantId === overlay.tempId)
    expect(tempRemoves).toHaveLength(1)
    expect(tempRemoves[0]).toMatchObject({
      cell: overlay.index,
      cause: { special: 'wrapped', anchor: overlay.index, occupantId: overlay.tempId },
    })
    const layerEvent = overlayResult.presentation.events.find(event => event.kind === 'layer' && event.index === overlay.index)
    expect(layerEvent).toMatchObject({ overlay: 0 })
    expect(overlayResult.presentation.events.some(event =>
      event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second' && event.sourceOccupantId === overlay.tempId)).toBe(true)
  })

  it('retires the overlay temporary wrapped through the normal countdown path', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'R:temp:overlay1' }) })
    const index = fixture.index(3, 3)
    const temp = fixture.game.board[index]!
    const result = advanceResolution(ensureStabilityTick(fixture.resolution, 0), 5, gameplayRules)
    expect(result.presentation.events.some(event =>
      event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second' && event.sourceOccupantId === temp.id)).toBe(true)
    const damage = result.presentation.events.find(event => event.kind === 'damage' && event.removedIds.includes(temp.id))
    expect(damage?.kind).toBe('damage')
    const removes = result.presentation.events.filter(event => event.kind === 'remove' && event.occupantId === temp.id)
    expect(removes).toHaveLength(1)
    expect(removes[0]).toMatchObject({ cell: index })
    expect(result.game.board.some(occupant => occupant?.id === temp.id)).toBe(false)
    expect(result.game.overlay[index]).toBe(0)
  })
})
