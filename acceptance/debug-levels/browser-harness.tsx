import { createRoot } from 'react-dom/client'

import { preloadArt } from '../../src/assets/art-loader'
import { createGame, type Game } from '../../src/domain/core'
import { type SwapCommand,validateCommand } from '../../src/domain/interaction'
import { GameScreen } from '../../src/GameScreen'
import { levels } from '../../src/levels/campaign'
import { createDebugGame, DEBUG_LEVELS, type DebugLevel } from '../../src/levels/debug'
import { adaptReferenceLevel } from '../../src/levels/reference-adapter'
import type { Level } from '../../src/levels/schema'
import { mountPixiStage } from '../../src/presentation/pixi-renderer'

type Rect = Readonly<{ width: number; height: number; x: number; y: number }>
type MountedResult = Readonly<{
  id: string
  label: string
  ok: boolean
  errors: readonly string[]
  rows: number
  columns: number
  movesBefore: number
  movesAfter: number
  status: string
  turnsStarted: number
  shell: Rect
  canvas: Rect
  canvasPixels: Readonly<{ width: number; height: number }>
  metrics: Readonly<Record<string, number>>
}>
type StageCheck = Readonly<{ id: string; ok: boolean; errors: readonly string[]; featureCells: number; sprites: number; appearanceKeys: readonly string[] }>
type AdapterSample = Readonly<{
  ok: boolean
  errors: readonly string[]
  id: string
  rows: number
  columns: number
  supported: boolean
  approximate: boolean
  featureSummary: Readonly<Record<string, number | boolean | string>>
  mounted: MountedResult | null
}>
type Payload = Readonly<{
  ok: boolean
  count: number
  results: readonly MountedResult[]
  stageChecks: readonly StageCheck[]
  adapterSamples: readonly AdapterSample[]
  baseline: MountedResult | null
}>

const nextFrame = (): Promise<void> => new Promise(resolve => {
  requestAnimationFrame(() => { resolve() })
})
const sleep = (milliseconds: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, milliseconds) })

async function waitFor<T>(probe: () => T | null | undefined, label: string, timeoutMs = 8000): Promise<T> {
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    const value = probe()
    if (value !== null && value !== undefined) return value
    await sleep(16)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

function rectOf(element: Element): Rect {
  const rect = element.getBoundingClientRect()
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

function findSwap(game: Game): SwapCommand | null {
  const { columns, rows } = game.level.topology
  for (let index = 0; index < game.board.length; index++) {
    const first = game.board[index]
    if (!first) continue
    const column = index % columns
    const row = Math.floor(index / columns)
    for (const [dr, dc] of [[0, 1], [1, 0]] as const) {
      const nextRow = row + dr
      const nextColumn = column + dc
      if (nextRow >= rows || nextColumn >= columns) continue
      const secondIndex = nextRow * columns + nextColumn
      const second = game.board[secondIndex]
      if (!second) continue
      const command: SwapCommand = { first: { index, id: first.id }, second: { index: secondIndex, id: second.id } }
      if (validateCommand(game, new Set(), command, columns, rows)) return command
    }
  }
  return null
}

function dispatchPointer(canvas: HTMLCanvasElement, type: string, clientX: number, clientY: number, buttons: number): void {
  canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons,
    view: window,
  }))
}

async function dragSwap(canvas: HTMLCanvasElement, command: SwapCommand, rows: number, columns: number): Promise<void> {
  const rect = canvas.getBoundingClientRect()
  const center = (index: number): readonly [number, number] => {
    const column = index % columns
    const row = Math.floor(index / columns)
    return [
      rect.left + ((column + 0.5) / columns) * rect.width,
      rect.top + ((row + 0.5) / rows) * rect.height,
    ]
  }
  const [fromX, fromY] = center(command.first.index)
  const [toX, toY] = center(command.second.index)
  dispatchPointer(canvas, 'pointerdown', fromX, fromY, 1)
  await nextFrame()
  dispatchPointer(canvas, 'pointermove', toX, toY, 1)
  await nextFrame()
  dispatchPointer(canvas, 'pointerup', toX, toY, 0)
  await nextFrame()
}

