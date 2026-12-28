import { preloadArt } from '../../src/assets/art-loader'
import type { RecordingState } from '../../src/domain/recording'
import { appearanceKey, mountPixiStage, type SceneSnapshot } from '../../src/presentation/pixi-renderer'
import { buildPresentationPlan, type PlanOperation, type PresentationPlan } from '../../src/presentation/plan'
import type { PresentationRenderer } from '../../src/presentation/player'
import { PresentationPlayer } from '../../src/presentation/player'
import { PRESENTATION_TIMING, type PresentationTiming } from '../../src/presentation/timing'
import { fixtures, resolveFixture } from './fixtures'

type CheckResult = Readonly<{ name: string; ok: boolean; errors: readonly string[]; duration?: number; operations?: number; sprites?: number }>
type SceneName = 'horizontal' | 'bombStripe' | 'wrapped12345' | 'fish' | 'shuffle'

function canonical(state: RecordingState): RecordingState {
  return {
    occupants: state.occupants.map(occupant => ({ id: occupant.id, cell: occupant.cell, appearance: { ...occupant.appearance } })).sort((first, second) => first.id - second.id),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function sameState(first: RecordingState, second: RecordingState): boolean {
  return JSON.stringify(canonical(first)) === JSON.stringify(canonical(second))
}

function center(index: number): Readonly<{ x: number; y: number }> {
  return { x: index % 8 * 64 + 32, y: Math.floor(index / 8) * 64 + 32 }
}

function scaledTiming(factor: number): PresentationTiming {
  const scaled = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) scaled[key] = PRESENTATION_TIMING[key] * factor
  return Object.freeze(scaled)
}

async function play(plan: PresentationPlan, renderer: PresentationRenderer): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let timer = 0
    const player = new PresentationPlayer(renderer, {
      onComplete: () => {
        window.clearTimeout(timer)
        resolve()
      },
    })
    timer = window.setTimeout(() => reject(new Error(`Presentation timed out for plan duration ${plan.duration}`)), Math.max(10_000, plan.duration * 1000 + 8_000))
    try {
      player.play(plan)
    } catch (error) {
      window.clearTimeout(timer)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

function verifyFinal(name: SceneName, plan: PresentationPlan, snapshot: SceneSnapshot): readonly string[] {
  const errors: string[] = []
  const expected = canonical(plan.final)
  if (!sameState(snapshot.state, expected)) errors.push('renderer state differs from plan final state')
  if (snapshot.effectContainers !== 0) errors.push(`effect containers remain: ${snapshot.effectContainers}`)
  if (snapshot.crushChildren !== 0) errors.push(`crush containers remain: ${snapshot.crushChildren}`)
  if (snapshot.sprites.length !== expected.occupants.length) errors.push(`sprite count ${snapshot.sprites.length} != ${expected.occupants.length}`)
  const sprites = new Map(snapshot.sprites.map(sprite => [sprite.occupantId, sprite]))
  for (const occupant of expected.occupants) {
    const sprite = sprites.get(occupant.id)
    if (!sprite) {
      errors.push(`missing sprite ${occupant.id}`)
      continue
    }
    if (sprite.cell !== occupant.cell) errors.push(`sprite ${occupant.id} cell ${sprite.cell} != ${occupant.cell}`)
    if (!sprite.visible) errors.push(`sprite ${occupant.id} hidden at final state`)
    if (sprite.alpha < 0.99) errors.push(`sprite ${occupant.id} alpha ${sprite.alpha}`)
    if (sprite.appearanceKey !== appearanceKey(occupant.appearance)) errors.push(`sprite ${occupant.id} appearance ${sprite.appearanceKey}`)
    const point = center(occupant.cell)
    if (Math.hypot(sprite.x - point.x, sprite.y - point.y) > 0.5) errors.push(`sprite ${occupant.id} off center (${sprite.x},${sprite.y})`)
  }
  const game = fixtures.get(name)?.game
  if (!game) errors.push(`missing fixture game for ${name}`)
  else {
    const playable = game.level.topology.playable
    for (let index = 0; index < 64; index++) {
      if (!playable[index]) continue
      const cell = snapshot.cellLayers[index]
      if (!cell) {
        errors.push(`missing cell layer state ${index}`)
        continue
      }
      if (cell.jelly !== expected.layers.jelly[index]) errors.push(`jelly mismatch at ${index}`)
      if (cell.frosting !== expected.layers.frosting[index]) errors.push(`frosting mismatch at ${index}`)
      if (cell.chocolate !== expected.layers.chocolate[index]) errors.push(`chocolate mismatch at ${index}`)
      if (cell.overlay !== expected.layers.overlay[index]) errors.push(`overlay mismatch at ${index}`)
    }
  }
  return errors
}

async function runFinal(name: SceneName, finalTiming: PresentationTiming): Promise<CheckResult> {
  const container = document.createElement('div')
  container.style.width = '512px'
  container.style.height = '512px'
  document.getElementById('board')!.replaceChildren(container)
  const fixture = fixtures.get(name)
  if (!fixture) return { name, ok: false, errors: [`missing fixture ${name}`] }
  const stage = await mountPixiStage(container, { getGame: () => fixture.game, getSelected: () => null })
  try {
    const recording = resolveFixture(name)
    const plan = buildPresentationPlan(recording, finalTiming)
    const started = performance.now()
    await play(plan, stage.renderer)
    const elapsed = (performance.now() - started) / 1000
    const snapshot = stage.inspect()
    const errors = [...verifyFinal(name, plan, snapshot)]
    if (Math.abs(elapsed - plan.duration) > 2.5) errors.push(`wall duration ${elapsed.toFixed(2)}s far from plan ${plan.duration.toFixed(2)}s`)
    return { name, ok: errors.length === 0, errors, duration: plan.duration, operations: plan.operations.length, sprites: snapshot.sprites.length }
  } finally {
    stage.dispose()
  }
}

async function runHorizontalIntermediate(scale: number): Promise<CheckResult> {
  const container = document.createElement('div')
  container.style.width = '512px'
  container.style.height = '512px'
  document.getElementById('board')!.replaceChildren(container)
  const fixture = fixtures.get('horizontal')
  if (!fixture) return { name: 'horizontal-intermediate', ok: false, errors: ['missing fixture'] }
  const stage = await mountPixiStage(container, { getGame: () => fixture.game, getSelected: () => null })
  try {
    const recording = resolveFixture('horizontal')
    const plan = buildPresentationPlan(recording, scaledTiming(scale))
    const damage = recording.events.find(event => event.kind === 'damage' && event.cause?.special === 'horizontal')
    if (!damage || damage.kind !== 'damage') return { name: 'horizontal-intermediate', ok: false, errors: ['missing horizontal damage'] }
    const clears = plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'clear' }> => operation.kind === 'clear' && damage.cells.includes(operation.cell))
    const latest = clears.reduce((first, second) => (first.start + first.duration) >= (second.start + second.duration) ? first : second)
    const moves = plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'move' }> => operation.kind === 'move' && operation.reason === 'transport')
    const earlyMove = moves.find(operation => {
      const clear = clears.find(candidate => candidate.cell === operation.to)
      return !!clear && operation.start >= clear.start + clear.duration - 1e-8 && operation.start + operation.duration < latest.start - 1e-8
    })
    if (!earlyMove) return { name: 'horizontal-intermediate', ok: false, errors: ['no local early move before far clear'] }
    const samplePlanTime = earlyMove.start + earlyMove.duration + Math.min(0.08, (latest.start - (earlyMove.start + earlyMove.duration)) * 0.4)
    const errors: string[] = []
    const finished = new Promise<void>((resolve, reject) => {
      let timer = 0
      const player = new PresentationPlayer(stage.renderer, {
        onComplete: () => {
          window.clearTimeout(timer)
          resolve()
        },
      })
      timer = window.setTimeout(() => reject(new Error('intermediate plan timed out')), plan.duration * 1000 + 10_000)
      player.play(plan)
      window.setTimeout(() => {
        const snapshot = stage.inspect()
        const earlySprite = snapshot.sprites.find(sprite => sprite.occupantId === earlyMove.occupantId)
        const lateSprite = snapshot.sprites.find(sprite => sprite.occupantId === latest.occupantId)
        if (!earlySprite) errors.push('early mover sprite disappeared')
        else {
          const point = center(earlyMove.to)
          if (earlySprite.cell !== earlyMove.to) errors.push(`early mover cell ${earlySprite.cell} != ${earlyMove.to}`)
          if (!earlySprite.visible) errors.push('early mover hidden after fall')
          if (Math.hypot(earlySprite.x - point.x, earlySprite.y - point.y) > 1) errors.push(`early mover not at destination: ${earlySprite.x},${earlySprite.y} vs ${point.x},${point.y}`)
        }
        if (!lateSprite) errors.push('far clear sprite removed before its local clear started')
        if (!snapshot.state.occupants.some(occupant => occupant.id === latest.occupantId)) errors.push('far occupant missing from intermediate state')
        if (snapshot.state.occupants.some(occupant => occupant.id === latest.occupantId && occupant.cell !== latest.cell)) errors.push('far occupant moved prematurely')
      }, samplePlanTime * 1000)
    })
    await finished
    return { name: 'horizontal-intermediate', ok: errors.length === 0, errors, duration: samplePlanTime, operations: plan.operations.length }
  } finally {
    stage.dispose()
  }
}

