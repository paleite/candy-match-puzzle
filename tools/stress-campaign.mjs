import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    levels: { type: 'string', default: 'all' },
    runs: { type: 'string', default: '1' },
    'seed-start': { type: 'string', default: '0' },
    split: { type: 'string', default: 'calibration' },
    strategies: { type: 'string', default: 'random,greedy,special' },
    modes: { type: 'string', default: 'baseline' },
    threshold: { type: 'string', default: '2' },
    inventory: { type: 'string', default: 'hammer=1,shuffle=1,extraMoves=1' },
    'no-probes': { type: 'boolean', default: false },
    'no-replay-check': { type: 'boolean', default: false },
    'max-commands': { type: 'string' },
    'max-ticks-per-turn': { type: 'string' },
    'max-events-per-turn': { type: 'string' },
    'max-pending-events': { type: 'string' },
    'max-failures': { type: 'string', default: '20' },
    'fail-fast': { type: 'boolean', default: false },
    out: { type: 'string', default: '/tmp/candy-verification-stress' },
  },
})

function parseInteger(text, label, minimum = 0) {
  if (!/^\d+$/.test(text)) throw new Error(`${label} must be a nonnegative integer: ${text}`)
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error(`${label} must be an integer >= ${minimum}: ${text}`)
  return value
}

function parseLevels(spec, levels) {
  if (spec === 'all') return [...levels]
  const byId = new Map(levels.map(level => [level.id, level]))
  const selected = []
  const seen = new Set()
  for (const raw of spec.split(',')) {
    const token = raw.trim()
    if (!token) continue
    let rangeMatch
    if (token.startsWith('level-')) {
      const level = byId.get(token)
      if (!level) throw new Error(`Unknown level id: ${token}`)
      if (!seen.has(level.id)) {
        seen.add(level.id)
        selected.push(level)
      }
    } else if ((rangeMatch = /^(\d+)-(\d+)$/.exec(token))) {
      const start = Number(rangeMatch[1])
      const end = Number(rangeMatch[2])
      if (start > end) throw new Error(`Invalid level range: ${token}`)
      for (let index = start; index <= end; index++) {
        const id = `level-${index}`
        const level = byId.get(id)
        if (!level) throw new Error(`Unknown level id in range: ${id}`)
        if (!seen.has(id)) {
          seen.add(id)
          selected.push(level)
        }
      }
    } else if (/^\d+$/.test(token)) {
      const id = `level-${Number(token)}`
      const level = byId.get(id)
      if (!level) throw new Error(`Unknown level id: ${id}`)
      if (!seen.has(id)) {
        seen.add(id)
        selected.push(level)
      }
    } else {
      throw new Error(`Invalid level selector: ${token}`)
    }
  }
  if (!selected.length) throw new Error('No levels selected')
  return selected
}

function parseStrategies(spec) {
  const strategies = spec.split(',').map(value => value.trim()).filter(Boolean)
  const allowed = new Set(['random', 'greedy', 'special'])
  for (const strategy of strategies) if (!allowed.has(strategy)) throw new Error(`Unknown strategy: ${strategy}`)
  if (!strategies.length) throw new Error('No strategies selected')
  return strategies
}

function parseModes(spec, threshold) {
  const modes = []
  const seen = new Set()
  const push = mode => {
    if (seen.has(mode.mode)) return
    seen.add(mode.mode)
    modes.push(mode)
  }
  for (const raw of spec.split(',').map(value => value.trim()).filter(Boolean)) {
    if (raw === 'baseline') push({ mode: 'baseline', threshold: 1 })
    else if (raw === 'shadow' || raw === 'age-gate') push({ mode: raw, threshold })
    else if (raw === 'experimental') {
      push({ mode: 'shadow', threshold })
      push({ mode: 'age-gate', threshold })
    } else if (raw === 'all') {
      push({ mode: 'baseline', threshold: 1 })
      push({ mode: 'shadow', threshold })
      push({ mode: 'age-gate', threshold })
    } else {
      throw new Error(`Unknown match mode: ${raw}`)
    }
  }
  if (!modes.length) throw new Error('No match modes selected')
  return modes
}

