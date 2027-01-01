#!/usr/bin/env node
// Campaign-level difficulty report using the same headless simulator as the editor.
//
// Run from the repository root:
//   pnpm difficulty -- --runs 100
//   pnpm assess:new -- --runs 100
//   pnpm assess:all -- --runs 100
//   pnpm difficulty -- --new --runs 100 --update-baseline
//
// `--new` selects levels whose id is absent from the baseline or whose
// difficulty-affecting fields changed. `--old` selects unchanged baseline
// levels. No selection flag (or `--all`) assesses every campaign level.

import { createHash } from 'node:crypto'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { resolve as resolvePath } from 'node:path'
import process from 'node:process'
import { Worker } from 'node:worker_threads'

import { createServer } from 'vite'
import { z } from 'zod'

const DEFAULT_BASELINE = 'docs/research/level-difficulty-baseline.json'
const ACCEPTANCE_RUNS = 100
const MIN_WIN_RATE = 0.2
const MAX_WIN_RATE = 0.9

function parseInteger(value, label) {
  if (!/^\d+$/.test(value ?? '')) throw new Error(`${label} must be a positive integer`)
  return Number(value)
}

function usage() {
  return [
    'Usage: pnpm difficulty -- [options]',
    '',
    'Selection:',
    '  --new                     assess levels new or changed since the baseline',
    '  --old                     assess unchanged levels recorded in the baseline',
    '  --all                     assess every campaign level (default when no selection flag is given)',
    '  --baseline <file>         baseline manifest (default: ' + DEFAULT_BASELINE + ')',
    '  --update-baseline         record passing results (requires 100 runs per split)',
    '',
    'Runs and output:',
    '  --runs N                  set calibration and evaluation runs per level',
    '  --calibration-runs N      set calibration runs only',
    '  --evaluation-runs N       set evaluation runs only',
    '  --out <file>              write the full JSON report',
    '  --help, -h                show this help',
    '',
    'Package shortcuts: pnpm assess:new, pnpm assess:old, pnpm assess:all (default 100 runs)',
  ].join('\n')
}

function parseArgs(argv) {
  let calibrationRuns = 20
  let evaluationRuns = 20
  let out = ''
  let selection = null
  let baseline = DEFAULT_BASELINE
  let updateBaseline = false
  const setSelection = value => {
    if (selection && selection !== value) throw new Error('Choose only one of --new, --old or --all')
    selection = value
  }
  for (let index = 0; index < argv.length; index++) {
    const raw = argv[index]
    if (raw === '--') continue
    const [flag, inline] = raw.split('=', 2)
    if (flag === '--help' || flag === '-h') {
      console.log(usage())
      process.exit(0)
    }
    if (flag === '--new') {
      setSelection('new')
      continue
    }
    if (flag === '--old') {
      setSelection('old')
      continue
    }
    if (flag === '--all') {
      setSelection('all')
      continue
    }
    if (flag === '--update-baseline') {
      updateBaseline = true
      continue
    }
    const value = inline ?? argv[++index]
    if (flag === '--runs') {
      calibrationRuns = parseInteger(value, '--runs')
      evaluationRuns = calibrationRuns
    } else if (flag === '--calibration-runs') {
      calibrationRuns = parseInteger(value, '--calibration-runs')
    } else if (flag === '--evaluation-runs') {
      evaluationRuns = parseInteger(value, '--evaluation-runs')
    } else if (flag === '--out') {
      if (!value) throw new Error('--out requires a file path')
      out = value
    } else if (flag === '--baseline') {
      if (!value) throw new Error('--baseline requires a file path')
      baseline = value
    } else {
      throw new Error(`Unknown argument: ${raw}`)
    }
  }
  return { calibrationRuns, evaluationRuns, out, selection: selection ?? 'all', baseline, updateBaseline }
}

function levelFingerprint(level) {
  // Cover fields that can change simulation, structure or opening-seed results.
  const difficultyFields = {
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
  }
  return createHash('sha256').update(JSON.stringify(difficultyFields)).digest('hex')
}