async function runAll(): Promise<Readonly<{ ok: boolean; results: readonly CheckResult[] }>> {
  const fast = new URLSearchParams(location.search).has('fast')
  const finalTiming = fast ? scaledTiming(0.25) : PRESENTATION_TIMING
  const results: CheckResult[] = []
  try {
    await preloadArt()
  } catch {
    /* The renderer falls back to procedural art when artwork is unavailable. */
  }
  const names: readonly SceneName[] = ['horizontal', 'bombStripe', 'wrapped12345', 'fish', 'shuffle']
  for (const name of names) {
    try {
      results.push(await runFinal(name, finalTiming))
    } catch (error) {
      results.push({ name, ok: false, errors: [String(error)] })
    }
  }
  try {
    results.push(await runHorizontalIntermediate(fast ? 6 : 8))
  } catch (error) {
    results.push({ name: 'horizontal-intermediate', ok: false, errors: [String(error)] })
  }
  return { ok: results.every(result => result.ok), results }
}

type HarnessWindow = Window & { __presentationHarness?: Readonly<{ runAll: () => Promise<Readonly<{ ok: boolean; results: readonly CheckResult[] }>> }> }
const harnessWindow: HarnessWindow = window
harnessWindow.__presentationHarness = { runAll }
if (new URLSearchParams(location.search).has('auto')) {
  void runAll().then(result => {
    const element = document.getElementById('result')
    if (element) element.textContent = JSON.stringify(result, null, 2)
    document.body.dataset.harnessResult = result.ok ? 'PASS' : 'FAIL'
    return result.ok
  }).catch(error => {
    const element = document.getElementById('result')
    if (element) element.textContent = JSON.stringify({ ok: false, error: String(error) }, null, 2)
    document.body.dataset.harnessResult = 'ERROR'
    return false
  })
}
