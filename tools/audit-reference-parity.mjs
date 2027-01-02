#!/usr/bin/env node
// Audit all local reference levels against the current game's level capabilities.
// This path is a read-only check: reference data stays local and ignored by git.

import { readFileSync } from 'node:fs'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { ReferenceLevelRowSchema } from './reference-level-schema.mjs'

function usage() {
  return [
    'Usage: node tools/audit-reference-parity.mjs [path] [--out FILE]',
    '',
    'Audits reference-levels/levels.jsonl against the current game LevelSchema',
    'and engine capabilities. Exits 0 when the report is produced; exits nonzero',
    'when the input is missing, empty, or contains invalid rows.',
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
  options: {
    out: { type: 'string' },
  },
})
const filePath = positionals[0] ?? 'reference-levels/levels.jsonl'

// Current game capability profile, derived from src/levels/schema.ts,
// src/domain/topology.ts and src/domain/core.ts (8x8 board, three modes,
// two star thresholds, no reference tile-map decoder).
const GAME_CAPABILITIES = Object.freeze({
  boardRows: 8,
  boardColumns: 8,
  modes: Object.freeze(['order', 'light-up', 'jelly-order']),
  starThresholds: 2,
  referenceTileMapDecoder: false,
  modeCompatibility: Object.freeze({
    'Light up': { compatible: true, status: 'objective-shape-only', reason: 'Current light-up mode clears jelly layers, but board geometry and tile-map decoding are not compatible.' },
    'Order': { compatible: false, status: 'mismatch', reason: 'Reference Order uses _itemsToOrder/ORDER objectives; current order mode tracks only target-color count.' },
    'Jelly Order': { compatible: false, status: 'mismatch', reason: 'Reference Jelly Order combines jelly and item orders; current jelly-order mode uses jelly plus target-color count.' },
    'Drop down': { compatible: false, status: 'unsupported', reason: 'Ingredient drop-down objectives are not modeled.' },
    'Order Drop Down': { compatible: false, status: 'unsupported', reason: 'Ingredient drop-down and item orders are not modeled.' },
    'Jelly Drop down': { compatible: false, status: 'unsupported', reason: 'Ingredient drop-down plus jelly objectives are not modeled.' },
    'Rainbow Rapids': { compatible: false, status: 'unsupported', reason: 'Rainbow Rapids streams and objectives are not modeled.' },
    'Rainbow Rapids Order': { compatible: false, status: 'unsupported', reason: 'Rainbow Rapids plus item orders are not modeled.' },
    'Rainbow Rapids Jelly': { compatible: false, status: 'unsupported', reason: 'Rainbow Rapids plus jelly objectives are not modeled.' },
    'Rainbow Rapids Drop Down': { compatible: false, status: 'unsupported', reason: 'Rainbow Rapids plus ingredient drop-down objectives are not modeled.' },
  }),
})

// Fields understood as identity/settings/metadata rather than missing mechanics.
// Neutral constant fields (always 0/false/empty) are also excluded at runtime.
const CORE_OR_METADATA_FIELDS = new Set([
  'protocolVersion',
  'numberOfColours',
  'preferredColors',
  'boardRows',
  'boardColumns',
  'randomSeed',
  'qa',
  'disablePreLevelBoosters',
  'scoreTargets',
  'moveLimit',
  'gameModeName',
  'levelType',
  'tileMap',
  'levelDefinitionId_meta',
  'version_meta',
  'id_meta',
  'episodeId',
  'levelId',
  'name',
])

const text = readFileSync(filePath, 'utf8')
if (text.length === 0) throw new Error(`${filePath} is empty`)
const lines = text.split('\n')
if (lines.at(-1) === '') lines.pop()

const levels = []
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
  levels.push(result.data.level)
}

if (errors.length) {
  console.error(JSON.stringify({ file: filePath, validRows: levels.length, invalidRows: lines.length - levels.length, errors: errors.slice(0, 25) }, null, 2))
  process.exit(1)
}

const fieldValues = new Map()
for (const level of levels) {
  for (const [key, value] of Object.entries(level)) {
    if (value === undefined) continue
    if (!fieldValues.has(key)) fieldValues.set(key, [])
    fieldValues.get(key).push(value)
  }
}
const isNeutralConstant = values => {
  const serialized = new Set(values.map(value => JSON.stringify(value)))
  return serialized.size === 1 && ['0', 'false', '[]', '{}', 'null'].includes([...serialized][0])
}
const neutralConstantFields = []
const unsupportedFeatureFields = new Map()
for (const [key, values] of fieldValues) {
  if (CORE_OR_METADATA_FIELDS.has(key)) continue
  if (isNeutralConstant(values)) {
    neutralConstantFields.push(key)
    continue
  }
  unsupportedFeatureFields.set(key, values.length)
}

