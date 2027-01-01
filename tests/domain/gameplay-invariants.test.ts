import { describe, expect, it } from 'vitest'

import { type Candy, createGame, type Game, size } from '../../src/domain/core'
import { schedule } from '../../src/domain/event-queue'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { validateCommand } from '../../src/domain/interaction'
import { appendPresentation, emptyPresentationLog, type PresentationEvent, type PresentationPayload } from '../../src/domain/presentation'
import {
  advanceResolution,
  createResolution,
  type Resolution,
} from '../../src/domain/resolution'
import { groups } from '../../src/domain/specials'
import type { Level } from '../../src/levels/schema'
import { checkGameStructure, checkLevelDefinition, checkResolutionState, checkSettledGame, checkTickTransition, summarizeResolution } from '../../src/verification/invariants'
import { hasLegalSwap, legalSwapCommands } from '../../src/verification/legal-swaps'
import type { InvariantId } from '../../src/verification/types'
import { boardLayout, createFixture, type Fixture } from './fixtures'

const deadlockColors = ['R', 'G', 'Y', 'P', 'B', 'O'] as const
const deadlockLayout = Array.from({ length: 8 }, (_row, row) =>
  Array.from({ length: 8 }, (_column, column) => deadlockColors[(row + column) % deadlockColors.length]).join(' '))

function seenOf(game: Game): Set<number> {
  const ids = new Set<number>()
  for (const occupant of game.board) if (occupant) ids.add(occupant.id)
  return ids
}

function checkState(state: Resolution, maxPendingEvents = 1024) {
  return checkResolutionState(state, {
    level: state.game.level,
    seenIds: seenOf(state.game),
    maxPendingEvents,
  })
}

function invariantsOf(violations: readonly { invariant: InvariantId }[]): InvariantId[] {
  return violations.map(violation => violation.invariant)
}

function withGame(resolution: Resolution, patch: Partial<Game>): Resolution {
  return { ...resolution, game: { ...resolution.game, ...patch } }
}

function liveResolution(fixture: Fixture): Resolution {
  return createResolution(fixture.game)
}

function eventAt(tick: number, payload: PresentationPayload): PresentationEvent {
  return appendPresentation(emptyPresentationLog(), tick, [payload]).events[0]!
}

function legalFixture(): Fixture {
  return createFixture({
    layout: boardLayout({ '0,2': 'R', '1,1': 'R' }),
    seed: 11,
  })
}

