#!/usr/bin/env node
// Run every assessor for one campaign level and write a combined JSON report.
// Uses the same seeded modules as the individual CLI tools; never edits levels,
// replays or the difficulty baseline.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const rawArgs = process.argv.slice(2).filter(arg => arg !== '--')

function usage() {
  return [
    'Usage: pnpm assess:level -- --level N [options]',
    '',
    'Required:',
    '  --level N                  campaign level number or level-N id',
    '',
    'Samples and seeds:',
    '  --runs N                   greedy calibration/evaluation, beam, human seeded, budget runs (default 20)',
    '  --start N                  start index for beam/rollout/policies/budget (default 0)',
    '  --split evaluation|calibration  split for beam/rollout/policies/human seeded/budget (default evaluation)',
    '  --rollout-runs N           paired rollout seeds (default 1; 0 skips rollout)',
    '  --rollout-samples N        rollout samples per decision (default 4)',
    '  --rollout-depth N          rollout continuation depth (default 2)',
    '  --policy-runs N            policy opening seeds (default 3; 0 skips policies)',
    '  --decision-seeds N         policy decision seeds per opening (default 2)',
    '  --policies LIST            comma-separated random,special,combination (default all)',
    '  --policy-samples N         combination policy samples (default 2)',
    '  --setup-depth N            combination policy setup depth, 2-3 (default 2)',
    '  --beam-width N             beam width for solve and combination policy (default 4)',
    '  --beam-budget N            beam expansion budget per seed (default 2000)',
    '',
    'Optional inputs:',
    '  --replays FILE             human replay export (repeatable); enables human assessor and budget checks',
    '  --budgets A,B,C            extra budgets for the greedy budget sweep (current budget always included)',
    '  --out FILE                 write report atomically instead of stdout',
    '  --full                     include per-seed attempts and policy attempts',
    '  --help, -h                 show this help',
    '',
    'Notes:',
    '  Difficulty always uses calibration indices 0..runs-1 and evaluation indices 0..runs-1.',
    '  Human seeded greedy checks use the selected split and indices 0..runs-1.',
    '  --start applies to beam, rollout, policies and the greedy budget sweep.',
    '  Assessment findings (structural warnings, win-rate bounds, engine failures, replay exclusions)',
    '  are written to the report without aborting; invalid inputs or thrown assessor errors exit nonzero.',
    '  The difficulty baseline manifest is never modified; use pnpm difficulty -- --update-baseline separately.',
  ].join('\n')
}

if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
  console.log(usage())
  process.exit(0)
}

const { values } = parseArgs({
  args: rawArgs,
  options: {
    level: { type: 'string' },
    runs: { type: 'string', default: '20' },
    start: { type: 'string', default: '0' },
    split: { type: 'string', default: 'evaluation' },
    'rollout-runs': { type: 'string', default: '1' },
    'rollout-samples': { type: 'string', default: '4' },
    'rollout-depth': { type: 'string', default: '2' },
    'policy-runs': { type: 'string', default: '3' },
    'decision-seeds': { type: 'string', default: '2' },
    policies: { type: 'string', default: 'random,special,combination' },
    'policy-samples': { type: 'string', default: '2' },
    'setup-depth': { type: 'string', default: '2' },
    'beam-width': { type: 'string', default: '4' },
    'beam-budget': { type: 'string', default: '2000' },
    budgets: { type: 'string' },
    replays: { type: 'string', multiple: true },
    out: { type: 'string' },
    full: { type: 'boolean', default: false },
  },
})

function parseInteger(text, label, minimum, maximum = Number.MAX_SAFE_INTEGER) {
  if (typeof text !== 'string' || !/^\d+$/.test(text)) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}: ${text}`)
  }
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}: ${text}`)
  }
  return value
}

