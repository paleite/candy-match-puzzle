#!/usr/bin/env node
// Validate the local reference-level JSONL against the strict schema.

import { readFileSync } from 'node:fs'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { ReferenceLevelRowSchema } from './reference-level-schema.mjs'

function usage() {
  return [
    'Usage: node tools/validate-reference-levels.mjs [path] [--max-errors N]',
    '',
    'Validates each JSONL line against tools/reference-level-schema.mjs and checks',
    'file-level ordering (line index === ordinal, contiguous level numbers).',
    'Default path: reference-levels/levels.jsonl',
  ].join('\n')
}

const raw = process.argv.slice(2)
if (raw.includes('--help') || raw.includes('-h')) {
  console.log(usage())
  process.exit(0)
}
let positional
let maxErrors = 25
const passThrough = []
for (let index = 0; index < raw.length; index++) {
  if (raw[index] === '--max-errors') {
    maxErrors = Number(raw[++index])
    if (!Number.isInteger(maxErrors) || maxErrors < 1) throw new Error('--max-errors must be a positive integer')
  } else if (raw[index].startsWith('--max-errors=')) {
    maxErrors = Number(raw[index].slice('--max-errors='.length))
    if (!Number.isInteger(maxErrors) || maxErrors < 1) throw new Error('--max-errors must be a positive integer')
  } else if (raw[index].startsWith('-')) {
    passThrough.push(raw[index])
  } else {
    positional = raw[index]
  }
}
if (passThrough.length) {
  const { values } = parseArgs({ args: passThrough, options: { help: { type: 'boolean' } } })
  if (!values.help) throw new Error(`Unknown option: ${passThrough[0]}`)
}
const filePath = positional ?? 'reference-levels/levels.jsonl'

const text = readFileSync(filePath, 'utf8')
if (text.length === 0) throw new Error(`${filePath} is empty`)
const lines = text.split('\n')
if (lines.at(-1) === '') lines.pop()

const errors = []
const levelNumbers = new Set()
const modes = new Map()
const tokenCount = new Map()
let validRows = 0
let minOrdinal = Infinity
let maxOrdinal = -Infinity

function recordError(lineNumber, message) {
  if (errors.length < maxErrors) errors.push(`line ${lineNumber}: ${message}`)
}

for (let index = 0; index < lines.length; index++) {
  const lineNumber = index + 1
  const line = lines[index]
  if (line.trim() === '') {
    recordError(lineNumber, 'blank line')
    continue
  }
  let parsed
  try {
    parsed = JSON.parse(line)
  } catch (error) {
    recordError(lineNumber, `invalid JSON: ${error.message}`)
    continue
  }
  const result = ReferenceLevelRowSchema.safeParse(parsed)
  if (!result.success) {
    for (const issue of result.error.issues) {
      recordError(lineNumber, `${issue.path.join('.') || '<root>'}: ${issue.message}`)
    }
    continue
  }
  const row = result.data
  if (row.ordinal !== index) {
    recordError(lineNumber, `ordinal ${row.ordinal} does not match line index ${index}`)
    continue
  }
  if (levelNumbers.has(row.levelNumber)) {
    recordError(lineNumber, `duplicate levelNumber ${row.levelNumber}`)
    continue
  }
  levelNumbers.add(row.levelNumber)
  validRows++
  minOrdinal = Math.min(minOrdinal, row.ordinal)
  maxOrdinal = Math.max(maxOrdinal, row.ordinal)
  modes.set(row.level.gameModeName, (modes.get(row.level.gameModeName) ?? 0) + 1)
  for (const tileRow of row.level.tileMap) {
    for (const cell of tileRow) {
      for (let offset = 0; offset < cell.length; offset += 3) {
        const token = cell.slice(offset, offset + 3)
        tokenCount.set(token, (tokenCount.get(token) ?? 0) + 1)
      }
    }
  }
}

const summary = {
  file: filePath,
  lines: lines.length,
  validRows,
  invalidLines: lines.length - validRows,
  ordinals: validRows ? { min: minOrdinal, max: maxOrdinal } : null,
  modes: Object.fromEntries([...modes.entries()].sort((a, b) => b[1] - a[1])),
  uniqueTileTokens: tokenCount.size,
  errorCount: errors.length,
  errors,
  maxErrorsReached: errors.length === maxErrors,
}
console.log(JSON.stringify(summary, null, 2))
if (errors.length || validRows !== lines.length) process.exitCode = 1
