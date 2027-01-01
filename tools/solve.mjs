import process from 'node:process'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    level: { type: 'string', default: '19' },
    width: { type: 'string', default: '4' },
    budget: { type: 'string', default: '2000' },
    runs: { type: 'string', default: '1' },
    evaluation: { type: 'boolean' },
  },
})
const server = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error',
})
try {
  const { levels } = await server.ssrLoadModule('/src/levels/campaign.ts')
  const { solveBeam, greedyReference } = await server.ssrLoadModule('/src/solver/beam.ts')
  const { seedForRun, MAX_RUNS_PER_SPLIT } = await server.ssrLoadModule('/src/simulation/simulator.ts')
  const level = levels.find(item => item.id === 'level-' + values.level)
  if (!level) throw new Error('Unknown campaign level ' + values.level)
  const runs = Number(values.runs)
  if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS_PER_SPLIT) throw new Error('Invalid run count')
  const split = values.evaluation ? 'evaluation' : 'calibration'
  const width = Number(values.width)
  const budget = Number(values.budget)
  const attempts = []
  for (let i = 0; i < runs; i++) {
    const seed = seedForRun(level.seed, split, i)
    const beam = solveBeam(level, seed, width, budget)
    const greedy = greedyReference(level, seed)
    attempts.push({ seed, greedy, beam })
    console.error(`${level.id} seed ${seed} | greedy ${greedy.won ? 'won' : 'miss'} | seeded beam ${beam.reason} | ${beam.movesLeft} moves left`)
  }
  console.log(JSON.stringify({
    level: level.id, moves: level.moves, split, width, budget, runs,
    greedyWins: attempts.filter(a => a.greedy.won).length,
    greedyEngineFailures: attempts.filter(a => a.greedy.engineFailed === true).length,
    beamWins: attempts.filter(a => a.beam.reason === 'won').length,
    attempts,
  }, null, 2))
} finally {
  await server.close()
}