describe('[verification-invariant] board dimensions, topology and identities', () => {
  it('validates a clean level definition and fixture board', () => {
    const fixture = legalFixture()
    expect(checkLevelDefinition(fixture.level)).toEqual([])
    expect(checkGameStructure(fixture.game, fixture.level)).toEqual([])
    expect(checkSettledGame(fixture.game, fixture.level)).toEqual([])
    expect(checkState(liveResolution(fixture))).toEqual([])
  })

  it('rejects malformed level terrain and board dimensions', () => {
    const fixture = legalFixture()
    const malformedLevel = { ...fixture.level, jelly: [] } as unknown as Level
    expect(invariantsOf(checkLevelDefinition(malformedLevel))).toContain('board-dimensions-topology')
    const truncated = { ...fixture.game, board: fixture.game.board.slice(0, 63) } as Game
    expect(invariantsOf(checkGameStructure(truncated, fixture.level))).toContain('board-dimensions-topology')
    const wrongLayers = { ...fixture.game, overlay: [] } as unknown as Game
    expect(invariantsOf(checkGameStructure(wrongLayers, fixture.level))).toContain('board-dimensions-topology')
  })

  it('detects duplicate occupant ids, id >= nextId and invalid colors', () => {
    const fixture = legalFixture()
    const first = fixture.game.board[0]!
    const second = fixture.game.board[1]!
    const duplicateBoard = [...fixture.game.board]
    duplicateBoard[1] = { ...second, id: first.id }
    const duplicate = { ...fixture.game, board: duplicateBoard }
    expect(invariantsOf(checkGameStructure(duplicate, fixture.level))).toContain('unique-occupant-identities')

    const highIdBoard = [...fixture.game.board]
    highIdBoard[0] = { ...first, id: fixture.game.nextId }
    expect(invariantsOf(checkGameStructure({ ...fixture.game, board: highIdBoard }, fixture.level))).toContain('unique-occupant-identities')

    const invalidColorBoard = [...fixture.game.board]
    invalidColorBoard[0] = { ...first, color: 'teal' } as unknown as Candy
    expect(invariantsOf(checkGameStructure({ ...fixture.game, board: invalidColorBoard }, fixture.level))).toContain('occupant-cell-compatibility')
  })

  it('rejects occupants on non-playable cells and incompatible special kinds', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': '#' }) })
    const occupant = fixture.game.board[1]!
    const board = [...fixture.game.board]
    board[0] = occupant
    const onVoid = { ...fixture.game, board, nextId: Math.max(fixture.game.nextId, occupant.id + 1) }
    expect(invariantsOf(checkGameStructure(onVoid, fixture.level))).toContain('occupant-cell-compatibility')

    const conflictBoard = [...fixture.game.board]
    conflictBoard[0] = { ...fixture.game.board[0]!, special: 'wrapped', licorice: true } as unknown as Candy
    expect(invariantsOf(checkGameStructure({ ...fixture.game, board: conflictBoard }, fixture.level))).toContain('occupant-cell-compatibility')
  })

  it('detects blocker occupancy inconsistencies', () => {
    const fixture = legalFixture()
    const chocolate = fixture.game.chocolate.map((_value, index) => index === 0)
    expect(invariantsOf(checkGameStructure({ ...fixture.game, chocolate }, fixture.level))).toContain('blocker-occupancy-consistency')
    const overlay = fixture.game.overlay.map((_value, index) => index === 0 ? 1 : 0)
    expect(invariantsOf(checkGameStructure({ ...fixture.game, chocolate, overlay }, fixture.level))).toContain('blocker-occupancy-consistency')
    const frosting = fixture.game.frosting.map((_value, index) => index === 0 ? 1 : 0)
    expect(invariantsOf(checkGameStructure({ ...fixture.game, frosting }, fixture.level))).toContain('blocker-occupancy-consistency')
  })

  it('validates objective counters, scores and terminal result consistency', () => {
    const fixture = legalFixture()
    expect(invariantsOf(checkGameStructure({ ...fixture.game, score: -1 }, fixture.level))).toContain('objective-score-validity')
    expect(invariantsOf(checkGameStructure({ ...fixture.game, remaining: -1 }, fixture.level))).toContain('objective-score-validity')
    expect(invariantsOf(checkGameStructure({ ...fixture.game, moves: -1 }, fixture.level))).toContain('objective-score-validity')
    expect(invariantsOf(checkGameStructure({ ...fixture.game, remaining: fixture.level.targetCount + 1 }, fixture.level))).toContain('objective-score-validity')
    expect(invariantsOf(checkGameStructure({
      ...fixture.game,
      status: 'won',
      result: { levelId: fixture.level.id, score: 1, stars: 0, movesRemaining: 0 },
    }, fixture.level))).toContain('terminal-state-consistency')
    expect(invariantsOf(checkGameStructure({ ...fixture.game, status: 'lost', result: null }, fixture.level))).toContain('terminal-state-consistency')
  })
})

describe('[verification-invariant] settled-board and phase-appropriate checks', () => {
  it('flags unresolved matches and dead boards only once settled', () => {
    const matchFixture = createFixture({ layout: boardLayout({ '0,0': 'R', '0,1': 'R', '0,2': 'R' }) })
    expect(groups(matchFixture.game.board, size).length).toBeGreaterThan(0)
    expect(invariantsOf(checkSettledGame(matchFixture.game, matchFixture.level))).toContain('unresolved-matches-on-settled-board')
    const pendingMatch = { ...createResolution(matchFixture.game), queue: schedule(createResolution(matchFixture.game).queue, 0, 'match', { kind: 'match' as const }) }
    expect(invariantsOf(checkState(pendingMatch))).not.toContain('unresolved-matches-on-settled-board')

    const deadFixture = createFixture({ layout: deadlockLayout, seed: 53 })
    expect(groups(deadFixture.game.board, size)).toEqual([])
    expect(hasLegalSwap(deadFixture.game)).toBe(false)
    expect(invariantsOf(checkSettledGame(deadFixture.game, deadFixture.level))).toContain('legal-command-on-settled-board')
    const pendingDead = { ...createResolution(deadFixture.game), queue: schedule(createResolution(deadFixture.game).queue, 0, 'match', { kind: 'match' as const }) }
    expect(invariantsOf(checkState(pendingDead))).not.toContain('legal-command-on-settled-board')
  })

  it('allows an in-flight board match without treating it as a terminal violation', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'R', '0,1': 'R', '0,2': 'R' }) })
    const base = createResolution(fixture.game)
    const pendingMatch = { ...base, queue: schedule(base.queue, 0, 'match', { kind: 'match' as const }) }
    const violations = checkState(pendingMatch)
    expect(invariantsOf(violations)).not.toContain('unresolved-matches-on-settled-board')
    expect(violations).toEqual([])
  })
})

