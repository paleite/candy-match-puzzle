import { preloadArt } from '../../src/assets/art-loader'
import { createGame, type Game, size } from '../../src/domain/core'
import { validateCommand } from '../../src/domain/interaction'
import type { PresentationEvent } from '../../src/domain/presentation'
import { type RecordingState, resolveSwapTurn, type TurnRecording } from '../../src/domain/recording'
import { levels } from '../../src/levels/campaign'
import { appearanceKey, mountPixiStage, type SceneSnapshot } from '../../src/presentation/pixi-renderer'
import { buildPresentationPlan, type PlanOperation, type PresentationPlan } from '../../src/presentation/plan'
import type { PresentationRenderer } from '../../src/presentation/player'
import { PresentationPlayer } from '../../src/presentation/player'
import { PRESENTATION_TIMING, type PresentationTiming } from '../../src/presentation/timing'
import { boardLayout, createFixture, flagGrid } from '../../tests/domain/fixtures'
import { fixtures, resolveFixture } from './fixtures'

type CheckResult = Readonly<{ name: string; ok: boolean; errors: readonly string[]; duration?: number; operations?: number; sprites?: number; evidence?: string }>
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
  return { x: index % size * 64 + 32, y: Math.floor(index / size) * 64 + 32 }
}

function scaledTiming(factor: number): PresentationTiming {
  const scaled = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) scaled[key] = PRESENTATION_TIMING[key] * factor
  return Object.freeze(scaled)
}

function zeroTiming(): PresentationTiming {
  return scaledTiming(0)
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds))
}

