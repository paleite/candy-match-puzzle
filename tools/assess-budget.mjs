import { readFileSync } from 'node:fs'
import process from 'node:process'
import { isDeepStrictEqual, parseArgs } from 'node:util'

import { createServer } from 'vite'
import { z } from 'zod'

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    level: { type: 'string', default: '140' },
    budgets: { type: 'string' },
    runs: { type: 'string', default: '1' },
    start: { type: 'string', default: '0' },
    calibration: { type: 'boolean' },
    greedy: { type: 'boolean' },
    replays: { type: 'string' },
  },
})
const integer = z.string().regex(/^\d+$/).transform(Number)
const start = integer.parse(values.start)
const runs = integer.pipe(z.number().min(1)).parse(values.runs)
const extras = values.budgets?.split(',').map(value => integer.pipe(z.number().min(1).max(100)).parse(value.trim())) ?? []
const split = values.calibration ? 'calibration' : 'evaluation'
const rolloutOptions = { samples: 4, depth: 2 }

function summarize(results, budget) {
  const wins = results.filter(result => result.won).map(result => result.movesLeft).sort((a, b) => a - b)
  const middle = Math.floor(wins.length / 2)
  const easy = wins.filter(left => left > budget / 2).length
  return {
    wins: wins.length, winRate: wins.length / results.length,
    medianLeftOnWins: wins.length ? (wins[middle] + wins[Math.floor((wins.length - 1) / 2)]) / 2 : null,
    meanLeftOnWins: wins.length ? wins.reduce((sum, left) => sum + left, 0) / wins.length : null,
    maxLeft: wins.at(-1) ?? null,
    overHalfLeft: easy, shareOfWinsOverHalfLeft: wins.length ? easy / wins.length : null,
    shareOfSeedsOverHalfLeft: easy / results.length,
  }
}

const server = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error',
})
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { levels } = await load('levels/campaign')
  const { seedForRun, MAX_RUNS_PER_SPLIT } = await load('simulation/simulator')
  const { greedyReference } = await load('solver/beam')
  const { rolloutAttempt } = await load('solver/rollout')
  const { ReplayExportSchema } = await load('campaign/replays')
  const { gameFromState } = await load('campaign/game-state')
  const { resolveSwapTurn } = await load('domain/recording')
  if (start + runs > MAX_RUNS_PER_SPLIT) throw new Error('Requested seeds exceed the split')
  const selected = levels.filter(level => values.level === 'all' || level.id === 'level-' + values.level)
  if (!selected.length) throw new Error('Unknown level')
  const archive = values.replays ? ReplayExportSchema.parse(JSON.parse(readFileSync(values.replays, 'utf8'))) : undefined

  function playReplay(replay, level) {
    let game = gameFromState({ ...replay.initialGame, moves: level.moves }, level)
    for (const { command } of replay.moves) {
      if (game.status !== 'playing') return null
      const next = resolveSwapTurn(game, command).game
      if (next.moves >= game.moves && next.status !== 'won') return null
      game = next
    }
    return game.status === 'won' ? game.result : null
  }

  function checkHumanWin(replay, level) {
    if (replay.moves.some(turn => turn.kind === 'booster')) return 'boosterExcluded'
    const original = archive.levels[level.id]
    if (!original || !isDeepStrictEqual({ ...original, moves: level.moves, starThresholds: level.starThresholds }, level)) return 'levelChanged'
    const result = playReplay(replay, { ...original, moves: replay.initialGame.moves })
    if (!result || !Object.entries(replay.result).every(([key, value]) => result[key] === value)) return 'replayMismatch'
    if (replay.moves.length > level.moves) return 'overBudget'
    return playReplay(replay, level) ? 'fits' : 'replayMismatch'
  }

  const reports = []
  for (const level of selected) {
    const human = archive?.replays.filter(replay => replay.levelId === level.id) ?? []
    const seeds = Array.from({ length: runs }, (_, index) => seedForRun(level.seed, split, start + index))
    const rows = []
    for (const moves of new Set([level.moves, ...extras])) {
      const candidate = { ...level, moves }
      const attempts = []
      for (const seed of seeds) {
        const greedy = greedyReference(candidate, seed)
        const attempt = { seed, greedy }
        if (!values.greedy) {
          const { won, movesLeft, shortfall } = rolloutAttempt(candidate, seed, rolloutOptions)
          attempt.rollout = { won, movesLeft, shortfall }
        }
        attempts.push(attempt)
      }
      const greedy = summarize(attempts.map(a => a.greedy), moves)
      const rollout = values.greedy ? null : summarize(attempts.map(a => a.rollout), moves)
      const row = {
        moves, greedy, rollout,
        winRateGap: rollout ? rollout.winRate - greedy.winRate : null,
        humanWins: human.map(replay => checkHumanWin(replay, candidate)), attempts,
      }
      rows.push(row)
      console.error(level.id, moves, 'moves, greedy wins', greedy.wins, 'rollout wins', rollout?.wins ?? 'skipped', 'of', runs)
    }
    reports.push({ level: level.id, currentMoves: level.moves, rows })
  }
  console.log(JSON.stringify({ split, start, runs, rolloutOptions: values.greedy ? null : rolloutOptions, reports }, null, 2))
} finally {
  await server.close()
}