describe('[verification-invariant] movement reservations and stale arrivals', () => {
  it('accepts a consistent moving reservation and rejects conflicting or dangling ones', () => {
    const fixture = legalFixture()
    const base = createResolution(fixture.game)
    const id = fixture.game.board[0]!.id
    const consistent: Resolution = {
      ...base,
      moving: new Set([id]),
      queue: schedule(base.queue, 1, 'arrival', { kind: 'arrival', occupantId: id, destination: 0 }),
    }
    expect(checkState(consistent)).toEqual([])

    const wrongDestination: Resolution = {
      ...base,
      moving: new Set([id]),
      queue: schedule(base.queue, 1, 'arrival', { kind: 'arrival', occupantId: id, destination: 5 }),
    }
    expect(invariantsOf(checkState(wrongDestination))).toContain('movement-reservations')

    const other = fixture.game.board[1]!
    const conflict: Resolution = {
      ...base,
      moving: new Set([id, other.id]),
      queue: schedule(
        schedule(base.queue, 1, 'arrival', { kind: 'arrival', occupantId: id, destination: 1 }),
        1,
        'arrival',
        { kind: 'arrival', occupantId: other.id, destination: 1 },
      ),
    }
    const conflictViolations = invariantsOf(checkState(conflict))
    expect(conflictViolations).toContain('simultaneous-destination-conflicts')
    expect(conflictViolations).toContain('movement-reservations')

    const dangling: Resolution = { ...base, moving: new Set([id]), settling: new Set([id]) }
    expect(invariantsOf(checkState(dangling))).toContain('moving-settling-membership')

    const absent: Resolution = { ...base, moving: new Set([9999]), settling: new Set([9998]) }
    expect(invariantsOf(checkState(absent))).toContain('moving-settling-membership')
  })

  it('cancels stale arrivals without forming settling membership or changing the board', () => {
    const fixture = legalFixture()
    const base = createResolution(fixture.game)
    const removedId = fixture.game.board[0]!.id
    const stale: Resolution = {
      ...base,
      queue: schedule(base.queue, 1, 'arrival', { kind: 'arrival', occupantId: removedId, destination: 0 }),
    }
    const advanced = advanceResolution(stale, 1, gameplayRules)
    expect(advanced.settling.has(removedId)).toBe(false)
    expect(advanced.moving.has(removedId)).toBe(false)
    expect(advanced.game.board).toEqual(fixture.game.board)
    expect(advanced.queue.pending.some(event => event.payload.kind === 'arrival')).toBe(false)
    expect(checkState(advanced)).toEqual([])

    const missingBoard = [...fixture.game.board]
    missingBoard[0] = null
    const missing: Resolution = {
      ...createResolution({ ...fixture.game, board: missingBoard }),
      queue: schedule(base.queue, 1, 'arrival', { kind: 'arrival', occupantId: removedId, destination: 0 }),
    }
    const missingAdvanced = advanceResolution(missing, 1, gameplayRules)
    expect(missingAdvanced.settling.has(removedId)).toBe(false)
    expect(missingAdvanced.moving.has(removedId)).toBe(false)
  })

  it('reports stale-arrival cancellation violations when an arrival becomes settling or moving', () => {
    const fixture = legalFixture()
    const previous = createResolution(fixture.game)
    const id = fixture.game.board[0]!.id
    const base = { ...previous, queue: { ...previous.queue, tick: 1 } }
    const withSettling: Resolution = { ...base, settling: new Set([id]) }
    const settlingViolations = checkTickTransition(previous, withSettling, {
      level: fixture.level,
      presentation: [],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [{ sequence: 0, occupantId: id }],
      previousTick: 0,
    })
    expect(invariantsOf(settlingViolations)).toContain('stale-arrival-cancellation')
    const withMoving: Resolution = { ...base, moving: new Set([id]) }
    const movingViolations = checkTickTransition(previous, withMoving, {
      level: fixture.level,
      presentation: [],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [{ sequence: 0, occupantId: id }],
      previousTick: 0,
    })
    expect(invariantsOf(movingViolations)).toContain('stale-arrival-cancellation')
  })
})

