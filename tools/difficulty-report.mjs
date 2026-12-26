#!/usr/bin/env node
// Campaign-level difficulty report using the same headless simulator as the editor.
//
// Run from the repository root:
//   pnpm difficulty
//   pnpm difficulty -- --runs 100 --out /tmp/difficulty.json

import { writeFile } from 'node:fs/promises'
import process from 'node:process'

import { createServer } from 'vite'

function parseInteger(value, label) {
  if (!/^\d+$/.test(value ?? '')) throw new Error(`${label} must be a positive integer`)
  return Number(value)
}

function parseArgs(argv) {
  let calibrationRuns = 20
  let evaluationRuns = 20
  let out = ''
  for (let index = 0; index < argv.length; index++) {
    const raw = argv[index]
    if (raw === '--') continue
    const [flag, inline] = raw.split('=', 2)
    if (flag === '--help' || flag === '-h') {
      console.log('Usage: pnpm difficulty -- [--runs N] [--calibration-runs N] [--evaluation-runs N] [--out file.json]')
      process.exit(0)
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
    } else {
      throw new Error(`Unknown argument: ${raw}`)
    }
  }
  return { calibrationRuns, evaluationRuns, out }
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
  const reports = []
  for (const level of levels) {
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

  console.log(`Difficulty report: ${options.calibrationRuns} calibration / ${options.evaluationRuns} evaluation runs per level (visible-state greedy agent)`)
  console.log('')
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

  if (options.out) {
    await writeFile(options.out, JSON.stringify({
      calibrationRuns: options.calibrationRuns,
      evaluationRuns: options.evaluationRuns,
      levels: reports,
    }, null, 2))
    console.log(`Wrote JSON report to ${options.out}`)
  }
} finally {
  await server.close()
}
