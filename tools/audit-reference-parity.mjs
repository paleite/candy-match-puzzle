#!/usr/bin/env node
// Audit local reference levels against the real canonical adapter and engine.
// Reference data stays local and ignored by git. No all-levels coverage target
// is assumed: the report states exact, approximate and unsupported rows.

import { readFileSync } from 'node:fs'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { createServer } from 'vite'

import { ReferenceLevelRowSchema } from './reference-level-schema.mjs'

function usage() {
  return [
    'Usage: node tools/audit-reference-parity.mjs [path] [--out FILE]',
    '',
    'Audits reference-levels/levels.jsonl with src/levels/reference-adapter.ts.',
    'Exits 0 when the report is produced; exits nonzero when the input is',
    'missing, empty, or contains invalid rows.',
    'Default path: reference-levels/levels.jsonl',
  ].join('\n')
}

const argv = process.argv.slice(2).filter(arg => arg !== '--')
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(usage())
  process.exit(0)
}
const { values, positionals } = parseArgs({
  args: argv,
  allowPositionals: true,
  options: { out: { type: 'string' } },
})
const filePath = positionals[0] ?? 'reference-levels/levels.jsonl'

const text = readFileSync(filePath, 'utf8')
if (text.length === 0) throw new Error(`${filePath} is empty`)
const lines = text.split('\n')
if (lines.at(-1) === '') lines.pop()

const rows = []
const errors = []
for (let index = 0; index < lines.length; index++) {
  const line = lines[index]
  if (line.trim() === '') {
    errors.push(`line ${index + 1}: blank line`)
    continue
  }
  let parsed
  try {
    parsed = JSON.parse(line)
  } catch (error) {
    errors.push(`line ${index + 1}: invalid JSON: ${error.message}`)
    continue
  }
  const result = ReferenceLevelRowSchema.safeParse(parsed)
  if (!result.success) {
    errors.push(`line ${index + 1}: ${result.error.issues.map(issue => `${issue.path.join('.') || '<root>'}: ${issue.message}`).join('; ')}`)
    continue
  }
  rows.push(result.data)
}

if (errors.length) {
  console.error(JSON.stringify({ file: filePath, validRows: rows.length, invalidRows: lines.length - rows.length, errors: errors.slice(0, 25) }, null, 2))
  process.exit(1)
}

const counter = () => new Map()
const bump = (map, key, amount = 1) => map.set(key, (map.get(key) ?? 0) + amount)
const sortedRecord = map => Object.fromEntries([...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))))

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
let adapter
try {
  adapter = await server.ssrLoadModule('/src/levels/reference-adapter.ts')
} finally {
  await server.close()
}
const { adaptReferenceLevel, REFERENCE_GAME_MODES, REFERENCE_GAME_MODE_CANONICAL } = adapter
if (typeof adaptReferenceLevel !== 'function') throw new Error('Canonical reference adapter did not export adaptReferenceLevel')

const fieldSupport = { supported: counter(), approximate: counter(), unsupported: counter(), excluded: counter(), neutral: counter() }
const unsupportedTokens = counter()
const approximateTokens = counter()
const unsupportedOrderItems = counter()
const unsupportedCannonAmmo = counter()
const unsupportedMixerElements = counter()
const blockerReasons = counter()
const adaptationErrorMessages = counter()
const warnings = counter()
const modeStats = {}
const boardStats = counter()
const excludedFieldOccurrences = counter()
const unsupportedSamples = []
let directlySupported = 0
let approximateSupported = 0
let unsupportedRows = 0
let adaptationErrors = 0