function parseInventory(spec) {
  const inventory = { hammer: 0, shuffle: 0, extraMoves: 0 }
  for (const raw of spec.split(',').map(value => value.trim()).filter(Boolean)) {
    if (raw === 'none') continue
    const match = /^(hammer|shuffle|extraMoves)=(\d+)$/.exec(raw)
    if (!match) throw new Error(`Invalid inventory entry: ${raw}`)
    inventory[match[1]] = parseInteger(match[2], `inventory.${match[1]}`)
  }
  return inventory
}

function engineFingerprint() {
  const hash = createHash('sha256')
  const files = []
  for (const dir of ['src/domain']) {
    for (const file of readdirSync(path.join(repoRoot, dir)).filter(name => name.endsWith('.ts')).sort()) {
      files.push(path.join(dir, file))
    }
  }
  files.push(path.join('src', 'levels', 'schema.ts'))
  files.sort()
  for (const file of files) hash.update(file).update(readFileSync(path.join(repoRoot, file)))
  return hash.digest('hex')
}

function gitRevision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

const runs = parseInteger(values.runs, 'runs', 1)
const seedStart = parseInteger(values['seed-start'], 'seed-start')
const threshold = parseInteger(values.threshold, 'threshold', 1)
const maxFailures = parseInteger(values['max-failures'], 'max-failures', 1)
const maxCommands = values['max-commands'] === undefined ? undefined : parseInteger(values['max-commands'], 'max-commands', 1)
const limits = {
  ...(values['max-ticks-per-turn'] === undefined ? {} : { maxTicksPerTurn: parseInteger(values['max-ticks-per-turn'], 'max-ticks-per-turn', 1) }),
  ...(values['max-events-per-turn'] === undefined ? {} : { maxEventsPerTurn: parseInteger(values['max-events-per-turn'], 'max-events-per-turn', 1) }),
  ...(values['max-pending-events'] === undefined ? {} : { maxPendingEvents: parseInteger(values['max-pending-events'], 'max-pending-events', 1) }),
}
if (values.split !== 'calibration' && values.split !== 'evaluation') throw new Error('split must be calibration or evaluation')
const modes = parseModes(values.modes, threshold)
const strategies = parseStrategies(values.strategies)
const inventory = parseInventory(values.inventory)
const fingerprint = engineFingerprint()
const revision = gitRevision()

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})
try {
  const { levels } = await server.ssrLoadModule('/src/levels/campaign.ts')
  const { runStressCampaign } = await server.ssrLoadModule('/src/verification/campaign.ts')
  const selectedLevels = parseLevels(values.levels, levels)
  console.error(`Invariant stress: ${selectedLevels.length} level(s), modes ${modes.map(mode => `${mode.mode}:${mode.threshold}`).join(',')}, strategies ${strategies.join(',')}, runs ${runs}, revision ${revision.slice(0, 12)}, engine ${fingerprint.slice(0, 12)}`)
  const { summary, artifacts } = runStressCampaign({
    levels: selectedLevels,
    runs,
    seedStart,
    split: values.split,
    strategies,
    modes,
    inventory,
    probeBoosters: !values['no-probes'],
    verifyReplay: !values['no-replay-check'],
    maxCommands,
    maxFailures,
    failFast: values['fail-fast'],
    limits: Object.keys(limits).length ? limits : undefined,
    gitRevision: revision,
    engineFingerprint: fingerprint,
  })
  const out = path.resolve(values.out)
  mkdirSync(out, { recursive: true })
  for (const failure of artifacts) {
    writeFileSync(path.join(out, failure.filename), JSON.stringify(failure.artifact))
  }
  writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
  console.error(`Attempts ${summary.attempts}: wins ${summary.wins}, losses ${summary.losses}, incomplete ${summary.incomplete}, failures ${summary.failures}${summary.stoppedEarly ? ' (stopped early)' : ''}`)
  if (summary.failures > 0) {
    for (const entry of summary.failureIndex) {
      console.error(`FAIL ${entry.filename}: ${entry.invariant} at tick ${entry.tick} (${entry.phase})`)
    }
    console.error(`Artifacts written to ${out}`)
    process.exitCode = 1
  } else {
    console.log(`stress campaign passed (${summary.attempts} attempts, ${selectedLevels.length} levels); summary ${path.join(out, 'summary.json')}`)
  }
} finally {
  await server.close()
}