function checkFeature(levelId: string, game: Game): string | null {
  const metrics = game.features.metrics
  const feature = game.features
  switch (levelId) {
    case 'debug-light-up':
      return game.status === 'won' ? null : `expected win, status=${game.status}`
    case 'debug-order-mode':
    case 'debug-jelly-order-mode':
      return game.status === 'won' && feature.orders.every(order => order.remaining === 0) ? null : 'order objective incomplete'
    case 'debug-drop-down-mode':
    case 'debug-order-drop-down-mode':
    case 'debug-jelly-drop-down-mode':
    case 'debug-ingredient-drop':
    case 'debug-sprinks-drop':
      return (metrics.ingredientsCollected ?? 0) >= 1 && game.status === 'won' ? null : 'ingredient did not collect/win'
    case 'debug-rainbow-rapids-mode':
    case 'debug-rainbow-rapids-order-mode':
    case 'debug-rainbow-rapids-jelly-mode':
    case 'debug-rainbow-rapids-drop-down-mode':
      return (metrics.rainbowRapidsProgress ?? 0) >= 3 && game.status === 'won' ? null : 'rainbow progress incomplete'
    case 'debug-geometry-9x9':
    case 'debug-geometry-11x9':
    case 'debug-star-thresholds':
    case 'debug-board-shaped-8x8':
      return game.status === 'won' ? null : `expected win, status=${game.status}`
    case 'debug-tilemap-layers':
      return (game.jelly[17] ?? 2) < 2 && game.features.marmalade.length > 0 ? null : 'layered cells did not clear'
    case 'debug-order-lock':
      return feature.orderLocks[0]?.unlocked === true && (metrics.orderLockItems ?? 0) >= 3 ? null : 'order lock did not unlock'
    case 'debug-sugar-chest':
      return feature.sugarChests[0]?.removed === true && (metrics.sugarKeysCollected ?? 0) >= 1 && (metrics.sugarChestsOpened ?? 0) >= 1 ? null : 'sugar chest did not open'
    case 'debug-magic-mixer':
      return (metrics.magicMixerHits ?? 0) >= 1 && (metrics.magicMixersSpawned ?? 0) >= 1 && game.chocolate.some(Boolean) ? null : 'mixer did not chip/spawn'
    case 'debug-color-cannon':
      return (metrics.cannonShots ?? 0) >= 1 && (feature.cannons[0]?.cursor ?? 0) >= 1 ? null : 'cannon did not fire'
    case 'debug-conveyor-gates':
      return (metrics.gatesPassed ?? 0) >= 2 ? null : 'gates did not pass'
    case 'debug-teleporters':
      return (metrics.portalsUsed ?? 0) >= 1 && (feature.portals[0]?.uses ?? 0) >= 1 ? null : 'portal did not transport'
    case 'debug-sour-skulls':
      return (metrics.skullHits ?? 0) >= 1 && feature.skulls[0]?.destroyed === true ? null : 'skull not destroyed'
    case 'debug-candy-cobras':
      return (metrics.cobraHits ?? 0) >= 1 && (metrics.cobrasCompleted ?? 0) >= 1 ? null : 'cobra not completed'
    case 'debug-wonderful-wrappers':
      return (metrics.wrapperRibbons ?? 0) >= 1 && (metrics.wrappersRevealed ?? 0) >= 1 ? null : 'wrapper not revealed'
    case 'debug-multi-frosting':
      return (game.frosting[10] ?? 0) < 5 ? null : 'frosting did not lose a layer'
    case 'debug-licorice-lock':
      return (metrics.licoriceLocksCleared ?? 0) >= 1 && feature.licoriceLocks[10] !== true ? null : 'licorice lock not cleared'
    case 'debug-licorice-squares':
      return (metrics.licoriceSquaresCleared ?? 0) >= 1 && feature.licoriceSquares[10] !== true ? null : 'licorice square not cleared'
    case 'debug-marmalade':
      return (metrics.marmaladeCleared ?? 0) >= 1 && (feature.marmalade[10] ?? 0) === 0 ? null : 'marmalade not cleared'
    case 'debug-cake-bomb':
      return (metrics.cakeBombHits ?? 0) >= 1 && (metrics.cakeBombsCleared ?? 0) >= 1 ? null : 'cake bomb not cleared'
    case 'debug-candy-bombs':
      return (metrics.candyBombsTriggered ?? 0) >= 1 ? null : 'candy bomb did not explode'
    case 'debug-falling-icing':
      return (metrics.fallingIcingHits ?? 0) >= 1 ? null : 'falling icing did not take a hit'
    case 'debug-tile-group-gummy-rope':
    case 'debug-tile-group-heavy-layered':
      return (metrics.tileGroupsCleared ?? 0) >= 1 ? null : 'tile group not cleared'
    case 'debug-tile-group-color-cluster':
      return (metrics.colorClusterPieces ?? 0) >= 2 && (metrics.tileGroupsCleared ?? 0) >= 1 ? null : 'color cluster not cleared'
    case 'debug-tile-group-nest':
      return (metrics.nestsHatched ?? 0) >= 1 ? null : 'nest not hatched'
    case 'debug-lucky-candy':
      return (metrics.luckyCollected ?? 0) >= 1 ? null : 'lucky candy not collected'
    case 'debug-chameleon-candy':
      return (metrics.chameleonCollected ?? 0) >= 1 ? null : 'chameleon candy not collected'
    case 'debug-mystery-candy':
      return (metrics.mysteryBad ?? 0) + (metrics.mysteryCollected ?? 0) >= 1 ? null : 'mystery candy not resolved'
    case 'debug-time-candy':
      return (metrics.timeCollected ?? 0) >= 1 && (game.timeRemaining ?? 0) > 60 ? null : 'time candy did not add time'
    case 'debug-extra-moves-candy':
      return (metrics.extraMovesCollected ?? 0) >= 1 && game.moves >= 20 ? null : 'extra moves candy did not add moves'
    case 'debug-candy-frog':
      return (metrics.frogFed ?? 0) >= 1 && (metrics.frogDone ?? 0) >= 1 && feature.frog?.done === true ? null : 'frog not completed'
    case 'debug-moonstruck':
      return (metrics.moonstruckTriggered ?? 0) >= 1 && feature.moonstruck?.active === true ? null : 'moonstruck not triggered'
    case 'debug-odus-field':
      return feature.owlMode === true ? null : 'owl mode missing'
    case 'debug-order-items':
    case 'debug-order-blockers':
    case 'debug-order-combos':
      return game.status === 'won' && feature.orders.every(order => order.remaining === 0) ? null : 'order items incomplete'
    default:
      return null
  }
}

