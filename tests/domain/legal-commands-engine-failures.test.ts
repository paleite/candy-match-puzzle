import { describe, expect, it } from 'vitest'

import { createGame } from '../../src/domain/core'
import { attemptResult } from '../../src/domain/scoring'
import { runCalibration } from '../../src/simulation/simulator'
import { greedyReference } from '../../src/solver/beam'
import { rolloutAttempt } from '../../src/solver/rollout'
import { makeLevel, verticalTopology } from './fixtures'

const playable = Array<boolean>(64).fill(false)
playable[0] = true

/** A one-cell playable board cannot contain a legal swap, so opening generation exhausts. */
const failingLevel = makeLevel({ topology: verticalTopology(playable), targetCount: 1, moves: 5 })

describe('[architectural-invariant] engine failures are classified separately from ordinary losses', () => {
  it('keeps failed games safe for attemptResult', () => {
    const game = createGame(1, failingLevel)
    expect(game.status).toBe('failed')
    expect(game.result).toEqual({ levelId: 'fixture-level', score: 0, stars: 0, movesRemaining: 5 })
    expect(attemptResult(game)).toEqual(game.result)
  })

  it('reports engineFailures in calibration and evaluation splits', () => {
    const report = runCalibration(failingLevel, { calibrationRuns: 2, evaluationRuns: 1 })
    expect(report.calibration).toMatchObject({
      runs: 2,
      wins: 0,
      engineFailures: 2,
      winRate: 0,
      meanMovesUsed: 0,
      meanScore: 0,
      meanStars: 0,
      meanShuffles: 0,
      meanObjectiveShortfall: 1,
      meanAttemptsPerWin: null,
    })
    expect(report.evaluation).toMatchObject({ runs: 1, wins: 0, engineFailures: 1, winRate: 0 })
  })

  it('does not count an ordinary lost attempt as an engine failure', () => {
    const losingLevel = makeLevel({ moves: 1, targetCount: 500 })
    const report = runCalibration(losingLevel, { calibrationRuns: 1, evaluationRuns: 1 })
    expect(report.calibration.wins).toBe(0)
    expect(report.calibration.engineFailures).toBe(0)
    expect(report.evaluation.engineFailures).toBe(0)
    expect(greedyReference(losingLevel, 1)).toMatchObject({ won: false, engineFailed: false, movesLeft: 0 })
    expect(rolloutAttempt(losingLevel, 1, { samples: 1, depth: 1 })).toMatchObject({ won: false, engineFailed: false, movesLeft: 0 })
  })

  it('exposes engineFailed from greedyReference and rolloutAttempt without throwing', () => {
    expect(greedyReference(failingLevel, 1)).toEqual({
      won: false,
      engineFailed: true,
      movesLeft: 5,
      shortfall: 1,
    })
    expect(rolloutAttempt(failingLevel, 1, { samples: 1, depth: 1 })).toEqual({
      won: false,
      engineFailed: true,
      movesLeft: 5,
      shortfall: 1,
      path: [],
    })
  })
})