if (!values.level) throw new Error('--level is required')
const levelMatch = /^(?:level-)?(\d+)$/.exec(values.level)
if (!levelMatch) throw new Error(`Invalid level selector: ${values.level}`)
const requestedLevelId = 'level-' + levelMatch[1]
const split = values.split
if (split !== 'evaluation' && split !== 'calibration') throw new Error('--split must be calibration or evaluation')
const runs = parseInteger(values.runs, '--runs', 1, 100)
const start = parseInteger(values.start, '--start', 0, 99)
const rolloutRuns = parseInteger(values['rollout-runs'], '--rollout-runs', 0, 100)
const rolloutSamples = parseInteger(values['rollout-samples'], '--rollout-samples', 1, 128)
const rolloutDepth = parseInteger(values['rollout-depth'], '--rollout-depth', 1, 10)
const policyRuns = parseInteger(values['policy-runs'], '--policy-runs', 0, 100)
const decisionSeeds = parseInteger(values['decision-seeds'], '--decision-seeds', 1, 100)
const policySamples = parseInteger(values['policy-samples'], '--policy-samples', 1, 8)
const setupDepth = parseInteger(values['setup-depth'], '--setup-depth', 2, 3)
const beamWidth = parseInteger(values['beam-width'], '--beam-width', 1, policyRuns > 0 ? 8 : 64)
const beamBudget = parseInteger(values['beam-budget'], '--beam-budget', 1, 100_000)
const full = values.full === true
const allowedPolicies = ['random', 'special', 'combination']
const policies = values.policies.split(',').map(value => value.trim()).filter(Boolean)
if (!policies.length) throw new Error('No policies selected')
for (const policy of policies) {
  if (!allowedPolicies.includes(policy)) throw new Error(`Unknown policy: ${policy}`)
}
const budgetExtras = values.budgets === undefined
  ? null
  : values.budgets.split(',').map(value => parseInteger(value.trim(), '--budgets value', 1, 100))
if (budgetExtras && !budgetExtras.length) throw new Error('--budgets requires at least one budget')
const replayFiles = values.replays ?? []
const outPath = values.out ? path.resolve(values.out) : null

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function summarizeResults(results, moves) {
  const wins = results.filter(result => result.won).map(result => result.movesLeft).sort((a, b) => a - b)
  const engineFailures = results.filter(result => result.engineFailed === true).length
  return {
    runs: results.length,
    wins: wins.length,
    winRate: results.length ? wins.length / results.length : null,
    engineFailures,
    attemptsPerWin: wins.length ? results.length / wins.length : null,
    meanMovesLeftOnWins: wins.length ? wins.reduce((sum, left) => sum + left, 0) / wins.length : null,
    medianMovesLeftOnWins: median(wins),
    minMovesLeftOnWins: wins.at(0) ?? null,
    maxMovesLeftOnWins: wins.at(-1) ?? null,
    overHalfLeftWins: wins.filter(left => left > moves / 2).length,
    meanShortfall: results.length ? results.reduce((sum, result) => sum + result.shortfall, 0) / results.length : null,
  }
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

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})

