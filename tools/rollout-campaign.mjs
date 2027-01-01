import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

import { createServer } from 'vite'

const output = isMainThread ? path.resolve(process.argv[2] ?? '/tmp/candy-rollout-campaign') : workerData.output
const runs = isMainThread ? Number(process.argv[3] ?? 100) : workerData.runs
if (!Number.isInteger(runs) || runs < 1 || runs > 100) throw new Error('Runs must be 1–100')

if (isMainThread) {
  mkdirSync(output, { recursive: true })
  const workers = Math.min(6, availableParallelism())
  await Promise.all(Array.from({ length: workers }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { index, workers, output, runs } })
    worker.on('message', message => console.error(message))
    worker.on('error', reject)
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error('Worker failed: ' + code)))
  })))
  const { readdirSync } = await import('node:fs')
  const files = readdirSync(output).filter(file => /^level-\d+\.json$/.test(file))
    .sort((a, b) => Number(a.slice(6, -5)) - Number(b.slice(6, -5)))
  const reports = files.map(file => JSON.parse(readFileSync(path.join(output, file), 'utf8')))
  function summarize(attempts, policy) {
    const results = attempts.map(attempt => attempt[policy])
    const wins = results.filter(result => result.won)
    return {
      wins: wins.length,
      winRate: wins.length / results.length,
      meanMovesLeftOnWins: wins.length ? wins.reduce((sum, result) => sum + result.movesLeft, 0) / wins.length : null,
      meanShortfall: results.reduce((sum, result) => sum + result.shortfall, 0) / results.length,
    }
  }
  const summaries = reports.map(({ level, moves, attempts }) => ({
    level, moves, greedy: summarize(attempts, 'greedy'), rollout: summarize(attempts, 'rollout'),
  }))
  writeFileSync(path.join(output, 'report.json'), JSON.stringify({ runs, samples: 4, depth: 2, summaries, reports }, null, 2))
  const rows = ['level,moves,runs,greedy_wins,greedy_win_rate,greedy_moves_left_on_wins,rollout_wins,rollout_win_rate,rollout_moves_left_on_wins']
  for (const [index, summary] of summaries.entries()) {
    const { level, moves, greedy, rollout } = summary
    rows.push([level, moves, reports[index].attempts.length, greedy.wins, greedy.winRate, greedy.meanMovesLeftOnWins,
      rollout.wins, rollout.winRate, rollout.meanMovesLeftOnWins].join(','))
  }
  writeFileSync(path.join(output, 'summary.csv'), rows.join('\n') + '\n')
} else {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error',
  })
  try {
    const { levels } = await server.ssrLoadModule('/src/levels/campaign.ts')
    const { rolloutAttempt } = await server.ssrLoadModule('/src/solver/rollout.ts')
    const { greedyReference } = await server.ssrLoadModule('/src/solver/beam.ts')
    const { seedForRun } = await server.ssrLoadModule('/src/simulation/simulator.ts')
    const sourceHash = createHash('sha256')
    const { readdirSync } = await import('node:fs')
    for (const dir of ['src/domain', 'src/solver', 'src/simulation', 'src/levels']) {
      for (const file of readdirSync(dir).filter(f => f.endsWith('.ts')).sort()) {
        sourceHash.update(file).update(readFileSync(path.join(dir, file)))
      }
    }
    const fingerprint = sourceHash.digest('hex')
    const assigned = levels.filter((_, index) => index % workerData.workers === workerData.index).map(level => {
      const file = path.join(output, level.id + '.json')
      let attempts = []
      if (existsSync(file)) {
        const previous = JSON.parse(readFileSync(file, 'utf8'))
        if (previous.fingerprint === fingerprint) attempts = previous.attempts.slice(0, runs)
      }
      return { level, file, attempts }
    })
    for (let i = 0; i < runs; i++) {
      for (const { level, file, attempts } of assigned) {
        if (attempts.length > i) continue
        const seed = seedForRun(level.seed, 'evaluation', i)
        const greedy = greedyReference(level, seed)
        const { path: _path, ...rollout } = rolloutAttempt(level, seed, { samples: 4, depth: 2 })
        attempts.push({ seed, greedy, rollout })
        const temporary = file + '.tmp'
        writeFileSync(temporary, JSON.stringify({ level: level.id, moves: level.moves, fingerprint, runs, attempts }))
        renameSync(temporary, file)
      }
      if ((i + 1) % 10 === 0 || i + 1 === runs) parentPort.postMessage('Worker ' + workerData.index + ': ' + (i + 1) + ' seeds complete')
    }
  } finally {
    await server.close()
  }
}