const NEW_FEATURE_IDS = new Set([
  'debug-light-up', 'debug-order-mode', 'debug-jelly-order-mode', 'debug-drop-down-mode',
  'debug-order-drop-down-mode', 'debug-jelly-drop-down-mode', 'debug-rainbow-rapids-mode',
  'debug-rainbow-rapids-order-mode', 'debug-rainbow-rapids-jelly-mode', 'debug-rainbow-rapids-drop-down-mode',
  'debug-geometry-9x9', 'debug-geometry-11x9', 'debug-star-thresholds', 'debug-board-shaped-8x8', 'debug-tilemap-layers', 'debug-order-lock',
  'debug-sugar-chest', 'debug-magic-mixer', 'debug-color-cannon', 'debug-conveyor-gates',
  'debug-teleporters', 'debug-sour-skulls', 'debug-candy-cobras', 'debug-wonderful-wrappers',
  'debug-multi-frosting', 'debug-licorice-lock', 'debug-licorice-squares', 'debug-marmalade',
  'debug-cake-bomb', 'debug-candy-bombs', 'debug-falling-icing', 'debug-tile-group-gummy-rope',
  'debug-tile-group-heavy-layered', 'debug-tile-group-color-cluster', 'debug-tile-group-nest',
  'debug-lucky-candy', 'debug-chameleon-candy', 'debug-mystery-candy', 'debug-time-candy',
  'debug-extra-moves-candy', 'debug-candy-frog', 'debug-moonstruck', 'debug-odus-field',
  'debug-ingredient-drop', 'debug-sprinks-drop', 'debug-order-items', 'debug-order-blockers', 'debug-order-combos',
])

