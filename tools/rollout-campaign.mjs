import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

import { createServer } from 'vite'

const output = isMainThread ? path.resolve(process.argv[2] ?? '/tmp/candy-rollout-campaign') : workerData.output
const runs = isMainThread ? Number(process.argv[3] ?? 100) : workerData.runs
if (!Number.isInteger(runs) || runs < 1 || runs > 100) throw new Error('Runs must be 1–100')

function sourceFingerprint() {
  const digest = createHash('sha256')
  const files = ['tools/rollout-campaign.mjs']
  for (const dir of ['src/domain', 'src/solver', 'src/simulation', 'src/levels']) {
    for (const file of readdirSync(dir, { recursive: true })) {
      if (file.endsWith('.ts')) files.push(dir + '/' + file)
    }
  }
  for (const file of files.sort()) {
    digest.update(file).update('\0').update(readFileSync(file)).update('\0')
  }
  return digest.digest('hex')
}

function levelFingerprint(level) {
  return createHash('sha256').update(JSON.stringify({
    version: level.version,
    mode: level.mode,
    moves: level.moves,
    topology: level.topology,
    targetColor: level.targetColor,
    targetCount: level.targetCount,
    weights: level.weights,
    jelly: level.jelly,
    frosting: level.frosting,
    turtles: level.turtles,
    chocolate: level.chocolate,
    licorice: level.licorice,
    overlay: level.overlay,
    seed: level.seed,
  })).digest('hex')
}

function readCheckpoint(file, fingerprint, levelFingerprint, runs) {
  if (!existsSync(file)) return []
  try {
    const previous = JSON.parse(readFileSync(file, 'utf8'))
    if (!previous || previous.fingerprint !== fingerprint || previous.levelFingerprint !== levelFingerprint || !Array.isArray(previous.attempts)) return []
    return previous.attempts.slice(0, runs)
  } catch {
    return []
  }
}

if (isMainThread) {
  mkdirSync(output, { recursive: true })
  const fingerprint = sourceFingerprint()
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error',
  })
  let levels
  try {
    levels = (await server.ssrLoadModule('/src/levels/campaign.ts')).levels
  } finally {
    await server.close()
  }
  const workers = Math.min(6, availableParallelism(), levels.length)
  await Promise.all(Array.from({ length: workers }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { index, workers, output, runs, fingerprint } })
    worker.on('message', message => console.error(message))
    worker.on('error', reject)
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error('Worker failed: ' + code)))
  })))
  if (sourceFingerprint() !== fingerprint) throw new Error('Simulation sources changed during assessment; report was not written')
  const reports = levels.map(level => {
    const file = path.join(output, level.id + '.json')
    if (!existsSync(file)) throw new Error('Missing assessment checkpoint for ' + level.id)
    const report = JSON.parse(readFileSync(file, 'utf8'))
    if (report.fingerprint !== fingerprint || report.levelFingerprint !== levelFingerprint(level) || report.level !== level.id) {
      throw new Error('Obsolete or mismatched assessment checkpoint for ' + level.id)
    }
    if (!Array.isArray(report.attempts) || report.attempts.length < runs) throw new Error('Incomplete assessment checkpoint for ' + level.id)
    return { ...report, attempts: report.attempts.slice(0, runs) }
  })
  function summarize(attempts, policy) {
    const results = attempts.map(attempt => attempt[policy])
    const wins = results.filter(result => result.won)
    return {
      runs: results.length,
      wins: wins.length,
      winRate: wins.length / results.length,
      engineFailures: results.filter(result => result.engineFailed === true).length,
      meanMovesLeftOnWins: wins.length ? wins.reduce((sum, result) => sum + result.movesLeft, 0) / wins.length : null,
      meanShortfall: results.reduce((sum, result) => sum + result.shortfall, 0) / results.length,
    }
  }
  const summaries = reports.map(({ level, moves, attempts }) => ({
    level, moves, greedy: summarize(attempts, 'greedy'), rollout: summarize(attempts, 'rollout'),
  }))
  const reportPath = path.join(output, 'report.json')
  const temporaryReport = reportPath + '.tmp'
  writeFileSync(temporaryReport, JSON.stringify({ engineFingerprint: fingerprint, runs, samples: 4, depth: 2, summaries, reports }, null, 2))
  renameSync(temporaryReport, reportPath)
  const rows = ['level,moves,runs,greedy_wins,greedy_win_rate,greedy_moves_left_on_wins,rollout_wins,rollout_win_rate,rollout_moves_left_on_wins,greedy_engine_failures,rollout_engine_failures']
  for (const summary of summaries) {
    const { level, moves, greedy, rollout } = summary
    rows.push([level, moves, greedy.runs, greedy.wins, greedy.winRate, greedy.meanMovesLeftOnWins,
      rollout.wins, rollout.winRate, rollout.meanMovesLeftOnWins, greedy.engineFailures, rollout.engineFailures].join(','))
  }
  const temporaryCsv = path.join(output, 'summary.csv.tmp')
  writeFileSync(temporaryCsv, rows.join('\n') + '\n')
  renameSync(temporaryCsv, path.join(output, 'summary.csv'))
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
    const fingerprint = workerData.fingerprint
    const assigned = levels.filter((_, index) => index % workerData.workers === workerData.index).map(level => {
      const file = path.join(output, level.id + '.json')
      const definition = levelFingerprint(level)
      const attempts = readCheckpoint(file, fingerprint, definition, runs)
      return { level, file, definition, attempts }
    })
    for (let i = 0; i < runs; i++) {
      for (const { level, file, definition, attempts } of assigned) {
        if (attempts.length > i) continue
        const seed = seedForRun(level.seed, 'evaluation', i)
        const greedy = greedyReference(level, seed)
        const { path: _path, ...rollout } = rolloutAttempt(level, seed, { samples: 4, depth: 2 })
        attempts.push({ seed, greedy, rollout })
        const temporary = file + '.tmp'
        writeFileSync(temporary, JSON.stringify({ level: level.id, moves: level.moves, fingerprint, levelFingerprint: definition, runs, attempts }))
        renameSync(temporary, file)
      }
      if ((i + 1) % 10 === 0 || i + 1 === runs) parentPort.postMessage('Worker ' + workerData.index + ': ' + (i + 1) + ' seeds complete')
    }
  } finally {
    await server.close()
  }
}
