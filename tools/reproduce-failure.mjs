import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  allowPositionals: true,
  options: {
    input: { type: 'string', short: 'i' },
    minimize: { type: 'boolean', default: false },
    'max-attempts': { type: 'string', default: '1200' },
    write: { type: 'string' },
    json: { type: 'boolean', default: false },
    'skip-level-check': { type: 'boolean', default: false },
  },
})

const inputPath = values.input ?? positionals[0]
if (!inputPath) {
  console.error('Usage: node tools/reproduce-failure.mjs <failure-artifact.json> [--minimize] [--write <path>] [--json]')
  process.exit(2)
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

const currentFingerprint = engineFingerprint()
const currentRevision = gitRevision()

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})
try {
  const { levels } = await server.ssrLoadModule('/src/levels/campaign.ts')
  const { FailureArtifactSchema } = await server.ssrLoadModule('/src/verification/artifact.ts')
  const { levelFingerprint } = await server.ssrLoadModule('/src/verification/fingerprint.ts')
  const { reproduceFailure, minimizeFailure } = await server.ssrLoadModule('/src/verification/replay.ts')
  let raw
  try {
    raw = JSON.parse(readFileSync(path.resolve(inputPath), 'utf8'))
  } catch (error) {
    console.error(`Cannot read artifact ${inputPath}: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(2)
  }
  const parsed = FailureArtifactSchema.safeParse(raw)
  if (!parsed.success) {
    console.error('Invalid failure artifact:')
    for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.') || '<root>'}: ${issue.message}`)
    process.exit(2)
  }
  const artifact = parsed.data
  const level = levels.find(candidate => candidate.id === artifact.levelId)
  if (!level) {
    console.error(`Level ${artifact.levelId} was not found in the current campaign`)
    process.exit(2)
  }
  const fingerprint = levelFingerprint(level)
  if (fingerprint !== artifact.levelFingerprint && !values['skip-level-check']) {
    console.error(`Level fingerprint mismatch for ${artifact.levelId}: current ${fingerprint}, artifact ${artifact.levelFingerprint}`)
    console.error('Pass --skip-level-check to attempt reproduction against the changed level definition')
    process.exit(2)
  }
  const result = reproduceFailure(artifact, level)
  const engineMatches = currentFingerprint === artifact.engineFingerprint
  const revisionMatches = currentRevision === artifact.gitRevision
  let minimized
  if (values.minimize) {
    const maxAttempts = /^\d+$/.test(values['max-attempts']) ? Number(values['max-attempts']) : 1200
    minimized = minimizeFailure(artifact, level, { maxAttempts })
    if (values.write && minimized.reproduced) writeFileSync(path.resolve(values.write), JSON.stringify(minimized.artifact) + '\n')
  }
  const report = {
    input: path.resolve(inputPath),
    reproduced: result.reproduced,
    matchesArtifact: result.matchesArtifact,
    expected: result.expected,
    actual: result.failure
      ? {
        invariant: result.failure.invariant,
        message: result.failure.message,
        tick: result.failure.tick,
        phase: result.failure.phase,
        commandIndex: result.failure.commandIndex,
      }
      : null,
    commands: artifact.commands.length,
    levelId: artifact.levelId,
    levelFingerprintMatches: fingerprint === artifact.levelFingerprint,
    engineFingerprint: artifact.engineFingerprint,
    currentEngineFingerprint: currentFingerprint,
    engineMatches,
    gitRevision: artifact.gitRevision,
    currentGitRevision: currentRevision,
    revisionMatches,
    ...(minimized ? {
      minimized: {
        reproduced: minimized.reproduced,
        attempts: minimized.attempts,
        originalCommands: minimized.originalCommands,
        minimizedCommands: minimized.minimizedCommands,
        removed: minimized.removed,
        commands: minimized.artifact.commands,
        failedInvariant: minimized.artifact.failedInvariant,
        failingTick: minimized.artifact.failingTick,
        failingPhase: minimized.artifact.failingPhase,
        written: values.write ? path.resolve(values.write) : null,
      },
    } : {}),
  }
  if (values.json) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(`Artifact: ${report.input}`)
    console.log(`Level: ${artifact.levelId} (fingerprint ${fingerprint === artifact.levelFingerprint ? 'matches' : 'DIFFERS'})`)
    console.log(`Engine fingerprint: ${engineMatches ? 'matches' : 'DIFFERS'} (artifact ${artifact.engineFingerprint.slice(0, 16)}, current ${currentFingerprint.slice(0, 16)})`)
    console.log(`Git revision: ${revisionMatches ? 'matches' : 'DIFFERS'} (artifact ${artifact.gitRevision}, current ${currentRevision})`)
    console.log(`Expected: ${result.expected.invariant} at tick ${result.expected.tick} (${result.expected.phase})`)
    if (result.failure) {
      console.log(`Actual:   ${result.failure.invariant} at tick ${result.failure.tick} (${result.failure.phase}), command index ${result.failure.commandIndex}`)
      console.log(`Message:  ${result.failure.message}`)
    } else {
      console.log('Actual:   no failure')
    }
    console.log(result.reproduced ? (result.matchesArtifact ? 'REPRODUCED (exact tick/phase match)' : 'REPRODUCED (invariant matched, tick/phase differs)') : 'NOT REPRODUCED')
    if (minimized) {
      console.log(`Minimized: ${minimized.reproduced ? `${minimized.originalCommands} -> ${minimized.minimizedCommands} commands (${minimized.attempts} attempts)` : 'original failure did not reproduce'}`)
      if (minimized.reproduced) console.log(JSON.stringify(minimized.artifact.commands))
      if (values.write && minimized.reproduced) console.log(`Written: ${path.resolve(values.write)}`)
    }
  }
  process.exitCode = result.reproduced && (!minimized || minimized.reproduced) ? 0 : 1
} finally {
  await server.close()
}