function referenceSample(): { readonly tileMap: string[][]; readonly raw: Record<string, unknown> } {
  const tileMap = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => '002'))
  const setCell = (x: number, y: number, tokens: string): void => { tileMap[y]![x] = tokens }
  for (const [x, y] of [[0, 0], [0, 8], [8, 0], [8, 8]] as const) setCell(x, y, '000')
  setCell(1, 1, '003')
  setCell(2, 1, '019')
  setCell(3, 1, '008')
  setCell(1, 2, '025')
  setCell(2, 2, '005026')
  setCell(3, 3, '018')
  setCell(2, 4, '036')
  setCell(4, 0, '062')
  setCell(5, 0, '035')
  setCell(5, 3, '003')
  setCell(4, 4, '012')
  setCell(5, 5, '013')
  setCell(2, 6, '047055')
  setCell(3, 6, '048')
  setCell(3, 8, '010')
  setCell(7, 6, '038')
  setCell(0, 7, '045')
  setCell(1, 7, '044')
  setCell(2, 7, '084')
  setCell(3, 7, '052')
  setCell(4, 7, '050')
  setCell(5, 7, '033')
  setCell(6, 7, '032')
  setCell(7, 8, '017')
  setCell(6, 8, '007')
  return {
    tileMap,
    raw: {
      gameModeName: 'Order',
      moveLimit: 20,
      numberOfColours: 5,
      randomSeed: 12345,
      scoreTargets: [100, 200, 300],
      tileMap,
      _itemsToOrder: [{ item: 1, quantity: 3 }, { item: 2, quantity: 4 }],
      orlocks: [[6, 0, 2, 1, 2, 2]],
      gates: [[[4, 8], [5, 8], [1], [0]]],
      tileGroups: [{ type: 'gummyRope', tiles: [[1, 8], [2, 8]] }],
      ingredients: [6, 1],
      ingredientCollectors: [75],
      evilSpawnerCount: 1,
      evilSpawnerInterval: 3,
      evilSpawnerElements: [9],
      evilSpawnerAmount: 1,
      frogStomachSize: 3,
      pepperCandyExplosionTurns: 4,
    },
  }
}

const STAGE_CHECKS: readonly (readonly [string, 'feature' | `appearance:${string}`])[] = [
  ['debug-tilemap-layers', 'feature'],
  ['debug-order-lock', 'feature'],
  ['debug-sugar-chest', 'feature'],
  ['debug-magic-mixer', 'feature'],
  ['debug-color-cannon', 'feature'],
  ['debug-conveyor-gates', 'feature'],
  ['debug-teleporters', 'feature'],
  ['debug-sour-skulls', 'feature'],
  ['debug-candy-cobras', 'feature'],
  ['debug-wonderful-wrappers', 'feature'],
  ['debug-tile-group-color-cluster', 'feature'],
  ['debug-candy-frog', 'feature'],
  ['debug-moonstruck', 'feature'],
  ['debug-odus-field', 'feature'],
  ['debug-ingredient-drop', 'feature'],
  ['debug-rainbow-rapids-mode', 'feature'],
  ['debug-lucky-candy', 'appearance:lucky'],
  ['debug-chameleon-candy', 'appearance:chameleon'],
  ['debug-mystery-candy', 'appearance:mystery'],
  ['debug-time-candy', 'appearance:time'],
  ['debug-extra-moves-candy', 'appearance:extra-moves'],
  ['debug-order-items', 'appearance:wrapped'],
]

const host = document.getElementById('app')
if (!host) throw new Error('Missing #app')
const root = createRoot(host)

