import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import { type Board, type Candy, type Color, type Game } from '../../src/domain/core'
import type { DeferredMatch } from '../../src/domain/match-context'
import { type MatchResolutionMetadata, resolveMatches } from '../../src/domain/match-resolution'
import { createResolution, type Resolution } from '../../src/domain/resolution'
import { createFixture, makeTopology, withLastSwap } from './fixtures'

function candy(id: number, color: Color, extra: Partial<Candy> = {}): Candy {
  return { id, color, ...extra }
}

function emptyBoard(): (Candy | null)[] {
  return Array<Candy | null>(64).fill(null)
}

function boardWith(cells: Readonly<Record<number, Candy>>): Board {
  const board = emptyBoard()
  for (const [index, occupant] of Object.entries(cells)) board[Number(index)] = occupant
  return board
}

function storedSamples(board: Board, values: Readonly<Record<number, number | null>>): Record<string, number | null> {
  const stored: Record<string, number | null> = {}
  for (const occupant of board) {
    if (!occupant) continue
    stored[String(occupant.id)] = values[occupant.id] ?? null
  }
  return stored
}

function ageGate(game: Game, lifecycle: Readonly<Record<string, number | null>>, threshold = 2): Resolution {
  return createResolution(
    { ...game, boardAllIdle: false, lifecycle },
    { matchEligibility: { mode: 'age-gate', threshold } },
  )
}

function deferredRecords(state: Resolution): readonly DeferredMatch[] {
  return [...state.matchContext.deferred.values()]
}

function recordLivenessIds(record: DeferredMatch): number[] {
  return [...record.memberIds, ...(record.gateMemberIds ?? [])]
}