const BOARD_BLOCK = 'boardGeometry (all reference boards are 9x9 or 11x9; game is fixed 8x8)'
const TILE_MAP_BLOCK = 'referenceTileMapDecoder (game has no reference tileMap/token importer)'
const SCORE_BLOCK = 'threeStarScoreTargets (reference has 3 scoreTargets; game has 2 star thresholds)'
const MODE_BLOCK = 'modeObjective (reference mode/objective semantics not supported)'
const LEVEL_TYPE_BLOCK = 'levelTypeModifiers (reference levelType tags are not implemented)'
const SIDE_FEATURE_BLOCK = 'sideFeatureMechanics (reference side feature fields not implemented)'

const blockerCounts = {
  [BOARD_BLOCK]: 0,
  [TILE_MAP_BLOCK]: 0,
  [SCORE_BLOCK]: 0,
  [MODE_BLOCK]: 0,
  [LEVEL_TYPE_BLOCK]: 0,
  [SIDE_FEATURE_BLOCK]: 0,
}
const modeStats = {}
const boardStats = {}
const levelTypeCounts = {}
let directlySupported = 0

for (const level of levels) {
  const blockers = new Set()
  const boardKey = `${level.boardRows ?? level.tileMap.length}x${level.boardColumns ?? 9}`
  boardStats[boardKey] = (boardStats[boardKey] ?? 0) + 1
  if (level.tileMap.length !== GAME_CAPABILITIES.boardRows || (level.tileMap[0]?.length ?? GAME_CAPABILITIES.boardColumns) !== GAME_CAPABILITIES.boardColumns) {
    blockers.add(BOARD_BLOCK)
  }
  blockers.add(TILE_MAP_BLOCK)
  if ((level.scoreTargets?.length ?? 0) !== GAME_CAPABILITIES.starThresholds) blockers.add(SCORE_BLOCK)

  const mode = modeStats[level.gameModeName] ?? { levels: 0, compatible: 0, blocker: 0 }
  mode.levels++
  const modeCompatible = GAME_CAPABILITIES.modeCompatibility[level.gameModeName]?.compatible === true
  if (!modeCompatible) {
    blockers.add(MODE_BLOCK)
    mode.blocker++
  } else {
    mode.compatible++
  }
  modeStats[level.gameModeName] = mode

  if (level.levelType !== undefined) {
    for (const tag of level.levelType) levelTypeCounts[tag] = (levelTypeCounts[tag] ?? 0) + 1
    if (level.levelType.length > 0) blockers.add(LEVEL_TYPE_BLOCK)
  }
  if (Object.keys(level).some(key => unsupportedFeatureFields.has(key))) blockers.add(SIDE_FEATURE_BLOCK)

  for (const blocker of blockers) blockerCounts[blocker] = (blockerCounts[blocker] ?? 0) + 1
  if (blockers.size === 0) directlySupported++
}

const report = {
  schemaVersion: 1,
  file: filePath,
  levels: levels.length,
  invalidRows: 0,
  gameCapabilities: {
    boardRows: GAME_CAPABILITIES.boardRows,
    boardColumns: GAME_CAPABILITIES.boardColumns,
    modes: GAME_CAPABILITIES.modes,
    starThresholds: GAME_CAPABILITIES.starThresholds,
    referenceTileMapDecoder: GAME_CAPABILITIES.referenceTileMapDecoder,
    referenceModeCompatibility: GAME_CAPABILITIES.modeCompatibility,
  },
  support: {
    directlySupported,
    blocked: levels.length - directlySupported,
    blockers: Object.fromEntries(Object.entries(blockerCounts).sort((a, b) => b[1] - a[1])),
    byMode: Object.fromEntries(Object.entries(modeStats).sort((a, b) => b[1].levels - a[1].levels)),
    boards: Object.fromEntries(Object.entries(boardStats).sort((a, b) => b[1] - a[1])),
    levelTypeTags: Object.fromEntries(Object.entries(levelTypeCounts).sort((a, b) => b[1] - a[1])),
    unsupportedFeatureFields: Object.fromEntries([...unsupportedFeatureFields.entries()].sort((a, b) => b[1] - a[1])),
    neutralConstantFields: [...neutralConstantFields].sort(),
  },
  conclusion: directlySupported === levels.length
    ? 'All reference levels are directly supported by the current game capabilities.'
    : 'The current game does not directly support all reference levels; blockers are listed above.',
}

const output = JSON.stringify(report, null, 2)
if (values.out) {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(values.out, output + '\n')
} else {
  console.log(output)
}