describe('[verification-invariant] identity preservation and allocation', () => {
  it('accepts an in-place conversion event that preserves the occupant id', () => {
    const fixture = legalFixture()
    const previous = createResolution(fixture.game)
    const occupant = fixture.game.board[0]!
    const board = [...fixture.game.board]
    board[0] = { id: occupant.id, color: occupant.color, special: 'vertical' }
    const next: Resolution = {
      ...previous,
      game: { ...fixture.game, board },
      queue: { ...previous.queue, tick: 1 },
    }
    const creation: PresentationEvent = eventAt(1, { kind: 'creation', anchor: 0, occupantId: occupant.id, color: occupant.color, special: 'vertical' })
    const violations = checkTickTransition(previous, next, {
      level: fixture.level,
      presentation: [creation],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [],
      previousTick: 0,
    })
    expect(violations).toEqual([])
  })

  it('rejects new-id replacement or silent appearance changes without conversion events', () => {
    const fixture = legalFixture()
    const previous = createResolution(fixture.game)
    const occupant = fixture.game.board[0]!
    const newId = fixture.game.nextId
    const board = [...fixture.game.board]
    board[0] = { id: newId, color: occupant.color, special: 'vertical' }
    const next: Resolution = {
      ...previous,
      game: { ...fixture.game, board, nextId: newId + 1 },
      queue: { ...previous.queue, tick: 1 },
    }
    const creationNewId: PresentationEvent = eventAt(1, { kind: 'creation', anchor: 0, occupantId: newId, color: occupant.color, special: 'vertical' })
    const removeOld: PresentationEvent = eventAt(1, { kind: 'remove', occupantId: occupant.id, cell: 0 })
    const replaced = invariantsOf(checkTickTransition(previous, next, {
      level: fixture.level,
      presentation: [creationNewId, removeOld],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [],
      previousTick: 0,
    }))
    expect(replaced).toContain('identity-preservation')

    const silentBoard = [...fixture.game.board]
    silentBoard[0] = { id: occupant.id, color: occupant.color, special: 'vertical' }
    const silentNext: Resolution = {
      ...previous,
      game: { ...fixture.game, board: silentBoard },
      queue: { ...previous.queue, tick: 1 },
    }
    expect(invariantsOf(checkTickTransition(previous, silentNext, {
      level: fixture.level,
      presentation: [],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [],
      previousTick: 0,
    }))).toContain('identity-preservation')
  })

  it('rejects unexplained removals and retired-id reuse', () => {
    const fixture = legalFixture()
    const previous = createResolution(fixture.game)
    const removed = fixture.game.board[0]!
    const board = [...fixture.game.board]
    board[0] = null
    const next: Resolution = {
      ...previous,
      game: { ...fixture.game, board },
      queue: { ...previous.queue, tick: 1 },
    }
    expect(invariantsOf(checkTickTransition(previous, next, {
      level: fixture.level,
      presentation: [],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [],
      previousTick: 0,
    }))).toContain('identity-preservation')

    const retiredId = fixture.game.nextId
    const reusedBoard = [...fixture.game.board]
    reusedBoard[0] = { id: retiredId, color: removed.color }
    const reusedNext: Resolution = {
      ...previous,
      game: { ...fixture.game, board: reusedBoard, nextId: retiredId + 1 },
      queue: { ...previous.queue, tick: 1 },
    }
    const spawn: PresentationEvent = eventAt(1, { kind: 'spawn', occupantId: retiredId, cell: 0, color: removed.color, source: 'dispenser' })
    expect(invariantsOf(checkTickTransition(previous, reusedNext, {
      level: fixture.level,
      presentation: [spawn],
      seenIds: new Set([...seenOf(fixture.game), retiredId]),
      retiredIds: new Set([retiredId]),
      staleArrivals: [],
      previousTick: 0,
    }))).toContain('identity-preservation')
  })
})