const originalMatchMedia = window.matchMedia.bind(window)
window.matchMedia = (query: string): MediaQueryList => {
  const list = originalMatchMedia(query)
  if (!query.includes('prefers-reduced-motion')) return list
  return {
    media: list.media,
    matches: true,
    onchange: null,
    addEventListener: list.addEventListener.bind(list),
    removeEventListener: list.removeEventListener.bind(list),
    addListener: list.addListener.bind(list),
    removeListener: list.removeListener.bind(list),
    dispatchEvent: list.dispatchEvent.bind(list),
  }
}

const capture: { game: Game | null } = { game: null }
const captureGame = (game: Game): void => { capture.game = game }
const currentGame = (): Game | null => capture.game
const ignoreWin = (): void => {}
const ignoreExit = (): void => {}
const ignoreBooster = (): void => {}

async function evaluateMount(level: Level, initialGame: Game, expectedSwap: SwapCommand | null, label: string): Promise<MountedResult> {
  const errors: string[] = []
  capture.game = null
  root.render(
    <GameScreen
      key={`${level.id}:${performance.now()}`}
      level={level}
      initialGame={initialGame}
      onWin={ignoreWin}
      onExit={ignoreExit}
      onBoosterUsed={ignoreBooster}
      onGameChange={captureGame}
    />,
  )
  const main = await waitFor(() => document.querySelector<HTMLElement>(`main.game-screen[data-level-id="${level.id}"]`), `main ${level.id}`)
  const canvas = await waitFor(() => main.querySelector<HTMLCanvasElement>('.board-shell canvas'), `canvas ${level.id}`)
  await nextFrame()
  await nextFrame()
  const shellElement = main.querySelector<HTMLElement>('.board-shell')
  if (!shellElement) throw new Error(`missing board shell for ${level.id}`)
  const shell = rectOf(shellElement)
  const canvasRect = rectOf(canvas)
  const canvasPixels = { width: canvas.width, height: canvas.height }
  const rows = level.topology.rows
  const columns = level.topology.columns
  const before = currentGame() ?? initialGame
  if (Math.abs((shell.width / shell.height) - (columns / rows)) > 0.02) errors.push(`shell aspect ${shell.width}x${shell.height} != ${columns}x${rows}`)
  if (Math.abs((canvasRect.width / canvasRect.height) - (columns / rows)) > 0.02) errors.push(`canvas aspect ${canvasRect.width}x${canvasRect.height} != ${columns}x${rows}`)
  if (Math.abs(canvasPixels.width / canvasPixels.height - columns / rows) > 0.02) errors.push(`canvas pixels aspect ${canvasPixels.width}x${canvasPixels.height} != ${columns}x${rows}`)
  const boardHost = canvas.parentElement
  if (!boardHost || boardHost.textContent.trim() !== '') errors.push('board host contains DOM text badges')
  if (boardHost && boardHost.querySelectorAll('canvas').length !== 1) errors.push('board host must contain exactly one Pixi canvas')
  const hud = main.querySelector<HTMLElement>('.hud')
  if (!hud || !hud.querySelector('.hud-objective')) errors.push('HUD objectives missing')
  if (level.features?.timeLimit !== undefined && !hud?.querySelector('.hud-time')) errors.push('HUD time badge missing')
  const command = expectedSwap ?? findSwap(before)
  if (!command) {
    errors.push('no legal swap found')
  } else {
    const valid = validateCommand(before, new Set(), command, columns, rows)
    if (!valid) errors.push(`smoke swap invalid ${command.first.index}->${command.second.index}`)
    else {
      await dragSwap(canvas, command, rows, columns)
      const after = await waitFor(() => {
        const current = currentGame()
        if (!current) return null
        if (current !== before) return current
        if (current.moves < before.moves || current.status !== 'playing') return current
        return null
      }, `swap resolution ${level.id}`)
      await sleep(60)
      const settled = currentGame() ?? after
      if (NEW_FEATURE_IDS.has(level.id)) {
        if ((settled.features.metrics.turnsStarted ?? 0) < 1) errors.push('turnEnd metric turnsStarted not incremented')
        const featureError = checkFeature(level.id, settled)
        if (featureError) errors.push(featureError)
      } else {
        if (settled === before && settled.moves === before.moves && settled.status === before.status) errors.push('swap produced no state change')
      }
      const final = currentGame() ?? settled
      return {
        id: level.id,
        label,
        ok: errors.length === 0,
        errors,
        rows,
        columns,
        movesBefore: before.moves,
        movesAfter: final.moves,
        status: final.status,
        turnsStarted: final.features.metrics.turnsStarted ?? 0,
        shell,
        canvas: canvasRect,
        canvasPixels,
        metrics: final.features.metrics,
      }
    }
  }
  const final = currentGame() ?? before
  return {
    id: level.id,
    label,
    ok: errors.length === 0,
    errors,
    rows,
    columns,
    movesBefore: before.moves,
    movesAfter: final.moves,
    status: final.status,
    turnsStarted: final.features.metrics.turnsStarted ?? 0,
    shell,
    canvas: canvasRect,
    canvasPixels,
    metrics: final.features.metrics,
  }
}

