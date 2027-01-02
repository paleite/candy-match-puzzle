import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    replays: { type: 'string', multiple: true },
    runs: { type: 'string', default: '20' },
    level: { type: 'string', default: 'all' },
  },
})
if (!values.replays?.length) throw new Error('Supply --replays FILE for each export')
const runs = Number(values.runs)

const server = await createServer({
  configFile: false, server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error',
})
try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const { levels } = await load('levels/campaign')
  const { ReplayExportSchema, REPLAY_ENGINE_REVISION } = await load('campaign/replays')
  const { gameFromState } = await load('campaign/game-state')
  const { checkHumanReplay } = await load('simulation/replay-assessment')
  const { seedForRun, MAX_RUNS_PER_SPLIT } = await load('simulation/simulator')
  const { greedyReference, greedyFromOpening } = await load('solver/beam')
  if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS_PER_SPLIT) throw new Error('Invalid run count')

  const selected = levels.filter(level => values.level === 'all' || level.id === 'level-' + values.level)
  if (!selected.length) throw new Error('Unknown level')
  const records = new Map()
  const exports = values.replays.map((file, source) => {
    const archive = ReplayExportSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    for (const [index, replay] of archive.replays.entries()) {
      if (values.level !== 'all' && replay.levelId !== selected[0].id) continue
      // Schema parsing normalizes object key order. Preserve command order and identity.
      const id = createHash('sha256').update(JSON.stringify(replay)).digest('hex')
      const entry = records.get(id) ?? { id, replay, sources: [] }
      entry.sources.push({ source, index, level: archive.levels[replay.levelId] })
      records.set(id, entry)
    }
    return { source, exportedAt: archive.exportedAt, engineRevision: archive.engineRevision ?? null, count: archive.replays.length }
  })
  if (!records.size) throw new Error('No replays for this selection')

  const reports = []
  const excluded = []
  for (const { id, replay, sources } of records.values()) {
    const level = selected.find(candidate => candidate.id === replay.levelId)
    const checks = sources.map(({ source, index, level: historical }) => ({
      source, index, status: level ? checkHumanReplay(replay, level, historical) : 'unknownLevel',
    }))
    const evidence = { id, level: replay.levelId, checks }
    if (!checks.some(check => check.status === 'fits')) {
      excluded.push(evidence)
      continue
    }
    const used = replay.initialGame.moves - replay.result.movesRemaining
    const left = level.moves - used
    const opening = gameFromState({ ...replay.initialGame, moves: level.moves }, level)
    const greedy = greedyFromOpening(opening)
    let report = reports.find(row => row.level === level.id)
    if (!report) {
      report = { level: level.id, budget: level.moves, wins: [] }
      reports.push(report)
    }
    report.wins.push({
      ...evidence, used, historicalLeft: replay.result.movesRemaining, left,
      fractionLeft: left / level.moves, greedy, humanAdvantage: greedy.won ? left - greedy.movesLeft : null,
    })
  }

  for (const report of reports) {
    const level = selected.find(candidate => candidate.id === report.level)
    const attempts = Array.from({ length: runs }, (_, i) => greedyReference(level, seedForRun(level.seed, 'evaluation', i)))
    const valid = attempts.filter(attempt => !attempt.engineFailed)
    const wins = valid.filter(attempt => attempt.won)
    const large = report.wins.filter(win => win.fractionLeft > 0.5)
    const seededLarge = wins.filter(win => win.movesLeft > level.moves / 2)
    report.seeded = {
      runs, failures: runs - valid.length, wins: wins.length,
      winRate: valid.length ? wins.length / valid.length : null,
      overHalfLeft: seededLarge.length,
    }
    report.largeMargins = large.length
    report.closeWins = report.wins.filter(win => win.left <= 2).length
    report.sameOpeningLargeMargins = large.filter(win => win.greedy.won && win.greedy.movesLeft > level.moves / 2).length
    report.review = []
    if (large.length) report.review.push('human-over-half')
    if (large.length > 1) report.review.push('repeated-human-over-half')
    if (report.sameOpeningLargeMargins) report.review.push('same-opening-over-half')
    if (valid.length === runs && report.seeded.winRate > 0.9) report.review.push('greedy-above-90-percent')
    if (report.closeWins) report.review.push('close-human-win')
    if (report.seeded.failures || report.wins.some(win => win.greedy.engineFailed)) report.review.push('engine-failure')
    console.error(level.id, report.review.join(', ') || 'no flags')
  }
  reports.sort((a, b) => b.largeMargins - a.largeMargins || b.sameOpeningLargeMargins - a.sameOpeningLargeMargins)
  const duplicates = [...records.values()].reduce((sum, record) => sum + record.sources.length - 1, 0)
  console.log(JSON.stringify({
    engineRevision: REPLAY_ENGINE_REVISION, split: 'evaluation', runs, exports,
    unique: records.size, duplicates, validated: records.size - excluded.length, excluded, reports,
  }, null, 2))
} finally {
  await server.close()
}