describe('[verification-invariant] progression, temporary wrapped and deferred ownership', () => {
  it('detects score, objective and moves progression violations per tick', () => {
    const fixture = legalFixture()
    const previous = createResolution(fixture.game)
    const check = (patch: Partial<Game>) => invariantsOf(checkTickTransition(previous, withGame({ ...previous, queue: { ...previous.queue, tick: 1 } }, patch), {
      level: fixture.level,
      presentation: [],
      seenIds: seenOf(fixture.game),
      retiredIds: new Set(),
      staleArrivals: [],
      previousTick: 0,
    }))
    expect(check({ score: -1 })).toContain('score-objective-progression')
    expect(check({ score: fixture.game.score + 10 })).not.toContain('score-objective-progression')
    expect(check({ remaining: fixture.game.remaining + 1 })).toContain('score-objective-progression')
    expect(check({ jelly: fixture.game.jelly.map((value, index) => index === 0 ? value + 1 : value) })).toContain('score-objective-progression')
    expect(check({ moves: fixture.game.moves - 2 })).toContain('score-objective-progression')
    expect(check({ moves: fixture.game.moves + 1 })).toContain('score-objective-progression')
    expect(check({ moves: fixture.game.moves - 1 })).not.toContain('score-objective-progression')
    expect(check({ shuffles: -1 })).toContain('score-objective-progression')
  })

  it('requires temporary wrapped stability scheduling and rejects orphan provenance', () => {
    const fixture = legalFixture()
    const base = createResolution(fixture.game)
    const source = fixture.game.board[1]!
    const board = [...fixture.game.board]
    board[0] = {
      id: fixture.game.board[0]!.id,
      color: 'red',
      temporary: { kind: 'wrapped', countdown: 3, radius: 1, sourceId: source.id, createdTick: 0, causes: [] },
    }
    const withoutStability: Resolution = { ...base, game: { ...fixture.game, board } }
    expect(invariantsOf(checkState(withoutStability))).toContain('temporary-wrapped-orphans')
    const withStability: Resolution = {
      ...withoutStability,
      queue: schedule(base.queue, 1, 'stability', { kind: 'stability' }),
    }
    expect(invariantsOf(checkState(withStability))).not.toContain('temporary-wrapped-orphans')
    expect(invariantsOf(checkGameStructure({ ...fixture.game, board }, fixture.level, { seenIds: new Set([board[0].id]) }))).toContain('temporary-wrapped-orphans')
    const selfSourceBoard = [...board]
    selfSourceBoard[0] = {
      ...board[0],
      temporary: { kind: 'wrapped', countdown: 3, radius: 1, sourceId: selfSourceBoard[0]!.id, createdTick: 0, causes: [] },
    }
    expect(invariantsOf(checkGameStructure({ ...fixture.game, board: selfSourceBoard }, fixture.level))).toContain('temporary-wrapped-orphans')
  })

  it('detects obsolete or orphaned deferred match ownership', () => {
    const fixture = legalFixture()
    const base = createResolution(fixture.game)
    const liveMemberIds = [fixture.game.board[0]!.id, fixture.game.board[1]!.id, fixture.game.board[2]!.id]
    const wakeQueue = schedule(base.queue, 1, 'match', { kind: 'match' as const })
    const active: Resolution = {
      ...base,
      chocolateCommands: [false],
      queue: wakeQueue,
      matchContext: {
        ...base.matchContext,
        nextDeferredId: 2,
        deferred: new Map([[1, { id: 1, memberIds: liveMemberIds, owners: [{ id: 1, causes: [0] }] }]]),
      },
    }
    expect(invariantsOf(checkState(active))).not.toContain('deferred-match-ownership')

    const absentMember: Resolution = {
      ...active,
      matchContext: {
        ...active.matchContext,
        deferred: new Map([[1, { id: 1, memberIds: [9999], owners: [{ id: 1, causes: [0] }] }]]),
      },
    }
    expect(invariantsOf(checkState(absentMember))).toContain('deferred-match-ownership')

    const completedCause: Resolution = { ...active, chocolateCommands: [null] }
    expect(invariantsOf(checkState(completedCause))).toContain('deferred-match-ownership')

    const noWakeup: Resolution = {
      ...active,
      queue: base.queue,
      matchContext: {
        ...active.matchContext,
        deferred: new Map([[1, { id: 1, memberIds: liveMemberIds, owners: [{ id: 1, causes: [0] }] }]]),
      },
    }
    expect(invariantsOf(checkState(noWakeup))).toContain('deferred-match-ownership')

    const pendingOwner: Resolution = {
      ...base,
      chocolateCommands: [false],
      matchContext: { ...base.matchContext, pendingOwners: [{ id: 1, causes: [0] }] },
    }
    expect(invariantsOf(checkState(pendingOwner))).toContain('deferred-match-ownership')
  })

  it('detects queue bound violations and duplicate match wakeups', () => {
    const fixture = legalFixture()
    const base = createResolution(fixture.game)
    const twoEvents = schedule(
      schedule(base.queue, 1, 'arrival', { kind: 'arrival', occupantId: fixture.game.board[0]!.id, destination: 0 }),
      1,
      'transport',
      { kind: 'transport' },
    )
    const bounded: Resolution = { ...base, moving: new Set([fixture.game.board[0]!.id]), queue: twoEvents }
    expect(invariantsOf(checkState(bounded, 1))).toContain('bounded-event-processing')
    const duplicateMatch = schedule(
      schedule(base.queue, 1, 'match', { kind: 'match' as const }),
      2,
      'match',
      { kind: 'match' as const },
    )
    expect(invariantsOf(checkState({ ...base, queue: duplicateMatch }))).toContain('bounded-event-processing')
  })
})