const criteria = { minWinRate: MIN_WIN_RATE, maxWinRate: MAX_WIN_RATE }
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const wins = z.int().min(0).max(ACCEPTANCE_RUNS)
const manifest = z.object({
  version: z.literal(2),
  engine: hash,
  runsPerSplit: z.literal(ACCEPTANCE_RUNS),
  criteria: z.object({ minWinRate: z.number(), maxWinRate: z.number() }),
  levels: z.record(z.string(), z.object({
    fingerprint: hash,
    calibrationWins: wins,
    evaluationWins: wins,
  })),
})

async function engineFingerprint() {
  const digest = createHash('sha256')
  const files = ['src/levels/schema.ts', 'tools/difficulty-worker.mjs']
  for (const dir of ['src/domain', 'src/simulation']) {
    for (const name of await readdir(dir, { recursive: true })) {
      if (name.endsWith('.ts')) files.push(dir + '/' + name)
    }
  }
  for (const path of files.sort()) digest.update(path).update('\0').update(await readFile(path)).update('\0')
  return digest.digest('hex')
}

async function loadBaseline(path) {
  let raw
  try {
    raw = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  // Old manifests have no simulation evidence. Require reassessment.
  if (raw?.version === 1) {
    z.record(z.string(), hash).parse(raw.levels)
    return { levels: {} }
  }
  return manifest.parse(raw)
}

function progression(entries, scores) {
  const groups = []
  const jumps = []
  for (let i = 0; i < entries.length; i += 10) {
    const ids = entries.slice(i, i + 10).map(({ level }) => level.id)
    if (!ids.every(id => scores.has(id))) continue
    const mean = ids.reduce((sum, id) => sum + scores.get(id), 0) / ids.length
    groups.push({ first: ids[0], last: ids.at(-1), meanEvaluationWinRate: mean })
  }
  for (let i = 1; i < entries.length; i++) {
    const from = entries[i - 1].level.id
    const to = entries[i].level.id
    if (!scores.has(from) || !scores.has(to)) continue
    const points = Math.round((scores.get(to) - scores.get(from)) * 1000) / 10
    if (Math.abs(points) >= 30) jumps.push({ from, to, points })
  }
  return { groups, jumps }
}

function structuralProblems(structure) {
  const problems = []
  if (structure.components !== 1) problems.push(`components=${structure.components}`)
  if (structure.lineMatchableCells !== structure.playableCells) problems.push(`lineMatchable=${structure.lineMatchableCells}/${structure.playableCells}`)
  if (structure.matchableCells !== structure.playableCells) problems.push(`matchable=${structure.matchableCells}/${structure.playableCells}`)
  if (structure.jellyCellsOnLines !== structure.jellyCells) problems.push(`jellyOnLines=${structure.jellyCellsOnLines}/${structure.jellyCells}`)
  if (structure.jellyCellsRequiringSpecials > 0) problems.push(`jellyRequiringSpecials=${structure.jellyCellsRequiringSpecials}`)
  if (structure.frostingCellsRequiringSpecials > 0) problems.push(`frostingRequiringSpecials=${structure.frostingCellsRequiringSpecials}`)
  return problems
}

function evaluateReport(report) {
  const c = report.calibration
  const e = report.evaluation
  return {
    problems: structuralProblems(report.structure),
    engineFailures: c.engineFailures + e.engineFailures,
    aboveFloor: c.winRate >= MIN_WIN_RATE && e.winRate >= MIN_WIN_RATE,
    notTooEasy: c.winRate <= MAX_WIN_RATE && e.winRate <= MAX_WIN_RATE,
  }
}

function attempts(report) {
  return report.meanAttemptsPerWin === null ? 'none' : report.meanAttemptsPerWin.toFixed(1)
}

function percent(value) {
  return `${(value * 100).toFixed(1)}%`
}

function pad(value, width) {
  return String(value).padEnd(width)
}

function selectionLabel(selection) {
  if (selection === 'new') return 'new or changed levels'
  if (selection === 'old') return 'old (baseline-unchanged) levels'
  return 'all campaign levels'
}

function orderedLevels(entries) {
  return Object.fromEntries(Object.entries(entries).sort(([left], [right]) => left.localeCompare(right, 'en', { numeric: true })))
}

const options = parseArgs(process.argv.slice(2))
const server = await createServer({ configFile: false, server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error' })
try {
  const [{ levels }, { MAX_RUNS_PER_SPLIT }] = await Promise.all([
    server.ssrLoadModule('/src/levels/campaign.ts'),
    server.ssrLoadModule('/src/simulation/simulator.ts'),
  ])
  for (const [label, value] of [['Calibration runs', options.calibrationRuns], ['Evaluation runs', options.evaluationRuns]]) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_RUNS_PER_SPLIT) throw new RangeError(`${label} must be an integer from 1 to ${MAX_RUNS_PER_SPLIT}`)
  }
  if (options.out && resolvePath(options.out) === resolvePath(options.baseline)) throw new Error('Report and baseline paths must differ')
  if (options.updateBaseline && (options.calibrationRuns !== ACCEPTANCE_RUNS || options.evaluationRuns !== ACCEPTANCE_RUNS)) {
    throw new Error('Baseline updates require --runs 100')
  }
  const baseline = await loadBaseline(options.baseline)
  const engine = await engineFingerprint()
  const current = baseline?.engine === engine && baseline.criteria.minWinRate === MIN_WIN_RATE && baseline.criteria.maxWinRate === MAX_WIN_RATE
  if (options.selection === 'old' && !current) throw new Error('Missing or stale baseline. Run --all --runs 100 --update-baseline first.')
  if (!current) console.log('Missing or stale baseline. All levels require assessment.')
  const entries = levels.map(level => {
    const fingerprint = levelFingerprint(level)
    const previous = baseline && Object.hasOwn(baseline.levels, level.id) ? baseline.levels[level.id] : undefined
    return { level, fingerprint, previous, unchanged: current && previous?.fingerprint === fingerprint }
  })
  if (new Set(levels.map(level => level.id)).size !== levels.length) throw new Error('Duplicate campaign level id')
  const selectedEntries = entries.filter(entry => options.selection === 'all' || entry.unchanged === (options.selection === 'old'))

  const runs = { calibrationRuns: options.calibrationRuns, evaluationRuns: options.evaluationRuns }
  const count = Math.min(6, availableParallelism(), selectedEntries.length)
  const results = new Map()
  await Promise.all(Array.from({ length: count }, (_, index) => new Promise((resolve, reject) => {
    const batch = selectedEntries.filter((_, i) => i % count === index).map(entry => entry.level)
    const worker = new Worker(new URL('./difficulty-worker.mjs', import.meta.url), {
      workerData: { levels: batch, runs },
    })
    worker.on('message', report => {
      results.set(report.id, report)
      console.error(`Assessed ${report.id} (${results.size}/${selectedEntries.length})`)
    })
    worker.on('error', reject)
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error(`Worker exited with code ${code}`)))
  })))
  const reports = selectedEntries.map(({ level, fingerprint, previous }) => {
    const report = results.get(level.id)
    if (!report) throw new Error(`Missing worker result for ${level.id}`)
    const delta = (split, priorWins) => Math.round((split.winRate - priorWins / ACCEPTANCE_RUNS) * 1000) / 10
    const deltaPoints = previous ? {
      calibration: delta(report.calibration, previous.calibrationWins),
      evaluation: delta(report.evaluation, previous.evaluationWins),
    } : null
    return { ...report, fingerprint, deltaPoints }
  })
  const evaluations = reports.map(report => ({ report, ...evaluateReport(report) }))

  console.log(`Difficulty report: ${options.calibrationRuns} calibration / ${options.evaluationRuns} evaluation runs per level (visible-state greedy agent)`)
  console.log(`Selection: ${selectionLabel(options.selection)} (${reports.length} of ${entries.length} levels)`)
  console.log('')
  if (reports.length === 0) {
    console.log(`No ${selectionLabel(options.selection)} selected.`)
  } else {
    console.log([
      pad('Level', 10),
      pad('Win cal/eval', 17),
      pad('Tries cal/eval', 17),
      pad('Obj% cal/eval', 16),
      pad('Shuffles', 9),
      pad('Jelly line', 12),
      pad('Jelly special', 15),
      pad('Components', 10),
    ].join(''))
    for (const report of reports) {
      const c = report.calibration
      const e = report.evaluation
      const s = report.structure
      console.log([
        pad(report.id, 10),
        pad(`${percent(c.winRate)}/${percent(e.winRate)}`, 17),
        pad(`${attempts(c)}/${attempts(e)}`, 17),
        pad(`${(c.meanObjectiveCompletion * 100).toFixed(0)}%/${(e.meanObjectiveCompletion * 100).toFixed(0)}%`, 16),
        pad(c.meanShuffles.toFixed(1), 9),
        pad(`${s.jellyCellsOnLines}/${s.jellyCells}`, 12),
        pad(String(s.jellyCellsRequiringSpecials), 15),
        pad(`${s.components} (min ${s.smallestComponent})`, 10),
      ].join(''))
    }
    console.log('')
    console.log('Tries = estimated independent attempts per solve (1 / win rate); none = no win observed in the sample.')
    console.log('Jelly special = jelly cells outside every normal 3-line and 2x2 square; they need specials or fish.')
    console.log('Components = disconnected playable regions; smallest component size is shown in parentheses.')
    console.log('Run with --runs 100 for stronger estimates; calibration and evaluation use separate seed ranges.')
    const structuralOk = evaluations.filter(evaluation => evaluation.problems.length === 0)
    const noEngineFailures = evaluations.filter(evaluation => evaluation.engineFailures === 0)
    const aboveFloor = evaluations.filter(evaluation => evaluation.aboveFloor)
    const notTooEasy = evaluations.filter(evaluation => evaluation.notTooEasy)
    console.log('')
    console.log(`Assessment criteria: structural warnings 0; no engine failures; win rate >= ${percent(MIN_WIN_RATE)} in both splits; not too easy = win rate <= ${(MAX_WIN_RATE * 100).toFixed(0)}% in both splits.`)
    console.log(`Pass summary: structural ${structuralOk.length}/${reports.length}; no engine failures ${noEngineFailures.length}/${reports.length}; above floor ${aboveFloor.length}/${reports.length}; not too easy ${notTooEasy.length}/${reports.length}.`)
    const structuralFailures = evaluations.filter(evaluation => evaluation.problems.length > 0).map(evaluation => `${evaluation.report.id} (${evaluation.problems.join(', ')})`)
    const engineFailureLevels = evaluations.filter(evaluation => evaluation.engineFailures > 0).map(evaluation => `${evaluation.report.id} (${evaluation.engineFailures})`)
    const belowFloor = evaluations.filter(evaluation => !evaluation.aboveFloor).map(evaluation => evaluation.report.id)
    const tooEasy = evaluations.filter(evaluation => !evaluation.notTooEasy).map(evaluation => `${evaluation.report.id} (${percent(evaluation.report.calibration.winRate)}/${percent(evaluation.report.evaluation.winRate)})`)
    if (structuralFailures.length) console.log(`Structural failures: ${structuralFailures.join(', ')}`)
    if (engineFailureLevels.length) console.log(`Engine failures: ${engineFailureLevels.join(', ')}`)
    if (belowFloor.length) console.log(`Below win-rate floor: ${belowFloor.join(', ')}`)
    if (tooEasy.length) console.log(`Too easy (>${(MAX_WIN_RATE * 100).toFixed(0)}%): ${tooEasy.join(', ')}`)
  }

  const summary = {
    selected: reports.length,
    structuralPass: evaluations.filter(evaluation => evaluation.problems.length === 0).length,
    engineFailureFree: evaluations.filter(evaluation => evaluation.engineFailures === 0).length,
    aboveFloor: evaluations.filter(evaluation => evaluation.aboveFloor).length,
    notTooEasy: evaluations.filter(evaluation => evaluation.notTooEasy).length,
  }
  const allPass = evaluations.every(evaluation => evaluation.problems.length === 0 && evaluation.engineFailures === 0 && evaluation.aboveFloor && evaluation.notTooEasy)
  if (!allPass) process.exitCode = 1
  const scores = new Map()
  // Include unchanged neighbors in incremental acceptance runs.
  if (options.evaluationRuns === ACCEPTANCE_RUNS) {
    for (const entry of entries) {
      if (entry.unchanged) scores.set(entry.level.id, entry.previous.evaluationWins / ACCEPTANCE_RUNS)
    }
  }
  const reusedIds = [...scores.keys()].filter(id => !results.has(id))
  for (const report of reports) scores.set(report.id, report.evaluation.winRate)
  for (const report of reports) {
    const change = report.deltaPoints
    if (change && (change.calibration || change.evaluation)) {
      console.log(`${report.id} vs baseline (cal/eval): ${change.calibration}/${change.evaluation} percentage points`)
    }
  }
  const curve = reports.length ? progression(entries, scores) : { groups: [], jumps: [] }
  if (reports.length && reusedIds.length) console.log(`Progression uses ${reusedIds.length} unchanged baseline results.`)
  for (const group of curve.groups) console.log(`${group.first} through ${group.last}: ${percent(group.meanEvaluationWinRate)} mean evaluation wins`)
  for (const jump of curve.jumps) console.log(`Review ${jump.from} to ${jump.to}: ${jump.points} evaluation percentage points`)
  if (options.out) {
    const output = JSON.stringify({
      calibrationRuns: options.calibrationRuns,
      evaluationRuns: options.evaluationRuns,
      selection: {
        mode: options.selection,
        baseline: options.baseline,
        baselineExists: Boolean(baseline),
        baselineEngine: baseline?.engine ?? null,
        selectedIds: selectedEntries.map(entry => entry.level.id),
      },
      criteria,
      engine,
      progression: { ...curve, reusedIds: reports.length ? reusedIds : [] },
      passed: allPass,
      summary,
      levels: reports,
    }, null, 2)
    const temp = options.out + '.' + process.pid + '.tmp'
    await writeFile(temp, output + '\n', { flag: 'wx' })
    await rename(temp, options.out)
    console.log(`Wrote JSON report to ${options.out}`)
  }

  if (options.updateBaseline) {
    if (reports.length === 0) {
      console.log('Baseline unchanged: no selected levels.')
    } else if (!allPass) {
      console.log('Baseline not updated: selected levels have assessment failures. Fix them and rerun with --update-baseline.')
    } else {
      if (engine !== await engineFingerprint()) throw new Error('Simulation sources changed during assessment')
      const nextLevels = Object.fromEntries(entries.filter(entry => current && entry.previous).map(entry => [entry.level.id, entry.previous]))
      for (const report of reports) {
        nextLevels[report.id] = {
          fingerprint: report.fingerprint,
          calibrationWins: report.calibration.wins,
          evaluationWins: report.evaluation.wins,
        }
      }
      const sorted = orderedLevels(nextLevels)
      const next = manifest.parse({ version: 2, engine, runsPerSplit: ACCEPTANCE_RUNS, criteria, levels: sorted })
      const temp = options.baseline + '.' + process.pid + '.tmp'
      await writeFile(temp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' })
      await rename(temp, options.baseline)
      console.log(`Updated baseline ${options.baseline} with ${selectedEntries.length} selected entries (${Object.keys(sorted).length} total).`)
    }
  }
} finally {
  await server.close()
}
