import { describe, expect, it } from 'vitest'

import { recordDamage } from '../../src/domain/causality'
import type { Candy, Color } from '../../src/domain/core'
import { applyDamage } from '../../src/domain/damage'
import { resolveWrappedEffect } from '../../src/domain/delayed-effects'
import { drainResolution } from '../../src/domain/drain-resolution'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { startWave } from '../../src/domain/match-wave'
import { advanceResolution, createResolution, emitPresentation, enqueueCommand, type Resolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, makeTopology, withPendingArrival } from './fixtures'

type Edge = { source: number; destination: number; kind: 'vertical' | 'diagonal' | 'portal' }

function emptyBoard(): (Candy | null)[] {
  return Array<Candy | null>(64).fill(null)
}

function candy(id: number, color: Color, extra: Partial<Candy> = {}): Candy {
  return { id, color, ...extra }
}

function mask(indices: readonly number[]): boolean[] {
  const cells = Array<boolean>(64).fill(false)
  for (const index of indices) cells[index] = true
  return cells
}

function topology(playable: readonly number[], edges: readonly Edge[] = [], dispensers: readonly number[] = playable) {
  return makeTopology({ playable: mask(playable), dispensers: [...dispensers], edges: [...edges] })
}

function pending(resolution: Resolution, occupantId: number, destination: number, tick: number): Resolution {
  return withPendingArrival(resolution, occupantId, destination, tick)
}

function deferredRecords(resolution: Resolution) {
  return [...resolution.matchContext.deferred.values()]
}

describe('[architectural-invariant] R01-R04 joint and causal transport dependency', () => {
  it('R01 defers for two incoming candies that jointly complete a cross', () => {
    const board = emptyBoard()
    const cells = [11, 19, 27, 18, 20]
    cells.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    const leftMover = board[18]!.id
    const rightMover = board[20]!.id
    let state = pending(fixture.resolution, leftMover, 18, 1)
    state = pending(state, rightMover, 20, 1)
    const deferred = resolveMatches(state)
    expect(deferredRecords(deferred)).toHaveLength(1)
    expect(deferredRecords(deferred)[0]!.memberIds).toEqual([11, 19, 27].map(index => fixture.game.board[index]!.id))
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[19]?.special).toBe('wrapped')
  })

  it('R02 defers for two incoming candies that complete a line-and-square formation', () => {
    const board = emptyBoard()
    const cells = [26, 27, 28, 34, 35]
    cells.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    const leftMover = board[34]!.id
    const rightMover = board[35]!.id
    let state = pending(fixture.resolution, leftMover, 34, 1)
    state = pending(state, rightMover, 35, 1)
    const deferred = resolveMatches(state)
    expect(deferredRecords(deferred)).toHaveLength(1)
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[26]?.special).toBe('fish')
  })

  it('R03 joins two independent match groups through two incoming candies', () => {
    const board = emptyBoard()
    const cells = Array.from({ length: 8 }, (_, column) => 24 + column)
    cells.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    let state = pending(fixture.resolution, board[27]!.id, 27, 1)
    state = pending(state, board[28]!.id, 28, 1)
    const deferred = resolveMatches(state)
    expect(deferredRecords(deferred)).toHaveLength(2)
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[24]?.special).toBe('bomb')
    expect(final.game.board.filter(occupant => occupant?.special === 'bomb')).toHaveLength(1)
  })

  it('R04 resolves immediately when a mover traverses an ineligible intermediate matching position', () => {
    const board = emptyBoard()
    const patternIndices = [43, 51, 59]
    patternIndices.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    board[27] = candy(4, 'blue')
    const edges: Edge[] = [
      { source: 27, destination: 35, kind: 'vertical' },
      { source: 35, destination: 19, kind: 'portal' },
    ]
    const fixture = createFixture({
      board,
      level: { topology: topology([43, 51, 59, 35, 27, 19], edges, [43, 51, 59, 27]) },
    })
    const state = pending(fixture.resolution, board[27].id, 27, 1)
    const result = resolveMatches(state)
    expect(deferredRecords(result)).toHaveLength(0)
    for (const index of patternIndices) expect(result.game.board[index]).toBeNull()
  })
})