describe('[reference-conformance] match lifecycle bindings', () => {
  it('invalidates an age-gate deferred gate span whose anchor was reconfigured by a ready creation', () => {
    // Ready red straight-4 row 2, columns 0..3, with cell 18 swapped so its
    // creation anchor is cell 18 (occupant id 19).
    const red = [16, 17, 18, 19]
    // Deferred blue rule-4 fish with a 4x3 bounding box (x 2..5, y 2..4).
    // Its gate span includes corner cell 18 while its blue members avoid the
    // ready red line.
    const blueDeferred = [20, 21, 28, 29, 34, 35, 37]
    // A separate young blue straight-3 formation whose gate span does not
    // reference the reconfigured anchor must survive.
    const blueLegitimate = [56, 57, 58]
    const cells: Record<number, Candy> = {}
    for (const index of red) cells[index] = candy(index + 1, 'red')
    for (const index of blueDeferred) cells[index] = candy(index + 1, 'blue')
    for (const index of blueLegitimate) cells[index] = candy(index + 1, 'blue')
    const board = boardWith(cells)
    const samples: Record<number, number | null> = {}
    for (const index of red) samples[index + 1] = null
    for (const index of [...blueDeferred, ...blueLegitimate]) samples[index + 1] = 0
    const lifecycle = storedSamples(board, samples)
    const fixture = createFixture({ board })
    const game = withLastSwap(fixture.game, 18, 19)
    expect(game.board[18]?.id).toBe(19)
    const state = ageGate(game, lifecycle)
    const metadata: MatchResolutionMetadata = {
      createdOccupantIds: new Set<number>(),
      reconfiguredLifecycleIds: new Set<number>(),
    }
    const result = resolveMatches(state, { causes: [0] }, undefined, metadata)
    const creations = result.presentation.events.filter(event => event.kind === 'creation')
    expect(creations).toHaveLength(1)
    expect(creations[0]).toMatchObject({
      kind: 'creation',
      anchor: 18,
      occupantId: 19,
      color: 'red',
      special: 'horizontal',
    })
    expect(result.game.board[18]).toMatchObject({ id: 19, color: 'red', special: 'horizontal' })
    expect(metadata.createdOccupantIds).toEqual(new Set([19]))
    expect(metadata.reconfiguredLifecycleIds).toEqual(new Set([19]))
    expect(result.game.lifecycle?.['19']).toBe(0)
    const blueObservation = result.matchObservations.find(observation =>
      observation.cells.some(cell => blueDeferred.includes(cell)))
    expect(blueObservation?.gateCells).toContain(18)
    expect(blueObservation?.reasons).toContain('missing-gate-member')
    const deferred = deferredRecords(result)
    expect(deferred.some(record => recordLivenessIds(record).includes(19))).toBe(false)
    expect(deferred).toHaveLength(1)
    const surviving = deferred[0]!
    expect(surviving.memberIds).toEqual(blueLegitimate.map(index => index + 1))
    expect(recordLivenessIds(surviving)).not.toContain(19)
    expect(surviving.owners.flatMap(owner => owner.causes)).toContain(0)
  })

  it('preserves a legitimate baseline projection-deferred record across a ready creation', () => {
    const red = [16, 17, 18, 19]
    const isolate = 56
    const cells: Record<number, Candy> = {}
    for (const index of red) cells[index] = candy(index + 1, 'red')
    cells[isolate] = candy(isolate + 1, 'blue')
    const board = boardWith(cells)
    const mask = Array<boolean>(64).fill(false)
    for (const index of [...red, isolate]) mask[index] = true
    const topology = makeTopology({ playable: mask, dispensers: [...red, isolate], edges: [] })
    const fixture = createFixture({ board, level: { topology } })
    const game = withLastSwap(fixture.game, 18, 19)
    const isolateId = isolate + 1
    const base = createResolution(game)
    const seeded: Resolution = {
      ...base,
      moving: new Set([isolateId]),
      matchContext: {
        ...base.matchContext,
        deferred: new Map([[1, {
          id: 1,
          memberIds: [isolateId],
          owners: [{ id: 1, causes: [7] }],
        }]]),
        nextDeferredId: 2,
      },
    }
    const metadata: MatchResolutionMetadata = {
      createdOccupantIds: new Set<number>(),
      reconfiguredLifecycleIds: new Set<number>(),
    }
    const result = resolveMatches(seeded, { causes: [0] }, undefined, metadata)
    expect(metadata.createdOccupantIds).toEqual(new Set([19]))
    const creations = result.presentation.events.filter(event => event.kind === 'creation')
    expect(creations).toHaveLength(1)
    expect(creations[0]).toMatchObject({
      kind: 'creation',
      anchor: 18,
      occupantId: 19,
      color: 'red',
      special: 'horizontal',
    })
    const deferred = deferredRecords(result)
    expect(deferred).toHaveLength(1)
    expect(deferred[0]!.memberIds).toEqual([isolateId])
    expect(deferred[0]!.owners.flatMap(owner => owner.causes)).toEqual([7])
  })

  it('collects match metadata without altering baseline resolution or RNG', () => {
    const cells: Record<number, Candy> = {}
    for (let x = 0; x < 4; x += 1) cells[8 + x] = candy(9 + x, 'red')
    for (let x = 0; x < 4; x += 1) cells[40 + x] = candy(41 + x, 'blue')
    const board = boardWith(cells)
    const fixture = createFixture({ board })
    const state = createResolution(fixture.game)
    const control = resolveMatches(state)
    const metadata: MatchResolutionMetadata = {
      createdOccupantIds: new Set<number>(),
      reconfiguredLifecycleIds: new Set<number>(),
    }
    const observed = resolveMatches(state, {}, undefined, metadata)
    expect(observed.game.board).toEqual(control.game.board)
    expect(observed.game.score).toBe(control.game.score)
    expect(observed.game.itemRng).toEqual(control.game.itemRng)
    expect(observed.game.seed).toBe(control.game.seed)
    expect(observed.presentation.events).toEqual(control.presentation.events)
    const creations = control.presentation.events.filter(event => event.kind === 'creation')
    expect(creations).toHaveLength(2)
    expect(metadata.createdOccupantIds).toEqual(new Set(creations.map(event => event.occupantId)))
    expect(metadata.reconfiguredLifecycleIds).toEqual(new Set(creations.map(event => event.occupantId)))
    expect(metadata.createdOccupantIds.size).toBe(2)
  })

  it('invalidates a deferred gate span and excludes the shared Color Bomb creation anchor', () => {
    const red = [16, 17, 19]
    const blueDeferred = [20, 21, 28, 29, 34, 35, 37]
    const cells: Record<number, Candy> = {}
    for (const index of red) cells[index] = candy(index + 1, 'red')
    for (const index of blueDeferred) cells[index] = candy(index + 1, 'blue')
    cells[18] = { id: 19, color: 'red', special: 'bomb' }
    cells[26] = candy(27, 'red')
    cells[0] = candy(1, 'red')
    cells[63] = candy(64, 'red')
    const board = boardWith(cells)
    const samples: Record<number, number | null> = {}
    for (const id of [1, 17, 18, 20, 27, 64]) samples[id] = null
    for (const index of blueDeferred) samples[index + 1] = 0
    const lifecycle = storedSamples(board, samples)
    const fixture = createFixture({ board })
    const base = ageGate(fixture.game, lifecycle)
    const state: Resolution = {
      ...base,
      activeCauses: [0],
      cellCauses: new Map([[28, [9]]]),
    }
    const result = acceptCommand(state, {
      first: { index: 18, id: 19 },
      second: { index: 26, id: 27 },
    })
    const creations = result.presentation.events.filter(event => event.kind === 'creation')
    expect(creations).toHaveLength(1)
    expect(creations[0]).toMatchObject({
      kind: 'creation',
      anchor: 18,
      occupantId: 27,
      color: 'red',
    })
    expect(result.game.board[18]).toMatchObject({ id: 27, color: 'red' })
    expect(result.game.board[18]?.special).toBe(creations[0]!.special)
    const blueObservation = result.matchObservations.find(observation =>
      observation.cells.some(cell => blueDeferred.includes(cell)))
    expect(blueObservation?.gateCells).toContain(18)
    expect(deferredRecords(result).some(record => recordLivenessIds(record).includes(27))).toBe(false)
    expect(deferredRecords(result)).toHaveLength(0)
    const bombEvent = result.presentation.events.find(event => event.kind === 'special' && event.special === 'bomb')
    if (bombEvent?.kind !== 'special' || bombEvent.special !== 'bomb') throw new Error('Expected bomb presentation')
    expect(bombEvent.targets?.some(target => target.occupantId === 27)).toBe(false)
    expect(bombEvent.targetCells ?? []).not.toContain(18)
    const bombDamage = result.presentation.events.find(event => event.kind === 'damage' && event.cause?.special === 'bomb')
    if (bombDamage?.kind !== 'damage') throw new Error('Expected bomb damage presentation')
    expect(bombDamage.removedIds).not.toContain(27)
    expect(bombDamage.removedIds).toContain(19)
    expect(bombDamage.removedIds).toContain(1)
    expect(bombDamage.removedIds).toContain(64)
    expect(result.game.board[18]?.special).toBe(creations[0]!.special)
  })

  it('invalidates deferred bindings for converted occupants whose conversion survived overlay', () => {
    const cells: Record<number, Candy> = {}
    cells[27] = { id: 28, color: 'yellow', special: 'bomb' }
    cells[28] = { id: 29, color: 'blue', special: 'vertical' }
    cells[0] = candy(1, 'blue')
    cells[63] = candy(64, 'blue')
    const board = boardWith(cells)
    const overlay = Array<number>(64).fill(0)
    overlay[0] = 1
    const fixture = createFixture({ board, level: { overlay } })
    const base = createResolution(fixture.game)
    const seeded: Resolution = {
      ...base,
      matchContext: {
        ...base.matchContext,
        deferred: new Map([[1, {
          id: 1,
          memberIds: [1],
          gateMemberIds: [1],
          owners: [{ id: 1, causes: [3] }],
        }]]),
        nextDeferredId: 2,
      },
    }
    const result = acceptCommand(seeded, {
      first: { index: 27, id: 28 },
      second: { index: 28, id: 29 },
    })
    expect(result.presentation.events.some(event =>
      event.kind === 'conversion' && event.occupantId === 1)).toBe(true)
    expect(result.game.overlay[0]).toBe(0)
    const converted = result.game.board[0]
    expect(converted?.id).toBe(1)
    expect(converted?.special).toBeDefined()
    const deferred = deferredRecords(result)
    expect(deferred.some(record => recordLivenessIds(record).includes(1))).toBe(false)
    expect(deferred).toHaveLength(0)
  })

  it('excludes all match-created anchors from a Color Bomb activation with multiple ready plans', () => {
    const cells: Record<number, Candy> = {}
    for (let x = 0; x < 4; x += 1) cells[8 + x] = candy(9 + x, 'red')
    for (let x = 0; x < 4; x += 1) cells[40 + x] = candy(41 + x, 'blue')
    cells[27] = { id: 28, color: 'yellow', special: 'bomb' }
    cells[28] = candy(29, 'blue')
    cells[0] = candy(1, 'blue')
    cells[63] = candy(64, 'blue')
    const board = boardWith(cells)
    const fixture = createFixture({ board })
    const state = createResolution(fixture.game)
    const bomb = board[27]!
    const partner = board[28]!
    const result = acceptCommand(state, {
      first: { index: 27, id: bomb.id },
      second: { index: 28, id: partner.id },
    })
    const creations = result.presentation.events.filter(event => event.kind === 'creation')
    expect(creations).toHaveLength(2)
    const createdIds = new Set(creations.map(event => event.occupantId))
    const createdSpecials = [...createdIds].map(id => result.game.board.find(occupant => occupant?.id === id))
    expect(createdSpecials.every(occupant => occupant?.special !== undefined)).toBe(true)
    const bombEvent = result.presentation.events.find(event => event.kind === 'special' && event.special === 'bomb')
    expect(bombEvent?.kind).toBe('special')
    if (bombEvent?.kind !== 'special' || bombEvent.special !== 'bomb') throw new Error('Expected bomb presentation')
    expect(bombEvent.targetColor).toBe('blue')
    const targetIds = (bombEvent.targets ?? []).map(target => target.occupantId)
    for (const createdId of createdIds) expect(targetIds).not.toContain(createdId)
    const bombDamage = result.presentation.events.find(event => event.kind === 'damage' && event.cause?.special === 'bomb')
    if (bombDamage?.kind !== 'damage') throw new Error('Expected bomb damage presentation')
    for (const createdId of createdIds) expect(bombDamage.removedIds).not.toContain(createdId)
    expect(bombDamage.removedIds).toContain(29)
    expect(bombDamage.removedIds).toContain(1)
    expect(bombDamage.removedIds).toContain(64)
    expect(result.game.board.some(occupant => occupant?.id === bomb.id)).toBe(false)
  })
})
