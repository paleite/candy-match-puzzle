import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    level: { type: 'string', default: 'all' },
    policies: { type: 'string', default: 'random,special,combination' },
    split: { type: 'string', default: 'evaluation' },
    start: { type: 'string', default: '0' },
    runs: { type: 'string', default: '1' },
    'decision-seeds': { type: 'string', default: '1' },
    samples: { type: 'string', default: '2' },
    'setup-depth': { type: 'string', default: '2' },
    'beam-width': { type: 'string', default: '4' },
    'max-search-cost': { type: 'string' },
    out: { type: 'string' },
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

function parsePolicies(spec) {
  const policies = spec.split(',').map(value => value.trim()).filter(Boolean)
  const allowed = new Set(['random', 'special', 'combination'])
  for (const policy of policies) if (!allowed.has(policy)) throw new Error(`Unknown policy: ${policy}`)
  if (!policies.length) throw new Error('No policies selected')
  return policies
}

function hashFiles(files) {
  const digest = createHash('sha256')
  for (const file of [...new Set(files)].sort()) {
    digest.update(file).update('\0').update(readFileSync(path.join(repoRoot, file))).update('\0')
  }
  return digest.digest('hex')
}

function filesIn(dir) {
  return readdirSync(path.join(repoRoot, dir), { recursive: true })
    .filter(file => typeof file === 'string' && file.endsWith('.ts'))
    .map(file => `${dir}/${file}`)
}

function engineFingerprint() {
  return hashFiles([
    'src/levels/schema.ts',
    ...filesIn('src/domain'),
    ...filesIn('src/simulation'),
  ])
}

function sourceFingerprint() {
  return hashFiles([
    'tools/assess-policies.mjs',
    ...filesIn('src/domain'),
    ...filesIn('src/solver'),
    ...filesIn('src/simulation'),
    ...filesIn('src/levels'),
  ])
}

function gitRevision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

if (values.split !== 'calibration' && values.split !== 'evaluation') throw new Error('split must be calibration or evaluation')
const start = parseInteger(values.start, 'start')
const runs = parseInteger(values.runs, 'runs', 1)
if (runs > 100) throw new Error('runs must be 1–100')
const decisionSeeds = parseInteger(values['decision-seeds'], 'decision-seeds', 1)
if (decisionSeeds > 100) throw new Error('decision-seeds must be 1–100')
const combination = {
  samples: parseInteger(values.samples, 'samples', 1),
  setupDepth: parseInteger(values['setup-depth'], 'setup-depth', 2),
  beamWidth: parseInteger(values['beam-width'], 'beam-width', 1),
}
const maxSearchCost = values['max-search-cost'] === undefined ? undefined : parseInteger(values['max-search-cost'], 'max-search-cost', 1)
const policies = parsePolicies(values.policies)
const revision = gitRevision()
const engine = engineFingerprint()
const source = sourceFingerprint()

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})
try {
  const { levels } = await server.ssrLoadModule('/src/levels/campaign.ts')
  const { runPolicyAssessment } = await server.ssrLoadModule('/src/solver/policy-runner.ts')
  const selected = parseLevels(values.level, levels)
  const options = {
    split: values.split,
    start,
    runs,
    decisionSeeds,
    policies,
    combination,
    ...(maxSearchCost === undefined ? {} : { maxSearchCost }),
    revision,
    engineFingerprint: engine,
    sourceFingerprint: source,
  }
  const levelReports = []
  let baseReport
  for (const level of selected) {
    const report = runPolicyAssessment([level], options)
    if (!baseReport) baseReport = report
    const levelReport = report.levels[0]
    levelReports.push(levelReport)
    const lines = policies.map(policy => {
      const summary = levelReport.policies[policy]
      return `${policy} ${summary?.wins ?? 0}/${summary?.validAttempts ?? 0}`
    })
    console.error(`${level.id}: ${lines.join(', ')}`)
  }
  if (!baseReport) throw new Error('No levels selected')
  if (sourceFingerprint() !== source) throw new Error('Simulation sources changed during assessment; report was not written')
  const report = { ...baseReport, levels: levelReports }
  const json = JSON.stringify(report, null, 2)
  if (values.out) {
    const output = path.resolve(values.out)
    mkdirSync(path.dirname(output), { recursive: true })
    const temporary = output + '.tmp'
    writeFileSync(temporary, json)
    renameSync(temporary, output)
    console.error(`Wrote JSON report to ${values.out}`)
  } else {
    console.log(json)
  }
} finally {
  await server.close()
}
