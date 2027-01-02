import {
  createReferenceGame,
  referenceObjectives,
  referenceObjectivesComplete,
  referenceStarsForScore,
  swapReferenceCells,
} from '../../src/reference/engine'
import { REFERENCE_DEBUG_LEVELS } from '../../src/reference/levels'

type HarnessResult = Readonly<{
  id: string
  name: string
  ok: boolean
  errors: readonly string[]
  swaps: number
  score: number
  turns: number
  status: string
}>

function runLevel(level: (typeof REFERENCE_DEBUG_LEVELS)[number]): HarnessResult {
  const errors: string[] = []
  try {
    const initial = createReferenceGame(level)
    if (initial.rows !== level.rows || initial.columns !== level.columns) errors.push('initial dimensions do not match level')
    if (initial.status !== 'playing') errors.push(`initial status was ${initial.status}`)
    const objectives = referenceObjectives(initial)
    if (objectives.length === 0) errors.push('level has no objectives')
    if (level.rows !== 9 && level.rows !== 11) errors.push(`debug board rows must be 9 or 11, got ${level.rows}`)
    if (level.columns !== 9) errors.push(`debug board columns must be 9, got ${level.columns}`)

    let current = initial
    let acceptedSwaps = 0
    for (const [first, second] of level.smoke.swaps) {
      const before = JSON.stringify(current)
      const result = swapReferenceCells(current, first, second)
      if (JSON.stringify(current) !== before) errors.push('swap mutated its input state')
      if (!result.accepted) {
        errors.push(`swap ${first}->${second} rejected: ${result.message}`)
        break
      }
      acceptedSwaps += 1
      current = result.state
    }
    if (level.smoke.swaps.length === 0) errors.push('smoke spec has no swaps')
    if (acceptedSwaps !== level.smoke.swaps.length) errors.push(`accepted ${acceptedSwaps}/${level.smoke.swaps.length} smoke swaps`)
    if (!level.smoke.expect(current)) errors.push(`smoke expectation failed: ${level.smoke.description}`)
    if (referenceObjectivesComplete(current) && current.status !== 'won') errors.push('objectives complete but status is not won')

    // Deterministic replay from a fresh game must produce the same final state.
    let replay = createReferenceGame(level)
    for (const [first, second] of level.smoke.swaps) replay = swapReferenceCells(replay, first, second).state
    if (JSON.stringify(replay) !== JSON.stringify(current)) errors.push('replay final state differs from first run')

    const stars = referenceStarsForScore(level.scoreTargets[2], level.scoreTargets)
    if (stars !== 3) errors.push(`three-star threshold returned ${stars} stars`)

    return {
      id: level.id,
      name: level.title,
      ok: errors.length === 0,
      errors,
      swaps: acceptedSwaps,
      score: current.score,
      turns: current.turn,
      status: current.status,
    }
  } catch (error) {
    errors.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error))
    return { id: level.id, name: level.title, ok: false, errors, swaps: 0, score: 0, turns: 0, status: 'error' }
  }
}

const results = REFERENCE_DEBUG_LEVELS.map(runLevel)
const payload = { ok: results.every(result => result.ok), count: results.length, results }
const resultNode = document.getElementById('result')
if (resultNode) resultNode.textContent = JSON.stringify(payload, null, 2)
document.body.dataset.harnessResult = payload.ok ? 'PASS' : 'FAIL'