async function waitUntil(predicate: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    if (predicate()) return
    await sleep(10)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

function planOrder(plan: PresentationPlan): readonly PlanOperation[] {
  return [...plan.operations].sort((first, second) => first.start - second.start || first.eventSequence - second.eventSequence)
}

function replayOperations(plan: PresentationPlan, executedIds?: ReadonlySet<string>): RecordingState {
  const occupants = new Map(plan.initial.occupants.map(occupant => [occupant.id, { id: occupant.id, cell: occupant.cell, appearance: { ...occupant.appearance } }]))
  const layers = {
    jelly: [...plan.initial.layers.jelly],
    frosting: [...plan.initial.layers.frosting],
    chocolate: [...plan.initial.layers.chocolate],
    overlay: [...plan.initial.layers.overlay],
  }
  let hud = { ...plan.initial.hud }
  for (const operation of planOrder(plan)) {
    if (executedIds && !executedIds.has(operation.id)) continue
    switch (operation.kind) {
      case 'swap': {
        if (!operation.event.accepted) break
        const first = occupants.get(operation.event.command.first.id)
        const second = occupants.get(operation.event.command.second.id)
        if (first) first.cell = operation.event.command.second.index
        if (second) second.cell = operation.event.command.first.index
        break
      }
      case 'move': {
        const occupant = occupants.get(operation.occupantId)
        if (occupant) occupant.cell = operation.to
        break
      }
      case 'spawn': {
        const { color, special, licorice, temporary, occupantId, cell } = operation.event
        occupants.set(occupantId, {
          id: occupantId,
          cell,
          appearance: {
            color,
            ...(special ? { special } : {}),
            ...(licorice ? { licorice: true } : {}),
            ...(temporary ? { temporary } : {}),
          },
        })
        break
      }
      case 'creation': {
        const occupant = occupants.get(operation.event.occupantId)
        if (occupant) {
          occupant.cell = operation.event.anchor
          occupant.appearance = { color: operation.event.color, special: operation.event.special }
        }
        break
      }
      case 'conversion': {
        const occupant = occupants.get(operation.event.occupantId)
        if (occupant) occupant.appearance = { ...occupant.appearance, color: operation.event.color, special: operation.event.special }
        break
      }
      case 'clear': {
        occupants.delete(operation.event.occupantId)
        break
      }
      case 'layer': {
        layers.jelly[operation.event.index] = operation.event.jelly
        layers.frosting[operation.event.index] = operation.event.frosting
        layers.chocolate[operation.event.index] = operation.event.chocolate
        layers.overlay[operation.event.index] = operation.event.overlay
        break
      }
      case 'hud': {
        hud = {
          score: operation.event.score,
          moves: operation.event.moves,
          remaining: operation.event.remaining,
          status: operation.event.status,
        }
        break
      }
      case 'effect':
      case 'sugarCrush':
        break
    }
  }
  return canonical({ occupants: [...occupants.values()], layers, hud })
}

function verifyStableScene(expectedInput: RecordingState, snapshot: SceneSnapshot, game: Game): readonly string[] {
  const errors: string[] = []
  const expected = canonical(expectedInput)
  if (!sameState(snapshot.state, expected)) errors.push('renderer state differs from expected state')
  if (snapshot.effectContainers !== 0) errors.push(`effect containers remain: ${snapshot.effectContainers}`)
  if (snapshot.crushChildren !== 0) errors.push(`crush containers remain: ${snapshot.crushChildren}`)
  if (snapshot.busyOccupants.length !== 0) errors.push(`busy occupants remain: ${snapshot.busyOccupants.join(',')}`)
  if (snapshot.activeHandles !== 0) errors.push(`active handles remain: ${snapshot.activeHandles}`)
  if (snapshot.boardChildren !== expected.occupants.length) errors.push(`board children ${snapshot.boardChildren} != ${expected.occupants.length}`)
  if (snapshot.sprites.length !== expected.occupants.length) errors.push(`sprite count ${snapshot.sprites.length} != ${expected.occupants.length}`)
  const sprites = new Map<number, SceneSnapshot['sprites'][number]>()
  for (const sprite of snapshot.sprites) {
    if (sprites.has(sprite.occupantId)) errors.push(`duplicate sprite ${sprite.occupantId}`)
    sprites.set(sprite.occupantId, sprite)
    if (sprite.layer !== 'board') errors.push(`sprite ${sprite.occupantId} in ${sprite.layer} layer`)
    if (Math.abs(sprite.scaleX - 1) > 0.01 || Math.abs(sprite.scaleY - 1) > 0.01) errors.push(`sprite ${sprite.occupantId} scale ${sprite.scaleX},${sprite.scaleY}`)
  }
  for (const occupant of expected.occupants) {
    const sprite = sprites.get(occupant.id)
    if (!sprite) {
      errors.push(`missing sprite ${occupant.id}`)
      continue
    }
    if (sprite.cell !== occupant.cell) errors.push(`sprite ${occupant.id} cell ${sprite.cell} != ${occupant.cell}`)
    if (!sprite.visible) errors.push(`sprite ${occupant.id} hidden`)
    if (sprite.alpha < 0.99) errors.push(`sprite ${occupant.id} alpha ${sprite.alpha}`)
    if (sprite.appearanceKey !== appearanceKey(occupant.appearance)) errors.push(`sprite ${occupant.id} appearance ${sprite.appearanceKey}`)
    const point = center(occupant.cell)
    if (Math.hypot(sprite.x - point.x, sprite.y - point.y) > 0.5) errors.push(`sprite ${occupant.id} off center (${sprite.x},${sprite.y})`)
  }
  for (const id of sprites.keys()) {
    if (!expected.occupants.some(occupant => occupant.id === id)) errors.push(`orphaned sprite ${id}`)
  }
  const entrances = new Set<number>()
  const exits = new Set<number>()
  for (const edge of game.level.topology.edges) {
    if (edge.kind !== 'portal') continue
    entrances.add(edge.source)
    exits.add(edge.destination)
  }
  for (let index = 0; index < size * size; index++) {
    const cell = snapshot.cellLayers[index]
    if (!cell) {
      errors.push(`missing cell layer state ${index}`)
      continue
    }
    const playable = game.level.topology.playable[index] === true
    if (!playable) {
      if (cell.playable || cell.marker !== 'none' || cell.jelly !== 0 || cell.frosting !== 0 || cell.chocolate || cell.overlay !== 0 || cell.turtle || cell.selected || cell.targeted || cell.targetColor !== null) {
        errors.push(`unplayable cell ${index} carries layer art`)
      }
      continue
    }
    if (!cell.playable) errors.push(`playable cell ${index} marked unplayable`)
    const marker = entrances.has(index) ? 'portal-entrance' : exits.has(index) ? 'portal-exit' : 'none'
    if (cell.marker !== marker) errors.push(`cell ${index} marker ${cell.marker} != ${marker}`)
    if (cell.jelly !== expected.layers.jelly[index]) errors.push(`jelly mismatch at ${index}`)
    if (cell.frosting !== expected.layers.frosting[index]) errors.push(`frosting mismatch at ${index}`)
    if (cell.chocolate !== expected.layers.chocolate[index]) errors.push(`chocolate mismatch at ${index}`)
    if (cell.overlay !== expected.layers.overlay[index]) errors.push(`overlay mismatch at ${index}`)
    if (cell.turtle !== (game.level.turtles[index] === true)) errors.push(`turtle mismatch at ${index}`)
    if (cell.selected || cell.targeted || cell.targetColor !== null) errors.push(`unexpected selection/target art at ${index}`)
  }
  return errors
}

function verifyFinal(plan: PresentationPlan, snapshot: SceneSnapshot, game: Game): readonly string[] {
  return verifyStableScene(plan.final, snapshot, game)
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

function createStage(game: Game): Promise<Awaited<ReturnType<typeof mountPixiStage>>> {
  const container = document.createElement('div')
  container.style.width = '512px'
  container.style.height = '512px'
  document.getElementById('board')!.replaceChildren(container)
  return mountPixiStage(container, { getGame: () => game, getSelected: () => null })
}

function swapCommand(game: Game, from: number, to: number) {
  const first = game.board[from]
  const second = game.board[to]
  if (!first || !second) throw new Error('Swap requires two occupants')
  const command = { first: { index: from, id: first.id }, second: { index: to, id: second.id } }
  if (!validateCommand(game, new Set(), command, size)) throw new Error(`Illegal swap ${from}->${to}`)
  return command
}

function swapRecording(game: Game, from: number, to: number): Readonly<{ recording: TurnRecording; game: Game }> {
  const resolved = resolveSwapTurn(game, swapCommand(game, from, to))
  return { recording: resolved.recording, game: resolved.game }
}

function fallsAfterCreation(recording: TurnRecording, creationSequence: number, occupantId: number): boolean {
  for (const next of recording.events) {
    if (next.sequence <= creationSequence) continue
    if ((next.kind === 'creation' || next.kind === 'remove') && next.occupantId === occupantId) return false
    if (next.kind === 'move' && next.reason === 'transport' && next.occupantId === occupantId) return true
  }
  return false
}

async function runFinal(name: SceneName, finalTiming: PresentationTiming): Promise<CheckResult> {
  const fixture = fixtures.get(name)
  if (!fixture) return { name, ok: false, errors: [`missing fixture ${name}`] }
  const stage = await createStage(fixture.game)
  try {
    const recording = resolveFixture(name)
    const plan = buildPresentationPlan(recording, finalTiming)
    const started = performance.now()
    await play(plan, stage.renderer)
    const elapsed = (performance.now() - started) / 1000
    const snapshot = stage.inspect()
    const errors = [...verifyFinal(plan, snapshot, fixture.game)]
    if (Math.abs(elapsed - plan.duration) > 2.5) errors.push(`wall duration ${elapsed.toFixed(2)}s far from plan ${plan.duration.toFixed(2)}s`)
    return { name, ok: errors.length === 0, errors, duration: plan.duration, operations: plan.operations.length, sprites: snapshot.sprites.length }
  } finally {
    stage.dispose()
  }
}

async function runBlockers(finalTiming: PresentationTiming): Promise<CheckResult> {
  const fixture = createFixture({
    layout: boardLayout({
      '3,1': 'P',
      '3,2': 'P:h',
      '3,3': 'G',
      '2,3': 'P',
      '5,5': 'G:overlay2:frosting1',
      '6,6': 'R:l:jelly2',
      '6,7': 'B:chocolate',
    }),
    level: { turtles: flagGrid(['00000000', '00000000', '00000000', '00000000', '00000000', '00000100', '00000000', '00000000']) },
    seed: 43,
  })
  const stage = await createStage(fixture.game)
  try {
    const resolved = swapRecording(fixture.game, fixture.index(3, 3), fixture.index(2, 3))
    const plan = buildPresentationPlan(resolved.recording, finalTiming)
    await play(plan, stage.renderer)
    const snapshot = stage.inspect()
    const errors = [...verifyFinal(plan, snapshot, fixture.game)]
    const blocker = snapshot.state.occupants.find(occupant => occupant.cell === fixture.index(6, 6))
    if (!blocker) errors.push('blocker occupant missing from final state')
    else if (!blocker.appearance.licorice) errors.push('blocker occupant lost licorice appearance')
    if (!plan.final.occupants.some(occupant => occupant.appearance.licorice)) errors.push('plan final lost licorice appearance')
    return { name: 'blockers', ok: errors.length === 0, errors, duration: plan.duration, operations: plan.operations.length, sprites: snapshot.sprites.length }
  } finally {
    stage.dispose()
  }
}

async function runHorizontalIntermediate(scale: number): Promise<CheckResult> {
  const fixture = fixtures.get('horizontal')
  if (!fixture) return { name: 'horizontal-intermediate', ok: false, errors: ['missing fixture'] }
  const stage = await createStage(fixture.game)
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
          if (snapshot.busyOccupants.includes(earlyMove.occupantId)) errors.push('early mover still busy after arrival')
        }
        if (!lateSprite) errors.push('far clear sprite removed before its local clear started')
        else if (!lateSprite.visible) errors.push('far clear sprite hidden before its local clear started')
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

function creationMovedBefore(recording: TurnRecording, creationSequence: number, occupantId: number): boolean {
  if (creationSequence < 0 || occupantId < 0) return false
  return recording.events.some(event => {
    if (event.sequence >= creationSequence) return false
    if (event.kind === 'swap' && event.accepted) {
      return event.command.first.id === occupantId || event.command.second.id === occupantId
    }
    return event.kind === 'move' && event.occupantId === occupantId
  })
}

async function runLevel1Reveal(from: 3 | 4, to: 11 | 12): Promise<CheckResult> {
  const name = `level1-${from}-${to}`
  const game = createGame(1, levels[0])
  const stage = await createStage(game)
  const errors: string[] = []
  const evidence: string[] = []
  try {
    const resolved = swapRecording(game, from, to)
    const recording = resolved.recording
    const plan = buildPresentationPlan(recording, PRESENTATION_TIMING)
    const creations = recording.events.flatMap(event => {
      if (event.kind !== 'creation') return []
      const operation = plan.operations.find(candidate => candidate.eventId === event.id)
      if (!operation) throw new Error(`missing creation operation for ${event.id}`)
      return [{ event, operation, falls: fallsAfterCreation(recording, event.sequence, event.occupantId) }]
    })
    const falling = creations.filter(entry => entry.falls)
    const stationary = creations.filter(entry => !entry.falls)
    for (const entry of creations) {
      const expectedReveal = entry.falls ? 0 : PRESENTATION_TIMING.specialCreationSeconds
      if (entry.operation.milestones.reveal !== expectedReveal) {
        errors.push(`creation ${entry.event.id} reveal ${entry.operation.milestones.reveal} != ${expectedReveal}`)
      }
    }
    const stationaryWrapped = stationary.find(entry => entry.event.special === 'wrapped')
    if (!stationaryWrapped) errors.push('missing stationary wrapped creation')
    if (from === 3) {
      if (falling.length !== 1 || falling[0]?.event.special !== 'vertical') errors.push('expected exactly one falling striped creation')
      if (stationary.length !== 1) errors.push('expected exactly one stationary wrapped creation')
    } else {
      if (falling.length !== 0) errors.push('wrapped creation with prior movement was classified as falling')
      if (creationMovedBefore(recording, stationaryWrapped?.event.sequence ?? -1, stationaryWrapped?.event.occupantId ?? -1) !== true) errors.push('expected a prior movement for the wrapped creation occupant')
      if (stationaryWrapped?.event.anchor !== 12) errors.push('expected wrapped creation anchored at cell 12')
    }
    const fallingEntry = falling[0]
    const wrappedEntry = stationaryWrapped
    const started = performance.now()
    const player = new PresentationPlayer(stage.renderer)
    player.play(plan)
    const waitState = async (predicate: (snapshot: SceneSnapshot) => boolean, timeout: number, stateLabel: string): Promise<Readonly<{ snapshot: SceneSnapshot; at: number }>> => {
      await waitUntil(() => predicate(stage.inspect()), timeout, stateLabel)
      const at = (performance.now() - started) / 1000
      evidence.push(`${stateLabel}@${at.toFixed(3)}s`)
      return { snapshot: stage.inspect(), at }
    }
    if (fallingEntry) {
      const created = await waitState(snapshot => {
        const occupant = snapshot.state.occupants.find(candidate => candidate.id === fallingEntry.event.occupantId)
        return occupant?.appearance.special === fallingEntry.event.special && occupant.appearance.color === fallingEntry.event.color
      }, 2500, `falling-${fallingEntry.event.special}`)
      if (!player.isPlaying()) errors.push('falling creation observed only after playback ended')
      const sprite = created.snapshot.sprites.find(candidate => candidate.occupantId === fallingEntry.event.occupantId)
      if (!sprite) errors.push('falling creation sprite missing at reveal')
      else if (!sprite.visible) errors.push('falling creation sprite not visible at reveal')
      const occupant = created.snapshot.state.occupants.find(candidate => candidate.id === fallingEntry.event.occupantId)
      if (!occupant || occupant.appearance.special !== fallingEntry.event.special) errors.push('falling creation appearance not live at reveal')
      else if (sprite && sprite.appearanceKey !== appearanceKey(occupant.appearance)) errors.push('falling creation sprite appearance mismatch at reveal')
    }
    if (wrappedEntry) {
      const wrappedId = wrappedEntry.event.occupantId
      const reveal = wrappedEntry.operation.milestones.reveal ?? 0
      const created = await waitState(snapshot => {
        const occupant = snapshot.state.occupants.find(candidate => candidate.id === wrappedId)
        return occupant?.appearance.special === 'wrapped' && occupant.appearance.color === wrappedEntry.event.color
      }, 3000, 'stationary-wrapped-staged')
      const stagedSprite = created.snapshot.sprites.find(candidate => candidate.occupantId === wrappedId)
      if (!stagedSprite) errors.push('wrapped creation sprite missing during reveal delay')
      else if (stagedSprite.visible) errors.push('stationary wrapped creation revealed before its delay')
      const stagedOccupant = created.snapshot.state.occupants.find(candidate => candidate.id === wrappedId)
      if (!stagedOccupant || stagedOccupant.appearance.special !== 'wrapped' || stagedOccupant.appearance.color !== wrappedEntry.event.color) errors.push('wrapped creation appearance not staged during delay')
      await sleep(Math.min(140, Math.max(60, reveal * 400)))
      const hidden = stage.inspect()
      evidence.push(`wrapped-hidden-${((performance.now() - started) / 1000 - created.at).toFixed(3)}s-after-stage`)
      const hiddenSprite = hidden.sprites.find(candidate => candidate.occupantId === wrappedId)
      if (!hiddenSprite) errors.push('wrapped creation sprite missing during reveal delay')
      else if (hiddenSprite.visible) errors.push('stationary wrapped creation revealed too early')
      const visible = await waitState(snapshot => snapshot.sprites.find(candidate => candidate.occupantId === wrappedId)?.visible === true, 2500, 'stationary-wrapped-visible')
      evidence.push(`wrapped-reveal-delay-${(visible.at - created.at).toFixed(3)}s`)
      if (visible.at - created.at < reveal * 0.5) errors.push(`stationary wrapped creation revealed after only ${(visible.at - created.at).toFixed(3)}s`)
      const revealedSprite = visible.snapshot.sprites.find(candidate => candidate.occupantId === wrappedId)
      const revealedOccupant = visible.snapshot.state.occupants.find(candidate => candidate.id === wrappedId)
      if (!revealedSprite) errors.push('wrapped creation sprite missing after reveal')
      else if (!revealedSprite.visible) errors.push('stationary wrapped creation still hidden after reveal delay')
      else if (revealedOccupant && revealedSprite.appearanceKey !== appearanceKey(revealedOccupant.appearance)) errors.push('wrapped creation appearance mismatch after reveal')
    }
    await waitUntil(() => !player.isPlaying() && player.completions() >= 1, Math.max(2000, plan.duration * 1000 + 3000), `${name} completion`)
    await sleep(30)
    const snapshot = stage.inspect()
    errors.push(...verifyFinal(plan, snapshot, game))
    return { name, ok: errors.length === 0, errors, duration: plan.duration, operations: plan.operations.length, sprites: snapshot.sprites.length, evidence: evidence.join(' ') }
  } finally {
    stage.dispose()
  }
}

async function runPauseResume(): Promise<CheckResult> {
  const game = createGame(1, levels[0])
  const stage = await createStage(game)
  const errors: string[] = []
  const evidence: string[] = []
  try {
    const resolved = swapRecording(game, 3, 11)
    const plan = buildPresentationPlan(resolved.recording, PRESENTATION_TIMING)
    const creation = resolved.recording.events.find((event): event is Extract<PresentationEvent, { kind: 'creation' }> => event.kind === 'creation' && event.special === 'wrapped')
    const creationOp = creation ? plan.operations.find(operation => operation.eventId === creation.id) : undefined
    if (!creation || !creationOp) return { name: 'pause-resume', ok: false, errors: ['missing wrapped creation'] }
    if (creationOp.milestones.reveal === 0) return { name: 'pause-resume', ok: false, errors: ['wrapped creation unexpectedly falls'] }
    const started = performance.now()
    const player = new PresentationPlayer(stage.renderer)
    player.play(plan)
    await waitUntil(() => {
      const occupant = stage.inspect().state.occupants.find(candidate => candidate.id === creation.occupantId)
      return occupant?.appearance.special === 'wrapped'
    }, 3000, 'wrapped creation staging before pause')
    const before = stage.inspect()
    const targetBefore = before.sprites.find(sprite => sprite.occupantId === creation.occupantId)
    if (!targetBefore) errors.push('wrapped creation sprite missing before pause')
    else if (targetBefore.visible) errors.push('wrapped creation visible before pause')
    player.pause()
    evidence.push(`pause@${((performance.now() - started) / 1000).toFixed(3)}s`)
    await sleep(420)
    const paused = stage.inspect()
    if (!player.isPaused()) errors.push('player not paused')
    if (player.completions() !== 0) errors.push('paused plan completed')
    if (JSON.stringify(paused) !== JSON.stringify(before)) errors.push('scene changed while paused')
    const targetPaused = paused.sprites.find(sprite => sprite.occupantId === creation.occupantId)
    if (!targetPaused) errors.push('wrapped creation sprite missing while paused')
    else if (targetPaused.visible) errors.push('wrapped creation revealed while paused')
    evidence.push(`paused-still-hidden@${((performance.now() - started) / 1000).toFixed(3)}s`)
    player.resume()
    await waitUntil(() => stage.inspect().sprites.find(sprite => sprite.occupantId === creation.occupantId)?.visible === true, 1500, 'wrapped creation reveal after resume')
    evidence.push(`resumed-visible@${((performance.now() - started) / 1000).toFixed(3)}s`)
    await waitUntil(() => !player.isPlaying() && player.completions() >= 1, Math.max(2000, plan.duration * 1000 + 3000), 'pause-resume completion')
    await sleep(30)
    const finalSnapshot = stage.inspect()
    errors.push(...verifyFinal(plan, finalSnapshot, game))
    return { name: 'pause-resume', ok: errors.length === 0, errors, duration: plan.duration, operations: plan.operations.length, evidence: evidence.join(' ') }
  } finally {
    stage.dispose()
  }
}

async function runCancelReplace(): Promise<CheckResult> {
  const game = createFixture({ layout: boardLayout(), seed: 59 }).game
  const stage = await createStage(game)
  const errors: string[] = []
  const evidence: string[] = []
  try {
    const planA = buildPresentationPlan(resolveFixture('wrapped12345'), scaledTiming(0.5))
    const planB = buildPresentationPlan(resolveFixture('horizontal'), scaledTiming(0.5))
    const planC = buildPresentationPlan(resolveFixture('bombStripe'), scaledTiming(0.5))
    const planD = buildPresentationPlan(resolveFixture('vertical'), scaledTiming(0.5))
    const player = new PresentationPlayer(stage.renderer)
    const generationA = player.play(planA)
    await sleep(planA.duration * 1000 * 0.35)
    const executedA = player.executed().filter(entry => entry.generation === generationA).map(entry => entry.operationId)
    if (executedA.length === 0 || executedA.length >= planA.operations.length) errors.push('cancel scenario did not interrupt partial playback')
    const activeAtCancel = stage.inspect()
    if (activeAtCancel.activeHandles === 0 && activeAtCancel.busyOccupants.length === 0 && activeAtCancel.effectContainers === 0) {
      errors.push('cancel scenario had no active animation to interrupt')
    }
    player.cancel()
    evidence.push(`cancel-after-${executedA.length}/${planA.operations.length}`)
    await sleep(150)
    const canceled = stage.inspect()
    const expected = replayOperations(planA, new Set(executedA))
    errors.push(...verifyStableScene(expected, canceled, game).map(error => `canceled: ${error}`))
    const executedCount = player.executed().length
    const canceledSnapshot = JSON.stringify(canceled)
    await sleep(250)
    if (player.executed().length !== executedCount) errors.push('canceled player executed further operations')
    if (player.completions() !== 0) errors.push('canceled plan reported completion')
    if (JSON.stringify(stage.inspect()) !== canceledSnapshot) errors.push('scene continued changing after cancel')
    player.play(planB)
    await waitUntil(() => !player.isPlaying() && player.completions() >= 1, Math.max(2000, planB.duration * 1000 + 3000), 'replace completion')
    await sleep(30)
    errors.push(...verifyFinal(planB, stage.inspect(), game).map(error => `replace: ${error}`))
    const generationC = player.play(planC)
    await sleep(planC.duration * 1000 * 0.2)
    player.play(planD)
    await waitUntil(() => player.currentGeneration() > generationC && !player.isPlaying() && player.completions() >= 2, Math.max(2000, planD.duration * 1000 + 3000), 'rapid replace completion')
    await sleep(30)
    errors.push(...verifyFinal(planD, stage.inspect(), game).map(error => `rapid-replace: ${error}`))
    evidence.push(`executed=${player.executed().length} completions=${player.completions()}`)
    return { name: 'cancel-replace', ok: errors.length === 0, errors, operations: planA.operations.length + planB.operations.length + planC.operations.length + planD.operations.length, evidence: evidence.join(' ') }
  } finally {
    stage.dispose()
  }
}

async function runRestartRapidNavigation(): Promise<CheckResult> {
  const errors: string[] = []
  const evidence: string[] = []
  const windowErrors: string[] = []
  const onError = (event: ErrorEvent): void => { windowErrors.push(event.message) }
  const onRejection = (event: PromiseRejectionEvent): void => { windowErrors.push(String(event.reason)) }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  const horizontal = fixtures.get('horizontal')!
  const wrapped = fixtures.get('wrapped12345')!
  try {
    const planA = buildPresentationPlan(resolveFixture('horizontal'), scaledTiming(0.5))
    const stage = await createStage(horizontal.game)
    const disposedCanvas = stage.app.canvas
    const player = new PresentationPlayer(stage.renderer)
    player.play(planA)
    await sleep(planA.duration * 1000 * 0.35)
    const activeAtDispose = stage.inspect()
    if (activeAtDispose.activeHandles === 0 && activeAtDispose.busyOccupants.length === 0 && activeAtDispose.effectContainers === 0) {
      errors.push('dispose scenario had no active animation to interrupt')
    }
    player.dispose()
    stage.dispose()
    await sleep(180)
    const disposed = stage.inspect()
    if (disposed.sprites.length !== 0 || disposed.boardChildren !== 0 || disposed.crushChildren !== 0 || disposed.effectContainers !== 0 || disposed.busyOccupants.length !== 0 || disposed.activeHandles !== 0) {
      errors.push(`disposed stage retains display state: sprites=${disposed.sprites.length} board=${disposed.boardChildren} crush=${disposed.crushChildren} effects=${disposed.effectContainers} handles=${disposed.activeHandles}`)
    }
    if (disposedCanvas.isConnected) errors.push('disposed stage canvas still connected')
    evidence.push('disposed-clean')
    const names = ['horizontal', 'bombStripe', 'wrapped12345'] as const
    for (const [index, name] of names.entries()) {
      const fixture = fixtures.get(name)!
      const plan = buildPresentationPlan(resolveFixture(name), scaledTiming(0.5))
      const rapidStage = await createStage(fixture.game)
      const rapidPlayer = new PresentationPlayer(rapidStage.renderer)
      rapidPlayer.play(plan)
      await sleep(20 + index * 15)
      rapidPlayer.dispose()
      rapidStage.dispose()
      await sleep(25)
    }
    evidence.push('rapid-navigation-3')
    const finalPlan = buildPresentationPlan(resolveFixture('wrapped12345'), scaledTiming(0.5))
    const finalStage = await createStage(wrapped.game)
    try {
      await play(finalPlan, finalStage.renderer)
      await sleep(30)
      errors.push(...verifyFinal(finalPlan, finalStage.inspect(), wrapped.game))
    } finally {
      finalStage.dispose()
    }
    await sleep(120)
    if (windowErrors.length) errors.push(`window errors: ${windowErrors.join(' | ')}`)
    return { name: 'restart-rapid-navigation', ok: errors.length === 0, errors, operations: finalPlan.operations.length, evidence: evidence.join(' ') }
  } finally {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}

async function runZeroTiming(): Promise<CheckResult> {
  const fixture = fixtures.get('wrapped12345')
  if (!fixture) return { name: 'zero-timing', ok: false, errors: ['missing wrapped fixture'] }
  const stage = await createStage(fixture.game)
  try {
    const plan = buildPresentationPlan(resolveFixture('wrapped12345'), zeroTiming())
    const player = new PresentationPlayer(stage.renderer)
    player.play(plan)
    await waitUntil(() => player.completions() >= 1 && !player.isPlaying(), 2000, 'zero timing completion')
    await sleep(30)
    const snapshot = stage.inspect()
    const errors = [...verifyFinal(plan, snapshot, fixture.game)]
    if (plan.duration !== 0) errors.push(`zero timing plan duration ${plan.duration}`)
    return { name: 'zero-timing', ok: errors.length === 0, errors, duration: plan.duration, operations: plan.operations.length, sprites: snapshot.sprites.length }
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
  const extraChecks: readonly (readonly [string, () => Promise<CheckResult>])[] = [
    ['blockers', () => runBlockers(finalTiming)],
    ['horizontal-intermediate', () => runHorizontalIntermediate(fast ? 6 : 8)],
    ['level1-3-11', () => runLevel1Reveal(3, 11)],
    ['level1-4-12', () => runLevel1Reveal(4, 12)],
    ['pause-resume', () => runPauseResume()],
    ['cancel-replace', () => runCancelReplace()],
    ['restart-rapid-navigation', () => runRestartRapidNavigation()],
    ['zero-timing', () => runZeroTiming()],
  ]
  for (const [name, check] of extraChecks) {
    try {
      results.push(await check())
    } catch (error) {
      results.push({ name, ok: false, errors: [String(error)] })
    }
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