async function runLevel(debug: DebugLevel): Promise<MountedResult> {
  const initialGame = createDebugGame(debug)
  const columns = debug.level.topology.columns
  const expected = NEW_FEATURE_IDS.has(debug.id)
    ? (() => {
      const first = initialGame.board[2 * columns + 3]
      const second = initialGame.board[3 * columns + 3]
      if (!first || !second) return null
      return { first: { index: 2 * columns + 3, id: first.id }, second: { index: 3 * columns + 3, id: second.id } }
    })()
    : null
  try {
    const result = await evaluateMount(debug.level, initialGame, expected, debug.label)
    root.render(null)
    await nextFrame()
    await sleep(40)
    return result
  } catch (error) {
    root.render(null)
    await nextFrame()
    const rows = debug.level.topology.rows
    return {
      id: debug.id,
      label: debug.label,
      ok: false,
      errors: [String(error instanceof Error ? error.message : error)],
      rows,
      columns,
      movesBefore: initialGame.moves,
      movesAfter: initialGame.moves,
      status: initialGame.status,
      turnsStarted: 0,
      shell: { x: 0, y: 0, width: 0, height: 0 },
      canvas: { x: 0, y: 0, width: 0, height: 0 },
      canvasPixels: { width: 0, height: 0 },
      metrics: {},
    }
  }
}

async function runCampaignLevel(): Promise<MountedResult> {
  const level = levels[0]!
  const initialGame = createGame(level.seed, level)
  try {
    const result = await evaluateMount(level, initialGame, null, 'Campaign Level 1')
    root.render(null)
    await nextFrame()
    await sleep(40)
    return result
  } catch (error) {
    root.render(null)
    await nextFrame()
    return {
      id: level.id,
      label: level.title,
      ok: false,
      errors: [String(error instanceof Error ? error.message : error)],
      rows: level.topology.rows,
      columns: level.topology.columns,
      movesBefore: initialGame.moves,
      movesAfter: initialGame.moves,
      status: initialGame.status,
      turnsStarted: 0,
      shell: { x: 0, y: 0, width: 0, height: 0 },
      canvas: { x: 0, y: 0, width: 0, height: 0 },
      canvasPixels: { width: 0, height: 0 },
      metrics: {},
    }
  }
}

