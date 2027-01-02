import { createRoot } from 'react-dom/client'

import { createReferenceGame, swapReferenceCells } from '../../src/reference/engine'
import { REFERENCE_DEBUG_LEVELS } from '../../src/reference/levels'
import { ReferenceDebugScreen } from '../../src/reference/ReferenceDebugScreen'
import type { ReferenceDebugLevel, ReferenceGameState } from '../../src/reference/types'

type UiHarnessResult = Readonly<{
  id: string
  name: string
  ok: boolean
  errors: readonly string[]
  swaps: number
  turn: number
  status: string
}>

const nextFrame = (): Promise<void> => new Promise(resolve => {
  requestAnimationFrame(() => resolve())
})

async function waitFor<T>(probe: () => T | null | undefined, label: string, timeoutMs = 5000): Promise<T> {
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    const value = probe()
    if (value !== null && value !== undefined) return value
    await nextFrame()
  }
  throw new Error(`Timed out waiting for ${label}`)
}

function stateSnapshot(state: ReferenceGameState): Readonly<{ turn: number; status: string; score: number; moves: number; metrics: string }> {
  return {
    turn: state.turn,
    status: state.status,
    score: state.score,
    moves: state.moves,
    metrics: JSON.stringify(state.metrics),
  }
}

async function runLevel(
  root: ReturnType<typeof createRoot>,
  level: ReferenceDebugLevel,
): Promise<UiHarnessResult> {
  const errors: string[] = []
  try {
    root.render(<ReferenceDebugScreen level={level} onExit={() => undefined} />)
    let main = await waitFor(
      () => document.querySelector<HTMLElement>(`main[data-debug-id="${level.id}"]`),
      `reference debug screen ${level.id}`,
    )
    const cells = main.querySelectorAll<HTMLButtonElement>('button[data-cell-index]')
    if (cells.length !== level.rows * level.columns) errors.push(`expected ${level.rows * level.columns} cell buttons, found ${cells.length}`)

    let expected = createReferenceGame(level)
    let accepted = 0
    for (const [first, second] of level.smoke.swaps) {
      const beforeTurn = Number(main.dataset.turn ?? '0')
      const cellA = await waitFor(
        () => main.querySelector<HTMLButtonElement>(`button[data-cell-index="${first}"]`),
        `cell ${first} for ${level.id}`,
      )
      cellA.click()
      await nextFrame()
      await nextFrame()
      const cellB = await waitFor(
        () => main.querySelector<HTMLButtonElement>(`button[data-cell-index="${second}"]`),
        `cell ${second} for ${level.id}`,
      )
      cellB.click()
      const result = swapReferenceCells(expected, first, second)
      if (!result.accepted) {
        errors.push(`expected smoke swap ${first}->${second} rejected: ${result.message}`)
        break
      }
      expected = result.state
      accepted += 1
      await waitFor(
        () => Number(main.dataset.turn ?? '0') > beforeTurn ? true : null,
        `turn update after swap ${first}->${second} on ${level.id}`,
      )
      main = await waitFor(
        () => document.querySelector<HTMLElement>(`main[data-debug-id="${level.id}"]`),
        `updated reference debug screen ${level.id}`,
      )
    }

    if (!level.smoke.expect(expected)) errors.push('engine smoke expectation failed')
    const expectedSnapshot = stateSnapshot(expected)
    const actualSnapshot = {
      turn: Number(main.dataset.turn ?? '-1'),
      status: main.dataset.status ?? '',
      score: Number(main.dataset.score ?? '-1'),
      moves: Number(main.dataset.moves ?? '-1'),
      metrics: main.dataset.metrics ?? '',
    }
    if (actualSnapshot.turn !== expectedSnapshot.turn) errors.push(`UI turn ${actualSnapshot.turn} != engine ${expectedSnapshot.turn}`)
    if (actualSnapshot.status !== expectedSnapshot.status) errors.push(`UI status ${actualSnapshot.status} != engine ${expectedSnapshot.status}`)
    if (actualSnapshot.score !== expectedSnapshot.score) errors.push(`UI score ${actualSnapshot.score} != engine ${expectedSnapshot.score}`)
    if (actualSnapshot.moves !== expectedSnapshot.moves) errors.push(`UI moves ${actualSnapshot.moves} != engine ${expectedSnapshot.moves}`)
    if (actualSnapshot.metrics !== expectedSnapshot.metrics) errors.push('UI metrics JSON differs from engine state')
    if (main.dataset.smokeSwaps !== JSON.stringify(level.smoke.swaps)) errors.push('UI data-smoke-swaps does not match level smoke swaps')
    return {
      id: level.id,
      name: level.title,
      ok: errors.length === 0,
      errors,
      swaps: accepted,
      turn: expected.turn,
      status: expected.status,
    }
  } catch (error) {
    errors.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error))
    return { id: level.id, name: level.title, ok: false, errors, swaps: 0, turn: 0, status: 'error' }
  }
}

const host = document.getElementById('app')
if (!host) throw new Error('Missing #app')
const root = createRoot(host)
const results: UiHarnessResult[] = []
for (const level of REFERENCE_DEBUG_LEVELS) results.push(await runLevel(root, level))
const payload = { ok: results.every(result => result.ok), count: results.length, results }
const resultNode = document.getElementById('result')
if (resultNode) resultNode.textContent = JSON.stringify(payload, null, 2)
document.body.dataset.harnessResult = payload.ok ? 'PASS' : 'FAIL'
