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
import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'

import { createServer } from 'vite'

const DEFAULT_BASELINE = 'docs/research/level-difficulty-baseline.json'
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
    '  --update-baseline         record selected levels in the baseline after they pass',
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

async function loadBaseline(path) {
  let raw
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return { exists: false, levels: {} }
    throw error
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`Invalid baseline JSON at ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  if (!parsed || parsed.version !== 1 || typeof parsed.levels !== 'object' || parsed.levels === null || Array.isArray(parsed.levels)) {
    throw new Error(`Invalid baseline file at ${path}`)
  }
  for (const [id, fingerprint] of Object.entries(parsed.levels)) {
    if (typeof fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error(`Invalid baseline fingerprint for ${id} in ${path}`)
  }
  return { exists: true, levels: parsed.levels }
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
    solvable: c.wins > 0 && e.wins > 0,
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
const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  const [{ levels }, { assessLevelDifficulty }, { MAX_RUNS_PER_SPLIT }] = await Promise.all([
    server.ssrLoadModule('/src/levels/campaign.ts'),
    server.ssrLoadModule('/src/simulation/difficulty.ts'),
    server.ssrLoadModule('/src/simulation/simulator.ts'),
  ])
  for (const [label, value] of [['Calibration runs', options.calibrationRuns], ['Evaluation runs', options.evaluationRuns]]) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_RUNS_PER_SPLIT) throw new RangeError(`${label} must be an integer from 1 to ${MAX_RUNS_PER_SPLIT}`)
  }
  const baseline = await loadBaseline(options.baseline)
  if (options.selection === 'old' && !baseline.exists) {
    throw new Error(`Baseline file not found at ${options.baseline}; run --all --update-baseline first`)
  }
  if (options.selection === 'new' && !baseline.exists) {
    console.log(`Baseline ${options.baseline} not found; treating every campaign level as new.`)
  }
  const entries = levels.map(level => ({ level, fingerprint: levelFingerprint(level) }))
  const selectedEntries = options.selection === 'all'
    ? entries
    : entries.filter(entry => options.selection === 'old'
      ? baseline.levels[entry.level.id] === entry.fingerprint
      : baseline.levels[entry.level.id] !== entry.fingerprint)

  const reports = []
  for (const entry of selectedEntries) {
    const level = entry.level
    const report = assessLevelDifficulty(level, {
      calibrationRuns: options.calibrationRuns,
      evaluationRuns: options.evaluationRuns,
    })
    reports.push({
      id: level.id,
      title: level.title,
      ...report,
    })
  }
  const evaluations = reports.map(report => ({ report, ...evaluateReport(report) }))

  console.log(`Difficulty report: ${options.calibrationRuns} calibration / ${options.evaluationRuns} evaluation runs per level (visible-state greedy agent)`)
  console.log(`Selection: ${selectionLabel(options.selection)} (${reports.length} of ${entries.length} levels)`)
  console.log('')
  if (reports.length === 0) {
    console.log(`No ${selectionLabel(options.selection)} selected; baseline is up to date at ${options.baseline}.`)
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
    const solvable = evaluations.filter(evaluation => evaluation.solvable)
    const notTooEasy = evaluations.filter(evaluation => evaluation.notTooEasy)
    console.log('')
    console.log(`Assessment criteria: structural warnings 0; solvable = wins > 0 in both splits; not too easy = win rate <= ${(MAX_WIN_RATE * 100).toFixed(0)}% in both splits.`)
    console.log(`Pass summary: structural ${structuralOk.length}/${reports.length}; solvable ${solvable.length}/${reports.length}; not too easy ${notTooEasy.length}/${reports.length}.`)
    const structuralFailures = evaluations.filter(evaluation => evaluation.problems.length > 0).map(evaluation => `${evaluation.report.id} (${evaluation.problems.join(', ')})`)
    const unsolvable = evaluations.filter(evaluation => !evaluation.solvable).map(evaluation => evaluation.report.id)
    const tooEasy = evaluations.filter(evaluation => !evaluation.notTooEasy).map(evaluation => `${evaluation.report.id} (${percent(evaluation.report.calibration.winRate)}/${percent(evaluation.report.evaluation.winRate)})`)
    if (structuralFailures.length) console.log(`Structural failures: ${structuralFailures.join(', ')}`)
    if (unsolvable.length) console.log(`Not solvable in both splits: ${unsolvable.join(', ')}`)
    if (tooEasy.length) console.log(`Too easy (>${(MAX_WIN_RATE * 100).toFixed(0)}%): ${tooEasy.join(', ')}`)
  }

  const summary = {
    selected: reports.length,
    structuralPass: evaluations.filter(evaluation => evaluation.problems.length === 0).length,
    solvable: evaluations.filter(evaluation => evaluation.solvable).length,
    notTooEasy: evaluations.filter(evaluation => evaluation.notTooEasy).length,
  }
  if (options.out) {
    await writeFile(options.out, JSON.stringify({
      calibrationRuns: options.calibrationRuns,
      evaluationRuns: options.evaluationRuns,
      selection: {
        mode: options.selection,
        baseline: options.baseline,
        baselineExists: baseline.exists,
        selectedIds: selectedEntries.map(entry => entry.level.id),
      },
      criteria: { maxWinRate: MAX_WIN_RATE },
      summary,
      levels: reports,
    }, null, 2))
    console.log(`Wrote JSON report to ${options.out}`)
  }

  if (options.updateBaseline) {
    const allPass = evaluations.every(evaluation => evaluation.problems.length === 0 && evaluation.solvable && evaluation.notTooEasy)
    if (reports.length === 0) {
      console.log('Baseline unchanged: no selected levels.')
    } else if (!allPass) {
      console.log('Baseline not updated: selected levels have assessment failures. Fix them and rerun with --update-baseline.')
    } else {
      const nextLevels = { ...baseline.levels }
      for (const entry of selectedEntries) nextLevels[entry.level.id] = entry.fingerprint
      const sorted = orderedLevels(nextLevels)
      await writeFile(options.baseline, JSON.stringify({
        version: 1,
        note: 'Assessed campaign levels. Fingerprints cover difficulty-affecting fields; update after accepting new or tuned levels.',
        levels: sorted,
      }, null, 2) + '\n')
      console.log(`Updated baseline ${options.baseline} with ${selectedEntries.length} selected entries (${Object.keys(sorted).length} total).`)
    }
  }
} finally {
  await server.close()
}