async function runStageCheck(id: string, expectation: 'feature' | `appearance:${string}`): Promise<StageCheck> {
  const errors: string[] = []
  const entry = DEBUG_LEVELS.find(candidate => candidate.id === id)
  if (!entry) return { id, ok: false, errors: [`missing debug level ${id}`], featureCells: 0, sprites: 0, appearanceKeys: [] }
  const container = document.createElement('div')
  container.style.position = 'fixed'
  container.style.left = '-10000px'
  container.style.top = '0'
  container.style.width = `${entry.level.topology.columns * 64}px`
  container.style.height = `${entry.level.topology.rows * 64}px`
  document.body.appendChild(container)
  let stage: Awaited<ReturnType<typeof mountPixiStage>> | null = null
  try {
    const initial = createDebugGame(entry)
    const game = id === 'debug-moonstruck' && initial.features.moonstruck
      ? { ...initial, features: { ...initial.features, moonstruck: { ...initial.features.moonstruck, active: true, activeMovesRemaining: 2 } } }
      : initial
    stage = await mountPixiStage(container, { getGame: () => game, getSelected: () => null })
    await nextFrame()
    const snapshot = stage.inspect()
    const featureCells = snapshot.cellLayers.filter(layer => layer.featureKey !== '').length
    const appearanceKeys = snapshot.sprites.map(sprite => sprite.appearanceKey)
    if (snapshot.sprites.length === 0) errors.push('no board sprites rendered')
    const canvas = container.querySelector<HTMLCanvasElement>('canvas')
    if (!canvas) errors.push('stage has no canvas')
    else if (canvas.width / canvas.height < entry.level.topology.columns / entry.level.topology.rows - 0.02
      || canvas.width / canvas.height > entry.level.topology.columns / entry.level.topology.rows + 0.02) {
      errors.push(`stage canvas aspect ${canvas.width}x${canvas.height} mismatch`)
    }
    if (expectation === 'feature') {
      if (featureCells === 0) errors.push('no Pixi cell feature overlays rendered')
    } else {
      const needle = expectation.slice('appearance:'.length)
      if (!appearanceKeys.some(key => key.includes(needle))) errors.push(`no appearance key containing ${needle}`)
    }
    return { id, ok: errors.length === 0, errors, featureCells, sprites: snapshot.sprites.length, appearanceKeys: appearanceKeys.slice(0, 8) }
  } catch (error) {
    errors.push(String(error instanceof Error ? error.message : error))
    return { id, ok: false, errors, featureCells: 0, sprites: 0, appearanceKeys: [] }
  } finally {
    stage?.dispose()
    container.remove()
    await nextFrame()
  }
}