describe('[architectural-invariant] R05-R07 authoritative transport allocation', () => {
  it('R05 defers when a committed transport vacancy lets an incoming candy complete a four-match', () => {
    const board = emptyBoard()
    const patternIndices = [25, 26, 27]
    patternIndices.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const blockerId = 10
    board[24] = candy(blockerId, 'red')
    board[8] = candy(11, 'blue')
    const edges: Edge[] = [
      { source: 24, destination: 31, kind: 'vertical' },
      { source: 8, destination: 24, kind: 'vertical' },
    ]
    const fixture = createFixture({
      board,
      level: { topology: topology([8, 24, 31, 25, 26, 27], edges, [8, 25, 26, 27]) },
    })
    const state = pending(fixture.resolution, board[8].id, 8, 1)
    const deferred = resolveMatches(state)
    expect(deferredRecords(deferred)).toHaveLength(1)
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[24]?.special).toBe('vertical')
  })

  it('R06 uses the globally allocated winner when two occupants compete for one destination', () => {
    const baseBoard = emptyBoard()
    const patternIndices = [25, 26, 27]
    patternIndices.forEach((index, offset) => { baseBoard[index] = candy(offset + 1, 'blue') })
    const edges: Edge[] = [
      { source: 0, destination: 24, kind: 'portal' },
      { source: 7, destination: 24, kind: 'portal' },
    ]
    const playable = [25, 26, 27, 24, 0, 7]

    const blueWinner = emptyBoard()
    for (const index of patternIndices) blueWinner[index] = baseBoard[index]!
    blueWinner[0] = candy(4, 'blue')
    blueWinner[7] = candy(5, 'red')
    const blueFixture = createFixture({ board: blueWinner, level: { topology: topology(playable, edges, [0, 7, 25, 26, 27]) } })
    let blueState = pending(blueFixture.resolution, blueWinner[0].id, 0, 1)
    blueState = pending(blueState, blueWinner[7].id, 7, 1)
    const blueDeferred = resolveMatches(blueState)
    expect(deferredRecords(blueDeferred)).toHaveLength(1)
    expect(drainResolution(blueDeferred, gameplayRules).game.board[24]?.special).toBe('vertical')

    const redWinner = emptyBoard()
    for (const index of patternIndices) redWinner[index] = baseBoard[index]!
    redWinner[0] = candy(4, 'red')
    redWinner[7] = candy(5, 'blue')
    const redFixture = createFixture({ board: redWinner, level: { topology: topology(playable, edges, [0, 7, 25, 26, 27]) } })
    let redState = pending(redFixture.resolution, redWinner[0].id, 0, 1)
    redState = pending(redState, redWinner[7].id, 7, 1)
    const ready = resolveMatches(redState)
    expect(deferredRecords(ready)).toHaveLength(0)
    for (const index of patternIndices) expect(ready.game.board[index]).toBeNull()
  })

  it('R07 follows global priority instead of an occupant’s individually preferred edge', () => {
    const board = emptyBoard()
    const patternIndices = [25, 26, 27]
    patternIndices.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    board[0] = candy(4, 'red')
    board[7] = candy(5, 'blue')
    const edges: Edge[] = [
      { source: 0, destination: 63, kind: 'vertical' },
      { source: 7, destination: 63, kind: 'vertical' },
      { source: 0, destination: 24, kind: 'diagonal' },
      { source: 7, destination: 24, kind: 'portal' },
    ]
    const fixture = createFixture({
      board,
      level: { topology: topology([25, 26, 27, 24, 63, 0, 7], edges, [0, 7, 25, 26, 27]) },
    })
    let state = pending(fixture.resolution, board[0].id, 0, 1)
    state = pending(state, board[7].id, 7, 1)
    const deferred = resolveMatches(state)
    expect(deferredRecords(deferred)).toHaveLength(1)
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[24]?.special).toBe('vertical')
  })
})