try {
  const load = name => server.ssrLoadModule('/src/' + name + '.ts')
  const [
    { levels },
    { assessLevelDifficulty },
    { seedForRun, MAX_RUNS_PER_SPLIT },
    { solveBeam, greedyReference, greedyFromOpening },
    { rolloutAttempt },
    { runPolicyAssessment },
    { ReplayExportSchema, REPLAY_ENGINE_REVISION },
    { gameFromState },
    { checkHumanReplay },
    { levelFingerprint },
  ] = await Promise.all([
    load('levels/campaign'),
    load('simulation/difficulty'),
    load('simulation/simulator'),
    load('solver/beam'),
    load('solver/rollout'),
    load('solver/policy-runner'),
    load('campaign/replays'),
    load('campaign/game-state'),
    load('simulation/replay-assessment'),
    load('verification/fingerprint'),
  ])

  if (runs > MAX_RUNS_PER_SPLIT) throw new Error(`--runs must be 1–${MAX_RUNS_PER_SPLIT}`)
  if (start + runs > MAX_RUNS_PER_SPLIT) throw new Error(`--start + --runs must not exceed ${MAX_RUNS_PER_SPLIT}`)
  if (rolloutRuns > 0 && start + rolloutRuns > MAX_RUNS_PER_SPLIT) throw new Error(`--start + --rollout-runs must not exceed ${MAX_RUNS_PER_SPLIT}`)
  if (policyRuns > 0 && start + policyRuns > MAX_RUNS_PER_SPLIT) throw new Error(`--start + --policy-runs must not exceed ${MAX_RUNS_PER_SPLIT}`)

  const level = levels.find(candidate => candidate.id === requestedLevelId)
  if (!level) throw new Error('Unknown campaign level ' + requestedLevelId)

  let replayData = null
  if (replayFiles.length) {
    const exports = []
    const rawRecords = []
    const unique = new Map()
    for (const file of replayFiles) {
      const archive = ReplayExportSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
      exports.push({
        source: file,
        exportedAt: archive.exportedAt,
        engineRevision: archive.engineRevision ?? null,
        count: archive.replays.length,
      })
      for (const [index, replay] of archive.replays.entries()) {
        if (replay.levelId !== level.id) continue
        const historical = archive.levels[level.id]
        rawRecords.push({ replay, historical })
        const id = createHash('sha256').update(JSON.stringify(replay)).digest('hex')
        const entry = unique.get(id) ?? { id, replay, sources: [] }
        entry.sources.push({ source: file, index, level: historical })
        unique.set(id, entry)
      }
    }
    if (!rawRecords.length) throw new Error(`No replays for ${level.id} in supplied exports`)
    replayData = { exports, rawRecords, unique: [...unique.values()] }
  }

  console.error(`[assess-level] ${level.id} (${level.moves} moves): difficulty ${runs}/${runs}`)
  const difficultyResult = assessLevelDifficulty(level, { calibrationRuns: runs, evaluationRuns: runs })
  const structure = difficultyResult.structure
  const problems = structuralProblems(structure)
  const engineFailures = difficultyResult.calibration.engineFailures + difficultyResult.evaluation.engineFailures
  const aboveFloor = difficultyResult.calibration.winRate >= 0.2 && difficultyResult.evaluation.winRate >= 0.2
  const notTooEasy = difficultyResult.calibration.winRate <= 0.9 && difficultyResult.evaluation.winRate <= 0.9
  const difficulty = {
    calibration: difficultyResult.calibration,
    evaluation: difficultyResult.evaluation,
    acceptance: {
      structuralProblems: problems,
      engineFailures,
      aboveFloor,
      notTooEasy,
      passed: problems.length === 0 && engineFailures === 0 && aboveFloor && notTooEasy,
    },
  }
  console.error(`[assess-level] difficulty: ${difficultyResult.calibration.wins}/${runs} calibration, ${difficultyResult.evaluation.wins}/${runs} evaluation`)

  console.error(`[assess-level] beam: ${runs} seeds, width ${beamWidth}, budget ${beamBudget}`)
  const beamAttempts = []
  for (let index = 0; index < runs; index++) {
    const seed = seedForRun(level.seed, split, start + index)
    const greedy = greedyReference(level, seed)
    const beam = solveBeam(level, seed, beamWidth, beamBudget)
    beamAttempts.push({ seed, greedy, beam })
  }
  const beamReasons = { won: 0, budget: 0, 'no-path': 0 }
  for (const { beam } of beamAttempts) beamReasons[beam.reason] = (beamReasons[beam.reason] ?? 0) + 1
  const beamSection = {
    split,
    start,
    width: beamWidth,
    budget: beamBudget,
    runs,
    greedy: summarizeResults(beamAttempts.map(attempt => attempt.greedy), level.moves),
    beam: {
      ...summarizeResults(beamAttempts.map(({ beam }) => ({
        won: beam.reason === 'won',
        engineFailed: false,
        movesLeft: beam.movesLeft,
        shortfall: beam.shortfall,
      })), level.moves),
      reasons: beamReasons,
    },
    beamOnly: beamAttempts.filter(attempt => attempt.beam.reason === 'won' && !attempt.greedy.won).length,
    greedyOnly: beamAttempts.filter(attempt => attempt.beam.reason !== 'won' && attempt.greedy.won).length,
    ...(full ? { attempts: beamAttempts } : {}),
  }
  console.error(`[assess-level] beam: ${beamSection.beam.wins}/${runs} wins, greedy ${beamSection.greedy.wins}/${runs}`)

  let rolloutSection = null
  if (rolloutRuns > 0) {
    console.error(`[assess-level] rollout: ${rolloutRuns} seeds, ${rolloutSamples} samples, depth ${rolloutDepth}`)
    const rolloutAttempts = []
    for (let index = 0; index < rolloutRuns; index++) {
      const seed = seedForRun(level.seed, split, start + index)
      const greedy = greedyReference(level, seed)
      const rollout = rolloutAttempt(level, seed, { samples: rolloutSamples, depth: rolloutDepth })
      rolloutAttempts.push({ seed, greedy, rollout })
      console.error(`[assess-level] rollout ${index + 1}/${rolloutRuns}: greedy ${greedy.won ? 'won' : 'miss'}, rollout ${rollout.won ? 'won' : 'miss'}`)
    }
    rolloutSection = {
      split,
      start,
      runs: rolloutRuns,
      samples: rolloutSamples,
      depth: rolloutDepth,
      greedy: summarizeResults(rolloutAttempts.map(attempt => attempt.greedy), level.moves),
      rollout: summarizeResults(rolloutAttempts.map(attempt => attempt.rollout), level.moves),
      rolloutOnly: rolloutAttempts.filter(attempt => attempt.rollout.won && !attempt.greedy.won).length,
      greedyOnly: rolloutAttempts.filter(attempt => !attempt.rollout.won && attempt.greedy.won).length,
      ...(full ? { attempts: rolloutAttempts } : {}),
    }
  }

  let policiesSection = null
  if (policyRuns > 0) {
    console.error(`[assess-level] policies: ${policies.join(',')} (${policyRuns} runs × ${decisionSeeds} decision seeds)`)
    const policyReport = runPolicyAssessment([level], {
      split,
      start,
      runs: policyRuns,
      decisionSeeds,
      policies,
      combination: { samples: policySamples, setupDepth, beamWidth },
    })
    const [levelReport] = policyReport.levels
    const trimmedLevel = full ? levelReport : (({ attempts: _attempts, ...rest }) => rest)(levelReport)
    policiesSection = { ...policyReport, levels: [trimmedLevel] }
    console.error(`[assess-level] policies: ${policies.map(policy => `${policy} ${levelReport.policies[policy]?.wins ?? 0}/${levelReport.policies[policy]?.validAttempts ?? 0}`).join(', ')}`)
  }

  let humanSection = null
  if (replayData) {
    console.error(`[assess-level] human replays: ${replayData.unique.length} unique records`)
    const excluded = []
    const wins = []
    for (const record of replayData.unique) {
      const checks = record.sources.map(({ source, index, level: historical }) => ({
        source,
        index,
        status: checkHumanReplay(record.replay, level, historical),
      }))
      const evidence = { id: record.id, level: level.id, checks }
      if (!checks.some(check => check.status === 'fits')) {
        excluded.push(evidence)
        continue
      }
      const used = record.replay.initialGame.moves - record.replay.result.movesRemaining
      const left = level.moves - used
      const opening = gameFromState({ ...record.replay.initialGame, moves: level.moves }, level)
      const greedy = greedyFromOpening(opening)
      wins.push({
        ...evidence,
        used,
        historicalLeft: record.replay.result.movesRemaining,
        left,
        fractionLeft: left / level.moves,
        greedy,
        humanAdvantage: greedy.won ? left - greedy.movesLeft : null,
      })
    }
    const attempts = Array.from({ length: runs }, (_, index) => greedyReference(level, seedForRun(level.seed, split, index)))
    const valid = attempts.filter(attempt => !attempt.engineFailed)
    const seededWins = valid.filter(attempt => attempt.won)
    const large = wins.filter(win => win.fractionLeft > 0.5)
    const seededLarge = seededWins.filter(attempt => attempt.movesLeft > level.moves / 2)
    const closeWins = wins.filter(win => win.left <= 2)
    const sameOpeningLargeMargins = large.filter(win => win.greedy.won && win.greedy.movesLeft > level.moves / 2)
    const report = {
      level: level.id,
      budget: level.moves,
      wins,
      seeded: {
        runs,
        failures: runs - valid.length,
        wins: seededWins.length,
        winRate: valid.length ? seededWins.length / valid.length : null,
        overHalfLeft: seededLarge.length,
      },
      largeMargins: large.length,
      closeWins: closeWins.length,
      sameOpeningLargeMargins: sameOpeningLargeMargins.length,
      review: [],
    }
    if (large.length) report.review.push('human-over-half')
    if (large.length > 1) report.review.push('repeated-human-over-half')
    if (report.sameOpeningLargeMargins) report.review.push('same-opening-over-half')
    if (valid.length === runs && report.seeded.winRate > 0.9) report.review.push('greedy-above-90-percent')
    if (report.closeWins) report.review.push('close-human-win')
    if (report.seeded.failures || wins.some(win => win.greedy.engineFailed)) report.review.push('engine-failure')
    const duplicates = replayData.unique.reduce((sum, record) => sum + record.sources.length - 1, 0)
    humanSection = {
      exports: replayData.exports,
      unique: replayData.unique.length,
      duplicates,
      validated: replayData.unique.length - excluded.length,
      excluded,
      reports: wins.length ? [report] : [],
    }
    console.error(`[assess-level] human: ${wins.length} validated win(s), review ${report.review.join(', ') || 'none'}`)
  }

  let budgetSection = null
  if (budgetExtras) {
    const budgets = [...new Set([level.moves, ...budgetExtras])].sort((a, b) => a - b)
    console.error(`[assess-level] budget sweep: ${budgets.join(',')}`)
    const seeds = Array.from({ length: runs }, (_, index) => seedForRun(level.seed, split, start + index))
    const rows = []
    for (const moves of budgets) {
      const candidate = { ...level, moves }
      const greedyResults = seeds.map(seed => greedyReference(candidate, seed))
      const humanWins = replayData
        ? replayData.rawRecords.map(({ replay, historical }) => checkHumanReplay(replay, candidate, historical))
        : []
      const countStatus = status => humanWins.filter(value => value === status).length
      const boosterAssisted = countStatus('boosterExcluded')
      const row = {
        moves,
        greedy: summarizeResults(greedyResults, moves),
        humanWins,
        humanSummary: {
          total: humanWins.length,
          boosterAssisted,
          boosterFree: humanWins.length - boosterAssisted,
          fits: countStatus('fits'),
          overBudget: countStatus('overBudget'),
          levelChanged: countStatus('levelChanged'),
          replayMismatch: countStatus('replayMismatch'),
          engineChanged: countStatus('engineChanged'),
          engineFailed: countStatus('engineFailed'),
        },
        ...(full ? { attempts: seeds.map((seed, index) => ({ seed, greedy: greedyResults[index] })) } : {}),
      }
      rows.push(row)
      console.error(`[assess-level] budget ${moves}: greedy ${row.greedy.wins}/${runs} wins, human fits ${row.humanSummary.fits}/${row.humanSummary.boosterFree}`)
    }
    budgetSection = { split, start, runs, rows }
  }

  const options = {
    split,
    start,
    runs,
    difficulty: { calibrationRuns: runs, evaluationRuns: runs },
    beam: { width: beamWidth, budget: beamBudget },
    rollout: rolloutRuns > 0 ? { runs: rolloutRuns, samples: rolloutSamples, depth: rolloutDepth } : null,
    policies: policyRuns > 0
      ? { runs: policyRuns, decisionSeeds, policies, combination: { samples: policySamples, setupDepth, beamWidth } }
      : null,
    human: replayData ? { runs, split, replays: replayFiles } : null,
    budgets: budgetExtras ? [...new Set([level.moves, ...budgetExtras])].sort((a, b) => a - b) : null,
    full,
  }
  const report = {
    schemaVersion: 1,
    engineRevision: REPLAY_ENGINE_REVISION,
    level: {
      id: level.id,
      title: level.title,
      mode: level.mode,
      moves: level.moves,
      colors: level.weights.filter(weight => weight > 0).length,
      targetColor: level.targetColor,
      targetCount: level.targetCount,
      seed: level.seed,
      fingerprint: levelFingerprint(level),
    },
    options,
    structure,
    difficulty,
    beam: beamSection,
    rollout: rolloutSection,
    policies: policiesSection,
    human: humanSection,
    budget: budgetSection,
  }
  const json = JSON.stringify(report, null, 2)
  if (outPath) {
    mkdirSync(path.dirname(outPath), { recursive: true })
    const temporary = outPath + '.' + process.pid + '.tmp'
    let wroteTemporary = false
    try {
      writeFileSync(temporary, json + '\n', { flag: 'wx' })
      wroteTemporary = true
      renameSync(temporary, outPath)
    } catch (error) {
      if (wroteTemporary) {
        try {
          unlinkSync(temporary)
        } catch (cleanupError) {
          if (cleanupError?.code !== 'ENOENT') throw cleanupError
        }
      }
      throw error
    }
    console.error(`[assess-level] wrote ${outPath}`)
  } else {
    console.log(json)
  }
} finally {
  await server.close()
}
