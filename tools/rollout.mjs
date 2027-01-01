import process from 'node:process'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    level: { type: 'string', default: '19' },
    samples: { type: 'string', default: '4' },
    depth: { type: 'string', default: '2' },
    runs: { type: 'string', default: '1' },
    calibration: { type: 'boolean' },
  },
})
function count(key, max) {
  const n = Number(values[key])
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(key + ' must be 1–' + max)
  return n
}
function summary(results) {
  const wins = results.filter(r => r.won)
  return {
    wins: wins.length, winRate: wins.length / results.length,
    engineFailures: results.filter(r => r.engineFailed === true).length,
    attemptsPerWin: wins.length ? results.length / wins.length : null,
    meanMovesLeftOnWins: wins.length ? wins.reduce((sum, r) => sum + r.movesLeft, 0) / wins.length : null,
    meanShortfall: results.reduce((sum, r) => sum + r.shortfall, 0) / results.length,
  }
}
const server = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error',
})
try {
  const { levels } = await server.ssrLoadModule('/src/levels/campaign.ts')
  const { rolloutAttempt } = await server.ssrLoadModule('/src/solver/rollout.ts')
  const { greedyReference } = await server.ssrLoadModule('/src/solver/beam.ts')
  const { seedForRun, MAX_RUNS_PER_SPLIT } = await server.ssrLoadModule('/src/simulation/simulator.ts')
  const selected = levels.filter(l => values.level === 'all' || l.id === 'level-' + values.level)
  if (!selected.length) throw new Error('Unknown level')
  const runs = count('runs', MAX_RUNS_PER_SPLIT)
  const options = { samples: count('samples', 128), depth: count('depth', 10) }
  const split = values.calibration ? 'calibration' : 'evaluation'
  const reports = []
  for (const level of selected) {
    const attempts = []
    for (let i = 0; i < runs; i++) {
      const seed = seedForRun(level.seed, split, i)
      const greedy = greedyReference(level, seed)
      const rollout = rolloutAttempt(level, seed, options)
      attempts.push({ seed, greedy, rollout })
      console.error(level.id, i + 1, '/', runs, 'greedy', greedy.won, 'rollout', rollout.won)
    }
    reports.push({
      level: level.id, moves: level.moves,
      greedy: summary(attempts.map(a => a.greedy)), rollout: summary(attempts.map(a => a.rollout)),
      rolloutOnly: attempts.filter(a => a.rollout.won && !a.greedy.won).length,
      greedyOnly: attempts.filter(a => a.greedy.won && !a.rollout.won).length,
      attempts,
    })
  }
  console.log(JSON.stringify({ split, runs, ...options, reports }, null, 2))
} finally {
  await server.close()
}