describe('[architectural-invariant] R08-R16 owned deferred context and lifecycle', () => {
  it('R08 preserves independent preferred anchors for two deferred player matches', () => {
    const board = emptyBoard()
    const blue = [8, 9, 10, 11]
    const red = [40, 41, 42, 43]
    for (const [offset, index] of [...blue, ...red].entries()) board[index] = candy(offset + 1, blue.includes(index) ? 'blue' : 'red')
    const fixture = createFixture({ board, level: { topology: topology([...blue, ...red]) } })
    let state = pending(fixture.resolution, board[11]!.id, 11, 2)
    state = pending(state, board[43]!.id, 43, 2)
    const preferredBlue = board[9]!.id
    const preferredRed = board[41]!.id
    state = resolveMatches(state, { preferredOccupantIds: [preferredBlue] })
    state = resolveMatches(state, { preferredOccupantIds: [preferredRed] })
    const owners = deferredRecords(state).flatMap(record => record.owners)
    expect(owners.map(owner => owner.preferredOccupantIds)).toEqual(expect.arrayContaining([[preferredBlue], [preferredRed]]))
    const final = drainResolution(state, gameplayRules)
    expect(final.game.board[9]?.special).toBe('vertical')
    expect(final.game.board[41]?.special).toBe('vertical')
  })

  it('R09 preserves a deferred command’s anchor when a second command resolves independently', () => {
    const board = emptyBoard()
    board[8] = candy(1, 'blue')
    board[9] = candy(2, 'blue')
    board[10] = candy(3, 'blue')
    board[11] = candy(4, 'red')
    board[12] = candy(5, 'blue')
    board[19] = candy(6, 'blue')
    board[40] = candy(7, 'green')
    board[41] = candy(8, 'green')
    board[42] = candy(9, 'red')
    board[43] = candy(10, 'green')
    board[50] = candy(11, 'green')
    const cells = [8, 9, 10, 11, 12, 19, 40, 41, 42, 43, 50]
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    let state = pending(fixture.resolution, board[12].id, 12, 3)
    const first = {
      first: { index: 11, id: board[11].id },
      second: { index: 19, id: board[19].id },
    }
    const second = {
      first: { index: 42, id: board[42].id },
      second: { index: 50, id: board[50].id },
    }
    state = enqueueCommand(state, first)
    state = enqueueCommand(state, second)
    state = advanceResolution(state, 0, gameplayRules)
    expect(state.game.board[42]?.special).toBe('vertical')
    expect(deferredRecords(state)).toHaveLength(1)
    const final = drainResolution(state, gameplayRules)
    expect(final.game.board[11]?.special).toBe('bomb')
    expect(final.game.board.filter(occupant => occupant?.special === 'bomb')).toHaveLength(1)
  })

  it('R10 releases a deferred formation destroyed by a special effect', () => {
    const board = emptyBoard()
    for (const [offset, index] of [9, 10, 11].entries()) board[index] = candy(offset + 1, 'blue')
    board[12] = candy(4, 'blue')
    board[19] = candy(5, 'purple', { armed: true })
    const fixture = createFixture({ board, level: { topology: topology([9, 10, 11, 12, 19]) } })
    let state = pending(fixture.resolution, board[12].id, 12, 5)
    state = resolveMatches(state)
    expect(deferredRecords(state)).toHaveLength(1)
    state = {
      ...state,
      chocolateCommands: [false],
      cellCauses: new Map([9, 10, 11].map(index => [index, [0]])),
    }
    const started = startWave(state, 'command')
    const damaged = resolveWrappedEffect(started.state, board[19].id, 1)
    expect(deferredRecords(damaged)).toHaveLength(0)
    const completed = gameplayRules.complete(damaged)
    expect(completed.chocolateCommands).toEqual([null])
  })

  it('R11 completes one command while another remains deferred', () => {
    const board = emptyBoard()
    for (const [offset, index] of [9, 10, 11].entries()) board[index] = candy(offset + 1, 'blue')
    board[12] = candy(4, 'blue')
    for (const [offset, index] of [41, 42, 43].entries()) board[index] = candy(offset + 5, 'red')
    board[44] = candy(8, 'red')
    const fixture = createFixture({ board, level: { topology: topology([9, 10, 11, 12, 41, 42, 43, 44]) } })
    let state = pending(fixture.resolution, board[12].id, 12, 5)
    state = pending(state, board[44].id, 44, 5)
    state = {
      ...state,
      chocolateCommands: [false, false],
      cellCauses: new Map<number, readonly number[]>([
        ...[9, 10, 11].map(index => [index, [0]] as const),
        ...[41, 42, 43].map(index => [index, [1]] as const),
      ]),
    }
    state = resolveMatches(state)
    expect(deferredRecords(state)).toHaveLength(2)
    const damage = applyDamage(state.game, [{ cells: [11] }])
    state = recordDamage(state, damage.game, [0])
    expect(deferredRecords(state)).toHaveLength(1)
    const completed = gameplayRules.complete(state)
    expect(completed.chocolateCommands).toEqual([null, false])
  })

  it('R12 stores independent owners and causes for one shared formation', () => {
    const board = emptyBoard()
    for (const [offset, index] of [9, 10, 11].entries()) board[index] = candy(offset + 1, 'blue')
    board[12] = candy(4, 'blue')
    const fixture = createFixture({ board, level: { topology: topology([9, 10, 11, 12]) } })
    let state = pending(fixture.resolution, board[12].id, 12, 5)
    state = { ...state, chocolateCommands: [false, false], cellCauses: new Map([[9, [0]], [10, [1]], [11, [0]]]) }
    const ownerA = board[9]!.id
    const ownerB = board[10]!.id
    state = resolveMatches(state, { preferredOccupantIds: [ownerA] })
    state = resolveMatches(state, { preferredOccupantIds: [ownerB] })
    const records = deferredRecords(state)
    expect(records).toHaveLength(1)
    expect(records[0]!.owners).toHaveLength(2)
    expect(records[0]!.owners.map(owner => owner.preferredOccupantIds).sort()).toEqual([[ownerA], [ownerB]].sort())
    expect(gameplayRules.complete(state).chocolateCommands).toEqual([false, false])
    const damage = applyDamage(state.game, [{ cells: [9] }])
    state = recordDamage(state, damage.game, [])
    expect(deferredRecords(state)).toHaveLength(0)
    expect(gameplayRules.complete(state).chocolateCommands).toEqual([null, null])
  })

  it('R13 reclassifies a deferred formation repeatedly without duplicate records', () => {
    const board = emptyBoard()
    const cells = [8, 9, 10, 11, 12]
    cells.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    let state = pending(fixture.resolution, board[11]!.id, 11, 2)
    state = pending(state, board[12]!.id, 12, 4)
    state = resolveMatches(state)
    expect(deferredRecords(state)).toHaveLength(1)
    expect(deferredRecords(state)[0]!.memberIds).toHaveLength(3)
    state = advanceResolution(state, 2, gameplayRules)
    expect(deferredRecords(state)).toHaveLength(1)
    expect(deferredRecords(state)[0]!.memberIds).toHaveLength(4)
    state = advanceResolution(state, 4, gameplayRules)
    expect(state.game.board[8]?.special).toBe('bomb')
    expect(deferredRecords(state)).toHaveLength(0)
  })

  it('R14 keeps one pending match wakeup for repeated deferrals of the same formation', () => {
    const board = emptyBoard()
    const cells = [8, 9, 10, 11]
    cells.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    let state = pending(fixture.resolution, board[11]!.id, 11, 5)
    state = resolveMatches(state)
    state = resolveMatches(state)
    const matches = state.queue.pending.filter(event => event.payload.kind === 'match')
    expect(matches).toHaveLength(1)
    expect(deferredRecords(state)).toHaveLength(1)
  })

  it('R15 ignores an arrival whose occupant was destroyed before its arrival event', () => {
    const board = emptyBoard()
    for (const [offset, index] of [8, 9, 10].entries()) board[index] = candy(offset + 1, 'blue')
    board[11] = candy(4, 'blue')
    board[12] = candy(5, 'purple', { armed: true })
    const fixture = createFixture({ board, level: { topology: topology([8, 9, 10, 11, 12]) } })
    let state = pending(fixture.resolution, board[11].id, 11, 2)
    state = resolveMatches(state)
    const started = startWave(state, 'command')
    state = resolveWrappedEffect(started.state, board[12].id, 1)
    expect(state.moving.has(board[11].id)).toBe(false)
    const originalIds = new Set([board[8]!.id, board[9]!.id, board[10]!.id])
    state = advanceResolution(state, 2, gameplayRules)
    expect(state.game.board.some(occupant => occupant && originalIds.has(occupant.id))).toBe(false)
    expect(deferredRecords(state)).toHaveLength(0)
  })

  it('R16 prevents an obsolete retry from restoring expired anchor context', () => {
    const board = emptyBoard()
    const cells = [8, 9, 10, 11]
    cells.forEach((index, offset) => { board[index] = candy(offset + 1, 'blue') })
    const fixture = createFixture({ board, level: { topology: topology(cells) } })
    let state = pending(fixture.resolution, board[11]!.id, 11, 5)
    state = resolveMatches(state, { preferredOccupantIds: [board[9]!.id] })
    expect(deferredRecords(state)).toHaveLength(1)
    const damage = applyDamage(state.game, [{ cells: [10, 11] }])
    state = recordDamage(state, damage.game, [0])
    state = { ...state, moving: new Set([...state.moving].filter(id => id !== board[11]!.id)) }
    expect(deferredRecords(state)).toHaveLength(0)
    const replacementId = state.game.nextId
    const replacement = [...state.game.board]
    replacement[10] = candy(replacementId, 'blue')
    replacement[11] = candy(replacementId + 1, 'blue')
    state = { ...state, game: { ...state.game, board: replacement, nextId: replacementId + 2 } }
    state = advanceResolution(state, 5, gameplayRules)
    expect(state.game.board[8]?.special).toBe('vertical')
    expect(state.game.board[9]?.special).toBeUndefined()
  })
})