describe('[verification-invariant] legal swap enumeration', () => {
  it('matches brute-force validateCommand enumeration over adjacent pairs', () => {
    const layouts = [
      boardLayout({ '0,2': 'R', '1,1': 'R' }),
      boardLayout({ '0,3': 'G:b', '0,4': 'G:f' }),
      deadlockLayout,
    ]
    for (const layout of layouts) {
      const fixture = createFixture({ layout, seed: 13 })
      const game = fixture.game
      const brute = []
      const idle = new Set<number>()
      for (let index = 0; index < game.board.length; index++) {
        const occupant = game.board[index]
        if (!occupant) continue
        const neighbors: number[] = []
        if (index % size + 1 < size) neighbors.push(index + 1)
        if (index + size < game.board.length) neighbors.push(index + size)
        for (const neighbor of neighbors) {
          const other = game.board[neighbor]
          if (!other) continue
          const forward = { first: { index, id: occupant.id }, second: { index: neighbor, id: other.id } }
          if (validateCommand(game, idle, forward, size)) brute.push(forward)
          const reverse = { first: { index: neighbor, id: other.id }, second: { index, id: occupant.id } }
          if (validateCommand(game, idle, reverse, size)) brute.push(reverse)
        }
      }
      expect(legalSwapCommands(game)).toEqual(brute)
    }
  })

  it('finds both directions for a directional special-special swap and none on deadlock', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'R:v', '0,1': 'B:v' }), seed: 17 })
    const commands = legalSwapCommands(fixture.game)
    const pair = commands.filter(command =>
      (command.first.index === 0 && command.second.index === 1)
      || (command.first.index === 1 && command.second.index === 0),
    )
    expect(pair).toHaveLength(2)
    expect(hasLegalSwap(fixture.game)).toBe(true)
    expect(hasLegalSwap(createFixture({ layout: deadlockLayout }).game)).toBe(false)
  })
})

describe('[verification-invariant] canonical summary and deterministic phase labels', () => {
  it('summarizes resolution state deterministically', () => {
    const fixture = legalFixture()
    const state = createResolution(fixture.game)
    const summary = summarizeResolution(state)
    expect(summary.tick).toBe(0)
    expect(summary.phase).toBe('settled')
    expect(summary.moving).toEqual([])
    expect(summary.pending).toEqual([])
    expect(summary.boardAllIdle).toBe(false)
    const fresh = createGame(fixture.level.seed, fixture.level)
    expect(summarizeResolution(createResolution(fresh)).phase).toBe('settled')
  })
})