async function runAdapterSample(): Promise<AdapterSample> {
  const errors: string[] = []
  const sample = referenceSample()
  const { level, report } = adaptReferenceLevel(sample.raw, { id: 'reference-adapter-sample' })
  if (!report.supported) errors.push(`sample reported unsupported: ${JSON.stringify(report.unsupportedFields)} ${JSON.stringify(report.unsupportedTokens)} ${JSON.stringify(report.unsupportedOrderItems)} ${JSON.stringify(report.unsupportedCannonAmmo)} ${JSON.stringify(report.unsupportedMixerElements)}`)
  if (report.approximate) errors.push(`sample unexpectedly approximate: ${JSON.stringify(report.approximateFields)} ${JSON.stringify(report.approximateTokens)}`)
  if (level.topology.rows !== 9 || level.topology.columns !== 9) errors.push(`adapted geometry ${level.topology.rows}x${level.topology.columns}`)
  const features = level.features
  if (!features) errors.push('adapted features missing')
  else {
    if (!features.cannons?.length || features.cannons[0]?.cell !== 20) errors.push('cannon token/side field not adapted')
    if (!features.candyBombs?.length || features.candyBombs[0]?.countdown !== 4) errors.push('pepper candy bomb not adapted')
    if (features.frog?.cell !== 38 || features.frog.stomachSize !== 3) errors.push('frog not adapted')
    if (!features.magicMixers?.length || features.magicMixers[0]?.cell !== 4) errors.push('magic mixer not adapted')
    if (!features.portals?.length || features.portals[0]?.a !== 40 || features.portals[0].b !== 50) errors.push('portal tokens not adapted')
    if (!features.ingredients?.length || features.ingredients[0]?.cell !== 57) errors.push('ingredient not adapted')
    if (!features.ingredientCollectors?.includes(75)) errors.push('ingredient collector not adapted')
    if (!features.sugarChests?.length || features.sugarChests[0]?.cell !== 61) errors.push('sugar chest not adapted')
    if (!features.tileGroups?.length) errors.push('tile group not adapted')
    if (!features.orderLocks?.length) errors.push('order lock not adapted')
    if (!features.gates?.length) errors.push('gate not adapted')
  }
  if (level.jelly[10] !== 1 || level.frosting[11] !== 1 || level.frosting[78] !== 1) errors.push('layered tile tokens not adapted')
  if (!level.initialPieces?.some(piece => piece.cell === 56 && piece.special === 'wrapped' && piece.color === 'red')) errors.push('wrapped red special not adapted')
  if (!level.initialPieces?.some(piece => piece.cell === 63 && piece.special === 'horizontal')) errors.push('striped special not adapted')
  if (!level.initialPieces?.some(piece => piece.cell === 64 && piece.special === 'bomb')) errors.push('color bomb special not adapted')
  if (!level.initialPieces?.some(piece => piece.cell === 65 && piece.modifier === 'extra-moves')) errors.push('extra-moves modifier not adapted')
  const initialGame = createGame(level.seed, level)
  let mounted: MountedResult | null = null
  if (initialGame.status !== 'playing') errors.push(`adapted level did not create a playable game: ${initialGame.status}`)
  else {
    try {
      mounted = await evaluateMount(level, initialGame, null, 'Adapted reference sample')
      if (!mounted.ok) errors.push(...mounted.errors.map(error => `mounted sample: ${error}`))
      root.render(null)
      await nextFrame()
      await sleep(40)
    } catch (error) {
      errors.push(String(error instanceof Error ? error.message : error))
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    id: level.id,
    rows: level.topology.rows,
    columns: level.topology.columns,
    supported: report.supported,
    approximate: report.approximate,
    featureSummary: {
      cannons: features?.cannons?.length ?? 0,
      portals: features?.portals?.length ?? 0,
      gates: features?.gates?.length ?? 0,
      orderLocks: features?.orderLocks?.length ?? 0,
      tileGroups: features?.tileGroups?.length ?? 0,
      initialPieces: level.initialPieces?.length ?? 0,
    },
    mounted,
  }
}

async function runAll(): Promise<Payload> {
  try {
    await preloadArt()
  } catch {
    /* fall back to procedural art */
  }
  const results: MountedResult[] = []
  for (const debug of DEBUG_LEVELS) results.push(await runLevel(debug))
  results.push(await runCampaignLevel())
  const baseline = results.find(result => result.id === 'debug-horizontal-striped') ?? null
  if (baseline) {
    for (const result of results) {
      if (result.rows !== 8 || result.columns !== 8) continue
      const widthRatio = Math.abs(result.shell.width - baseline.shell.width) / baseline.shell.width
      const heightRatio = Math.abs(result.shell.height - baseline.shell.height) / baseline.shell.height
      if (widthRatio > 0.1 || heightRatio > 0.1) {
        const error = `8x8 shell ${result.shell.width.toFixed(1)}x${result.shell.height.toFixed(1)} differs from baseline ${baseline.shell.width.toFixed(1)}x${baseline.shell.height.toFixed(1)}`
        const index = results.indexOf(result)
        results[index] = { ...result, ok: false, errors: [...result.errors, error] }
      }
    }
  }
  const stageChecks: StageCheck[] = []
  for (const [id, expectation] of STAGE_CHECKS) stageChecks.push(await runStageCheck(id, expectation))
  const adapterSamples: AdapterSample[] = [await runAdapterSample()]
  return {
    ok: results.every(result => result.ok) && stageChecks.every(check => check.ok) && adapterSamples.every(check => check.ok),
    count: results.length,
    results,
    stageChecks,
    adapterSamples,
    baseline,
  }
}

const payload = await runAll()
const resultNode = document.getElementById('result')
if (resultNode) resultNode.textContent = JSON.stringify(payload)
document.body.dataset.harnessResult = payload.ok ? 'PASS' : 'FAIL'