describe('[architectural-invariant] R17-R20 ready commitment and attribution', () => {
  it('R17 cancels a ready group’s creation when an earlier ready special destroys its anchor', () => {
    const layout = boardLayout({
      '1,0': 'R', '1,1': 'R:v', '1,2': 'R',
      '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B',
    })
    const fixture = createFixture({ layout })
    const anchor = fixture.index(3, 1)
    const result = resolveMatches(fixture.resolution, {
      preferredAnchors: [anchor],
      preferredOccupantIds: [fixture.idAt(3, 1)],
    })
    expect(result.presentation.events.some(event => event.kind === 'special' && event.special === 'vertical')).toBe(true)
    expect(result.game.board.some(occupant => occupant?.special === 'bomb')).toBe(false)
    expect(result.game.board[anchor]?.special).toBeUndefined()
  })

  it('R18 lets two ready groups damage the same multilayer blocker', () => {
    const frosting = Array.from({ length: 8 }, (_rowIndex, row) =>
      Array.from({ length: 8 }, (_columnIndex, column) => row === 3 && column === 3 ? '2' : '0').join(''),
    )
    const fixture = createFixture({
      layout: boardLayout({
        '2,2': 'R', '2,3': 'R', '2,4': 'R',
        '3,4': 'B', '4,4': 'B', '5,4': 'B', '6,4': 'G',
      }),
      level: { frosting: frosting.flatMap(row => [...row].map(Number)) },
    })
    const result = resolveMatches(createResolution(fixture.game))
    expect(result.game.frosting[fixture.index(3, 3)]).toBe(0)
  })

  it('R19 preserves independent causal attribution across ready groups', () => {
    const layout = boardLayout({
      '1,0': 'R', '1,1': 'R', '1,2': 'R',
      '5,0': 'B', '5,1': 'B:chocolate', '5,2': 'B',
    })
    const fixture = createFixture({ layout })
    const firstCells = [fixture.index(1, 0), fixture.index(1, 1), fixture.index(1, 2)]
    const secondCells = [fixture.index(5, 0), fixture.index(5, 1), fixture.index(5, 2)]
    const state: Resolution = {
      ...fixture.resolution,
      chocolateCommands: [false, false],
      cellCauses: new Map<number, readonly number[]>([
        ...firstCells.map(index => [index, [0]] as const),
        ...secondCells.map(index => [index, [1]] as const),
      ]),
    }
    const result = resolveMatches(state)
    expect(result.chocolateCommands).toEqual([false, true])
    for (const index of firstCells) expect(result.cellCauses.get(index)).toEqual([0])
    for (const index of secondCells) expect(result.cellCauses.get(index)).toEqual([1])
  })

  it('R20 produces the same logical outcome regardless of accumulated presentation events', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }),
    })
    const plain = resolveMatches(fixture.resolution, { preferredAnchors: [fixture.index(3, 3)] })
    const noisy = resolveMatches(emitPresentation(fixture.resolution, { kind: 'damage', cells: [], removedIds: [] }), { preferredAnchors: [fixture.index(3, 3)] })
    expect(noisy.game.board).toEqual(plain.game.board)
    expect(noisy.game.score).toBe(plain.game.score)
    expect(noisy.game.seed).toBe(plain.game.seed)
    expect(noisy.game.nextId).toBe(plain.game.nextId)
    expect([...noisy.matchContext.deferred.values()]).toEqual([...plain.matchContext.deferred.values()])
  })
})