for (const row of rows) {
  const level = row.level
  const boardKey = `${level.tileMap.length}x${level.tileMap[0]?.length ?? 0}`
  bump(boardStats, boardKey)
  const mode = level.gameModeName
  if (!modeStats[mode]) modeStats[mode] = { levels: 0, directlySupported: 0, approximateSupported: 0, unsupported: 0 }
  modeStats[mode].levels++

  let result
  try {
    result = adaptReferenceLevel(level, { id: `reference-${String(row.levelNumber ?? row.ordinal)}` })
  } catch (error) {
    adaptationErrors++
    unsupportedRows++
    modeStats[mode].unsupported++
    bump(blockerReasons, 'adaptationError')
    const message = Array.isArray(error?.issues)
      ? error.issues.map(issue => `${Array.isArray(issue.path) ? issue.path.join('.') : ''}: ${issue.message}`).join('; ')
      : String(error?.message ?? error)
    bump(adaptationErrorMessages, message.slice(0, 240))
    if (unsupportedSamples.length < 25) unsupportedSamples.push({ levelNumber: row.levelNumber, mode, status: 'adaptation-error', error: message })
    continue
  }
  const { report } = result
  for (const field of report.supportedFields) bump(fieldSupport.supported, field)
  for (const field of report.approximateFields) bump(fieldSupport.approximate, field)
  for (const field of report.unsupportedFields) bump(fieldSupport.unsupported, field)
  for (const field of report.excludedFields) { bump(fieldSupport.excluded, field); bump(excludedFieldOccurrences, field) }
  for (const field of report.neutralFields) bump(fieldSupport.neutral, field)
  for (const token of report.unsupportedTokens) bump(unsupportedTokens, token)
  for (const token of report.approximateTokens) bump(approximateTokens, token)
  for (const item of report.unsupportedOrderItems) bump(unsupportedOrderItems, item)
  for (const value of report.unsupportedCannonAmmo) bump(unsupportedCannonAmmo, value)
  for (const value of report.unsupportedMixerElements) bump(unsupportedMixerElements, value)
  for (const warning of report.warnings) bump(warnings, warning)

  const reasons = []
  if (report.unsupportedFields.length) { reasons.push('unsupportedFields'); bump(blockerReasons, 'unsupportedFields') }
  if (report.unsupportedTokens.length) { reasons.push('unsupportedTokens'); bump(blockerReasons, 'unsupportedTokens') }
  if (report.unsupportedOrderItems.length) { reasons.push('unsupportedOrderItems'); bump(blockerReasons, 'unsupportedOrderItems') }
  if (report.unsupportedCannonAmmo.length) { reasons.push('unsupportedCannonAmmo'); bump(blockerReasons, 'unsupportedCannonAmmo') }
  if (report.unsupportedMixerElements.length) { reasons.push('unsupportedMixerElements'); bump(blockerReasons, 'unsupportedMixerElements') }

  if (!report.supported) {
    unsupportedRows++
    modeStats[mode].unsupported++
    if (unsupportedSamples.length < 25) {
      unsupportedSamples.push({
        levelNumber: row.levelNumber,
        mode,
        status: 'unsupported',
        reasons,
        unsupportedFields: report.unsupportedFields,
        unsupportedTokens: report.unsupportedTokens.slice(0, 12),
        unsupportedOrderItems: report.unsupportedOrderItems,
        unsupportedCannonAmmo: report.unsupportedCannonAmmo.slice(0, 8),
      })
    }
  } else if (report.approximate) {
    approximateSupported++
    modeStats[mode].approximateSupported++
  } else {
    directlySupported++
    modeStats[mode].directlySupported++
  }
}

const report = {
  schemaVersion: 2,
  file: filePath,
  levels: rows.length,
  invalidRows: 0,
  adapter: 'src/levels/reference-adapter.ts',
  gameCapabilities: {
    boardSizes: ['9x9', '11x9'],
    modes: [...REFERENCE_GAME_MODES].map(mode => REFERENCE_GAME_MODE_CANONICAL[mode]),
    starThresholds: 3,
    referenceTileMapDecoder: true,
    tiles: 'src/levels/reference-tilemap.ts',
    supportedTokenRange: '000-084 decoded per decompiled TileMapConstants; >=085/unknown tokens reported unsupported',
    excludedLegacyFields: ['shield*', 'candyBars', 'butterscotchBashers', 'levelType', 'randomConfig', 'preferredColors', 'qa', 'name'],
    noAllLevelsCoverageTarget: true,
  },
  support: {
    directlySupported,
    approximateSupported,
    unsupported: unsupportedRows,
    adaptationErrors,
    total: rows.length,
    blockers: sortedRecord(blockerReasons),
    adaptationErrorMessages: sortedRecord(adaptationErrorMessages),
    byMode: Object.fromEntries(Object.entries(modeStats).sort((a, b) => b[1].levels - a[1].levels)),
    boards: sortedRecord(boardStats),
    fieldSupport: {
      supported: sortedRecord(fieldSupport.supported),
      approximate: sortedRecord(fieldSupport.approximate),
      unsupported: sortedRecord(fieldSupport.unsupported),
      excluded: sortedRecord(fieldSupport.excluded),
      neutral: sortedRecord(fieldSupport.neutral),
    },
    excludedFieldOccurrences: sortedRecord(excludedFieldOccurrences),
    unsupportedTokens: sortedRecord(unsupportedTokens),
    approximateTokens: sortedRecord(approximateTokens),
    unsupportedOrderItems: sortedRecord(unsupportedOrderItems),
    unsupportedCannonAmmo: sortedRecord(unsupportedCannonAmmo),
    unsupportedMixerElements: sortedRecord(unsupportedMixerElements),
    warnings: sortedRecord(warnings),
    unsupportedSamples,
  },
  conclusion: 'No all-levels coverage target: report lists actual canonical-adapter support; exact, approximate and unsupported rows are counted separately.',
}

const output = JSON.stringify(report, null, 2)
if (values.out) {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(values.out, output + '\n')
} else {
  console.log(output)
}
