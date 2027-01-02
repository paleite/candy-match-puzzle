import type { BoosterInventory } from '../domain/boosters'
import { applyInitialFeatures, type Board, type Candy, type Color, type Game } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { blockCellsForSpecs, createFeatureState } from '../domain/feature-state'
import { deriveItemRng } from '../domain/random'
import type { Special } from '../domain/specials'
import { TopologySchema } from '../domain/topology'
import type { InitialPieceSpec, LevelFeatures, ReferenceObjective } from './features'
import { type Level, type LevelMode, LevelSchema } from './schema'

type DebugCell = Readonly<{ color: Color; special?: Special; licorice?: true }>

export type DebugLevel = Readonly<{
  id: string
  label: string
  description: string
  level: Level
  board: Board
  boosters: BoosterInventory
}>

const COLORS: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']
const ALTERNATING: readonly [Color, Color] = ['green', 'yellow']
let nextDebugSeed = 9001

function makeBoard(overrides: Readonly<Record<string, DebugCell>>, palette: readonly Color[] = ALTERNATING): Board {
  return Array.from({ length: 64 }, (_, index) => {
    const row = Math.floor(index / 8)
    const column = index % 8
    const override = overrides[`${row},${column}`]
    const color = override?.color ?? palette[(row + column) % palette.length]!
    const candy: Candy = override?.licorice
      ? { id: index + 1, color, licorice: true }
      : { id: index + 1, color, ...(override?.special ? { special: override.special } : {}) }
    return candy
  })
}

function makeLevel(id: string, title: string, options: Readonly<{
  moves?: number
  licorice?: readonly boolean[]
  targetCount?: number
}> = {}): Level {
  return LevelSchema.parse({
    id: `debug-${id}`,
    version: 1,
    title: `Debug: ${title}`,
    moves: options.moves ?? 100,
    targetColor: 'red',
    targetCount: options.targetCount ?? 100,
    starThresholds: [1000, 2000],
    weights: [1, 1, 1, 1, 1, 1],
    seed: nextDebugSeed++,
    ...(options.licorice ? { licorice: options.licorice } : {}),
  })
}

function boosterInventory(active?: 'hammer' | 'shuffle' | 'extraMoves'): BoosterInventory {
  return {
    hammer: active === 'hammer' ? 10 : 0,
    shuffle: active === 'shuffle' ? 10 : 0,
    extraMoves: active === 'extraMoves' ? 10 : 0,
  }
}

function debugLevel(id: string, label: string, title: string, description: string, board: Board, options: Readonly<{
  moves?: number
  licorice?: readonly boolean[]
  boosters?: BoosterInventory
  targetCount?: number
}> = {}): DebugLevel {
  return {
    id: `debug-${id}`,
    label,
    description,
    level: makeLevel(id, title, options),
    board,
    boosters: options.boosters ?? boosterInventory(),
  }
}

const RED_SCATTER = {
  '0,1': { color: 'red' as const },
  '2,5': { color: 'red' as const },
  '4,7': { color: 'red' as const },
  '7,2': { color: 'red' as const },
}

// Plain targets let bomb pairings visibly convert candies on the partner boards.
const ORANGE_SCATTER = {
  '0,3': { color: 'orange' },
  '2,7': { color: 'orange' },
  '4,0': { color: 'orange' },
  '7,6': { color: 'orange' },
} as const

const horizontalStripedBoard = makeBoard({
  ...RED_SCATTER,
  ...ORANGE_SCATTER,
  '1,1': { color: 'blue', special: 'horizontal' },
  '1,2': { color: 'purple', special: 'wrapped' },
  '1,5': { color: 'orange', special: 'horizontal' },
  '1,6': { color: 'red', special: 'bomb' },
  '3,3': { color: 'blue', special: 'horizontal' },
  '3,4': { color: 'purple', special: 'horizontal' },
  '5,1': { color: 'orange', special: 'horizontal' },
  '5,2': { color: 'red', special: 'vertical' },
  '6,4': { color: 'blue', special: 'horizontal' },
  '6,5': { color: 'purple', special: 'fish' },
})

const verticalStripedBoard = makeBoard({
  ...RED_SCATTER,
  ...ORANGE_SCATTER,
  '1,1': { color: 'blue', special: 'vertical' },
  '1,2': { color: 'purple', special: 'wrapped' },
  '1,5': { color: 'orange', special: 'vertical' },
  '1,6': { color: 'red', special: 'bomb' },
  '3,3': { color: 'blue', special: 'vertical' },
  '3,4': { color: 'purple', special: 'vertical' },
  '5,1': { color: 'orange', special: 'vertical' },
  '5,2': { color: 'red', special: 'horizontal' },
  '6,4': { color: 'blue', special: 'vertical' },
  '6,5': { color: 'purple', special: 'fish' },
})

const wrappedBoard = makeBoard({
  ...RED_SCATTER,
  ...ORANGE_SCATTER,
  '1,1': { color: 'orange', special: 'wrapped' },
  '1,2': { color: 'red', special: 'bomb' },
  '1,5': { color: 'blue', special: 'wrapped' },
  '1,6': { color: 'purple', special: 'fish' },
  '3,3': { color: 'blue', special: 'wrapped' },
  '3,4': { color: 'purple', special: 'wrapped' },
  '5,1': { color: 'orange', special: 'wrapped' },
  '5,2': { color: 'red', special: 'horizontal' },
  '5,4': { color: 'blue', special: 'wrapped' },
  '5,5': { color: 'purple', special: 'vertical' },
})

const colorBombBoard = makeBoard({
  '2,0': { color: 'purple' },
  '4,3': { color: 'purple' },
  '0,1': { color: 'red' },
  '0,3': { color: 'orange' },
  '0,6': { color: 'red' },
  '1,1': { color: 'green', special: 'bomb' },
  '1,2': { color: 'blue', special: 'wrapped' },
  '1,5': { color: 'red', special: 'bomb' },
  '1,6': { color: 'purple', special: 'fish' },
  '2,2': { color: 'blue' },
  '2,4': { color: 'red' },
  '2,6': { color: 'orange' },
  '3,3': { color: 'blue', special: 'bomb' },
  '3,4': { color: 'purple', special: 'bomb' },
  '4,2': { color: 'red' },
  '4,5': { color: 'blue' },
  '4,7': { color: 'orange' },
  '5,1': { color: 'red', special: 'bomb' },
  '5,2': { color: 'red', special: 'horizontal' },
  '5,4': { color: 'orange', special: 'bomb' },
  '5,5': { color: 'orange', special: 'vertical' },
  '6,6': { color: 'purple' },
  '7,1': { color: 'blue' },
  '7,3': { color: 'orange' },
})

const fishBoard = makeBoard({
  '0,1': { color: 'red' },
  '0,3': { color: 'blue' },
  '1,1': { color: 'orange', special: 'fish' },
  '1,2': { color: 'red', special: 'wrapped' },
  '1,5': { color: 'blue', special: 'fish' },
  '1,6': { color: 'red', special: 'bomb' },
  '2,2': { color: 'blue' },
  '2,5': { color: 'red' },
  '3,3': { color: 'blue', special: 'fish' },
  '3,4': { color: 'purple', special: 'fish' },
  '4,5': { color: 'blue' },
  '4,7': { color: 'red' },
  '5,1': { color: 'orange', special: 'fish' },
  '5,2': { color: 'red', special: 'horizontal' },
  '5,4': { color: 'blue', special: 'fish' },
  '5,5': { color: 'purple', special: 'vertical' },
  '6,6': { color: 'blue' },
  '7,2': { color: 'red' },
})

const hammerLicorice = Array<boolean>(64).fill(false)
for (const [row, column] of [[1, 1], [1, 2], [3, 3], [3, 4], [5, 5], [5, 6], [6, 1], [6, 2], [2, 6]] as const) hammerLicorice[row * 8 + column] = true
const hammerBoard = makeBoard({
  '0,1': { color: 'red' },
  '2,2': { color: 'red' },
  '4,3': { color: 'red' },
  '7,6': { color: 'red' },
  '1,1': { color: 'green', licorice: true },
  '1,2': { color: 'yellow', licorice: true },
  '2,6': { color: 'green', licorice: true },
  '3,3': { color: 'green', licorice: true },
  '3,4': { color: 'yellow', licorice: true },
  '5,5': { color: 'green', licorice: true },
  '5,6': { color: 'yellow', licorice: true },
  '6,1': { color: 'green', licorice: true },
  '6,2': { color: 'yellow', licorice: true },
})

function boardFromRows(rows: readonly string[]): Board {
  const colors: Readonly<Record<string, Color>> = { r: 'red', b: 'blue', g: 'green', y: 'yellow', p: 'purple', o: 'orange' }
  return Array.from({ length: 64 }, (_, index) => {
    const row = Math.floor(index / 8), column = index % 8
    const token = rows[row]?.[column]
    const color = token ? colors[token] : undefined
    if (!color) throw new Error(`Debug board has an invalid color token at ${row},${column}`)
    return { id: index + 1, color }
  })
}

const VARIED_BOARD_ROWS = [
  'orpggbpy',
  'gbpoygpg',
  'grrybyrr',
  'ppobgybo',
  'robypbyp',
  'brrpybro',
  'obgrggog',
  'pybooyrp',
] as const
const shuffleBoard = boardFromRows(VARIED_BOARD_ROWS)
const extraMovesBoard = boardFromRows(VARIED_BOARD_ROWS)

// Keep every debug board match-free. The module validates this at construction so
// a malformed debug level cannot silently open with an immediate cascade.
function assertMatchFree(board: Board, rows = 8, columns = 8): Board {
  for (const color of COLORS) {
    for (let index = 0; index < board.length; index++) {
      const occupant = board[index]
      if (!occupant || occupant.licorice || occupant.special === 'bomb' || isTemporaryWrapped(occupant) || occupant.color !== color) continue
      const row = Math.floor(index / columns), column = index % columns
      const at = (r: number, c: number) => r >= 0 && r < rows && c >= 0 && c < columns ? board[r * columns + c] : null
      const same = (r: number, c: number) => {
        const other = at(r, c)
        return !!other && !other.licorice && other.special !== 'bomb' && !isTemporaryWrapped(other) && other.color === color
      }
      if (column <= columns - 3 && same(row, column + 1) && same(row, column + 2)) throw new Error(`Debug board has a horizontal match at ${index}`)
      if (row <= rows - 3 && same(row + 1, column) && same(row + 2, column)) throw new Error(`Debug board has a vertical match at ${index}`)
      if (row <= rows - 2 && column <= columns - 2 && same(row, column + 1) && same(row + 1, column) && same(row + 1, column + 1)) throw new Error(`Debug board has a square match at ${index}`)
    }
  }
  return board
}

type FeatureDebugOptions = Readonly<{
  mode?: LevelMode
  moves?: number
  objectives: readonly ReferenceObjective[]
  features?: LevelFeatures
  rows?: number
  columns?: number
  voidCells?: readonly (readonly [number, number])[]
  frosting?: Readonly<Record<number, number>>
  chocolate?: readonly number[]
  jelly?: Readonly<Record<number, number>>
  initialPieces?: readonly InitialPieceSpec[]
  starThresholds?: readonly [number, number, number]
}>

// Shared match-free 8x8+ base board: (row + column) % 6 has no initial matches.
// This override makes swapping (2,3) and (3,3) produce clean red and green
// horizontal three-matches at row 2 / row 3, columns 1-3.
const FEATURE_MATCH_OVERRIDES: Readonly<Record<string, { color: Color }>> = {
  '2,1': { color: 'red' },
  '2,2': { color: 'red' },
  '2,3': { color: 'green' },
  '2,4': { color: 'blue' },
  '3,1': { color: 'green' },
  '3,2': { color: 'green' },
  '3,3': { color: 'red' },
}

function featureDebugLevel(
  id: string,
  label: string,
  title: string,
  description: string,
  options: FeatureDebugOptions,
): DebugLevel {
  const rows = options.rows ?? 8
  const columns = options.columns ?? 8
  const cells = rows * columns
  const playable = Array<boolean>(cells).fill(true)
  const voidCells = new Set<number>()
  for (const [x, y] of options.voidCells ?? []) {
    const index = y * columns + x
    if (index >= 0 && index < cells) {
      playable[index] = false
      voidCells.add(index)
    }
  }
  const frosting = Array<number>(cells).fill(0)
  for (const [index, layers] of Object.entries(options.frosting ?? {})) frosting[Number(index)] = layers
  const chocolate = Array<boolean>(cells).fill(false)
  for (const index of options.chocolate ?? []) chocolate[index] = true
  const jelly = Array<number>(cells).fill(0)
  for (const [index, layers] of Object.entries(options.jelly ?? {})) jelly[Number(index)] = layers
  const blocked = new Set<number>()
  for (const [index, present] of blockCellsForSpecs(options.features, cells).entries()) if (present) blocked.add(index)
  for (let index = 0; index < cells; index++) if (frosting[index]! > 0 || chocolate[index]) blocked.add(index)
  const board: Board = Array.from({ length: cells }, (_, index) => {
    if (!playable[index] || blocked.has(index)) return null
    const row = Math.floor(index / columns)
    const column = index % columns
    const override = FEATURE_MATCH_OVERRIDES[`${row},${column}`]
    const color = override?.color ?? COLORS[(row + column) % COLORS.length]!
    return { id: index + 1, color } satisfies Candy
  })
  assertMatchFree(board, rows, columns)
  const dispensers: number[] = []
  const edges: { source: number; destination: number; kind: 'vertical' }[] = []
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const index = row * columns + column
      if (!playable[index]) continue
      if (row > 0) {
        const above = index - columns
        if (playable[above]) edges.push({ source: above, destination: index, kind: 'vertical' })
        if (!playable[above] || blocked.has(above)) dispensers.push(index)
      } else {
        dispensers.push(index)
      }
    }
  }
  const topology = TopologySchema.parse({ rows, columns, playable, dispensers, edges })
  const level = LevelSchema.parse({
    id: `debug-${id}`,
    version: 1,
    topology,
    title: `Debug: ${title}`,
    mode: options.mode ?? 'order',
    moves: options.moves ?? 20,
    targetColor: 'red',
    targetCount: 1,
    starThresholds: [...(options.starThresholds ?? [100, 300, 600])],
    weights: [1, 1, 1, 1, 1, 1],
    seed: nextDebugSeed++,
    jelly,
    frosting,
    chocolate,
    objectives: [...options.objectives],
    ...(options.initialPieces?.length ? { initialPieces: [...options.initialPieces] } : {}),
    ...(options.features ? { features: options.features } : {}),
  })
  return {
    id: `debug-${id}`,
    label,
    description,
    level,
    board,
    boosters: boosterInventory(),
  }
}

const ORDER_RED_3: readonly ReferenceObjective[] = [{ type: 'ORDER', item: 1, amount: 3 }]
const ORDER_BLUE_2: readonly ReferenceObjective[] = [{ type: 'ORDER', item: 2, amount: 2 }]
const standardFeatures = (extra: Partial<LevelFeatures>): LevelFeatures => ({ ...extra })

const FEATURE_DEBUG_LEVELS: readonly DebugLevel[] = [
  featureDebugLevel('light-up', 'Light up mode', 'Light up', 'Light up mode with jelly objective', {
    mode: 'light-up', objectives: [{ type: 'JELLY', amount: 3 }], jelly: { 17: 1, 18: 1, 19: 1 },
  }),
  featureDebugLevel('order-mode', 'Order mode', 'Order', 'Order mode with a red-candy order', {
    mode: 'order', objectives: ORDER_RED_3,
  }),
  featureDebugLevel('jelly-order-mode', 'Jelly Order mode', 'Jelly Order', 'Jelly Order combines jelly and red order', {
    mode: 'jelly-order', objectives: [{ type: 'JELLY', amount: 3 }, ...ORDER_RED_3], jelly: { 17: 1, 18: 1, 19: 1 },
  }),
  featureDebugLevel('drop-down-mode', 'Drop down mode', 'Drop down', 'Drop down ingredient objective', {
    mode: 'drop-down', objectives: [{ type: 'INGREDIENTS', amount: 1 }],
    features: { ingredients: [{ cell: 60, kind: 'gummi' }], ingredientCollectors: [60] },
  }),
  featureDebugLevel('order-drop-down-mode', 'Order Drop Down mode', 'Order Drop Down', 'Order plus ingredient drop', {
    mode: 'order-drop-down', objectives: [...ORDER_RED_3, { type: 'INGREDIENTS', amount: 1 }],
    features: { ingredients: [{ cell: 60, kind: 'gummi' }], ingredientCollectors: [60] },
  }),
  featureDebugLevel('jelly-drop-down-mode', 'Jelly Drop down mode', 'Jelly Drop down', 'Jelly plus ingredient drop', {
    mode: 'jelly-drop-down', objectives: [{ type: 'JELLY', amount: 3 }, { type: 'INGREDIENTS', amount: 1 }],
    jelly: { 17: 1, 18: 1, 19: 1 }, features: { ingredients: [{ cell: 60, kind: 'gummi' }], ingredientCollectors: [60] },
  }),
  featureDebugLevel('rainbow-rapids-mode', 'Rainbow Rapids mode', 'Rainbow Rapids', 'Rainbow Rapids path clearing objective', {
    mode: 'rainbow-rapids', objectives: [{ type: 'RAINBOW_RAPIDS', amount: 3 }],
    features: { rainbowRapids: { path: [17, 18, 19], faucet: 17, mold: 19, target: 3 } },
  }),
  featureDebugLevel('rainbow-rapids-order-mode', 'Rainbow Rapids Order mode', 'Rainbow Rapids Order', 'Rainbow Rapids plus red order', {
    mode: 'rainbow-rapids-order', objectives: [{ type: 'RAINBOW_RAPIDS', amount: 3 }, ...ORDER_RED_3],
    features: { rainbowRapids: { path: [17, 18, 19], faucet: 17, mold: 19, target: 3 } },
  }),
  featureDebugLevel('rainbow-rapids-jelly-mode', 'Rainbow Rapids Jelly mode', 'Rainbow Rapids Jelly', 'Rainbow Rapids plus jelly', {
    mode: 'rainbow-rapids-jelly', objectives: [{ type: 'RAINBOW_RAPIDS', amount: 3 }, { type: 'JELLY', amount: 3 }],
    jelly: { 17: 1, 18: 1, 19: 1 }, features: { rainbowRapids: { path: [17, 18, 19], faucet: 17, mold: 19, target: 3 } },
  }),
  featureDebugLevel('rainbow-rapids-drop-down-mode', 'Rainbow Rapids Drop Down mode', 'Rainbow Rapids Drop Down', 'Rainbow Rapids plus ingredient drop', {
    mode: 'rainbow-rapids-drop-down', objectives: [{ type: 'RAINBOW_RAPIDS', amount: 3 }, { type: 'INGREDIENTS', amount: 1 }],
    features: { rainbowRapids: { path: [17, 18, 19], faucet: 17, mold: 19, target: 3 }, ingredients: [{ cell: 60, kind: 'gummi' }], ingredientCollectors: [60] },
  }),
  featureDebugLevel('geometry-9x9', 'Geometry 9x9', 'Geometry 9x9', 'Shaped 9x9 board with void cells and three-star thresholds', {
    rows: 9, columns: 9,
    voidCells: [[0, 0], [0, 8], [8, 0], [8, 8], [4, 0], [4, 8]],
    objectives: ORDER_RED_3,
  }),
  featureDebugLevel('geometry-11x9', 'Geometry 11x9', 'Geometry 11x9', 'Shaped 11x9 board with void cells and three-star thresholds', {
    rows: 11, columns: 9,
    voidCells: [[0, 0], [0, 8], [10, 0], [10, 8], [10, 4], [5, 0], [5, 8]],
    objectives: ORDER_RED_3,
  }),
  featureDebugLevel('star-thresholds', '3-star thresholds', '3-star thresholds', 'Three threshold values used for score stars', {
    objectives: ORDER_RED_3, starThresholds: [100, 300, 600],
  }),
  featureDebugLevel('board-shaped-8x8', '8x8 shaped board', '8x8 shaped board', '8x8 board with shaped void cells and standard swap geometry', {
    voidCells: [[0, 0], [0, 7], [7, 0], [7, 7], [4, 0], [4, 7]],
    objectives: ORDER_RED_3,
  }),
  featureDebugLevel('tilemap-layers', 'Layered tile map', 'Layered tile map', 'Layered jelly, frosting, chocolate, licorice lock and marmalade cells', {
    objectives: ORDER_BLUE_2, jelly: { 17: 2, 18: 1, 19: 2 }, frosting: { 11: 2 }, chocolate: [12],
    features: standardFeatures({ licoriceLocks: [10], marmalade: [{ cell: 13, layers: 2 }] }),
  }),
  featureDebugLevel('order-lock', 'Order Lock', 'Order Lock', 'Order lock unlocks by collecting red candies', {
    objectives: [{ type: 'ORDER', item: 1, amount: 6 }],
    features: standardFeatures({ orderLocks: [{ x: 5, y: 0, width: 2, height: 1, item: 1, quantity: 3 }] }),
  }),
  featureDebugLevel('sugar-chest', 'Sugar Chest', 'Sugar Chest', 'Sugar key candy removes a sugar chest layer', {
    objectives: [{ type: 'ORDER', item: 1, amount: 6 }],
    features: standardFeatures({ sugarChests: [{ cell: 5, layers: 1 }], candyModifiers: [{ cell: 17, modifier: 'sugar-key' }] }),
  }),
  featureDebugLevel('magic-mixer', 'Magic Mixer', 'Magic Mixer', 'Adjacent match chips a mixer; it spawns chocolate at turn end', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ magicMixers: [{ cell: 10, hits: 2, interval: 1, elements: ['chocolate'], amount: 1, turnsSinceSpawn: 0 }] }),
  }),
  featureDebugLevel('color-cannon', 'Color Cannon', 'Color Cannon', 'Top-row cannon fires its ammo color into its column on refill', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ cannons: [{ cell: 1, ammo: ['red', 'blue'] }] }),
  }),
  featureDebugLevel('conveyor-gates', 'Conveyor Belt / Gates', 'Conveyor Gates', 'Two-cell conveyor gate loop shifts candies at turn end', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ gates: [
      { from: 53, to: 54, direction: 1, portal: 0 },
      { from: 54, to: 53, direction: 1, portal: 0 },
    ] }),
  }),
  featureDebugLevel('teleporters', 'Teleporters / Portals', 'Teleporters', 'Portal teleports an occupant into a cleared exit cell during transport', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ portals: [{ a: 53, b: 17 }] }),
  }),
  featureDebugLevel('sour-skulls', 'Sour Skull', 'Sour Skull', 'Adjacent match destroys a one-hit sour skull', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ skulls: [{ cell: 10, pedestals: [10, 2], hits: 1 }] }),
  }),
  featureDebugLevel('candy-cobras', 'Candy Cobra', 'Candy Cobra', 'Adjacent match completes a cobra and clears its path', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ cobras: [{ cell: 10, charge: 0, maxCharge: 1, basket: 0, path: [10, 9, 8, 0] }] }),
  }),
  featureDebugLevel('wonderful-wrappers', 'Wonderful Wrapper', 'Wonderful Wrapper', 'Red match unwraps a wrapper and reveals a color bomb', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ wrappers: [{ cells: [10, 11], ribbons: ['red'], revealSpecial: 'bomb', revealColor: 'red' }] }),
  }),
  featureDebugLevel('multi-frosting', 'Multi-frosting', 'Multi-frosting', 'Layered frosting takes one hit from an adjacent match', {
    objectives: ORDER_BLUE_2, frosting: { 10: 5 },
  }),
  featureDebugLevel('licorice-lock', 'Licorice Lock', 'Licorice Lock', 'Adjacent match clears a licorice lock but keeps the candy', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ licoriceLocks: [10] }),
  }),
  featureDebugLevel('licorice-squares', 'Licorice Square', 'Licorice Square', 'Adjacent match clears a licorice square blocker', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ licoriceSquares: [10] }),
  }),
  featureDebugLevel('marmalade', 'Marmalade', 'Marmalade', 'Adjacent match clears marmalade while preserving the candy', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ marmalade: [{ cell: 10, layers: 1 }] }),
  }),
  featureDebugLevel('cake-bomb', 'Cake Bomb', 'Cake Bomb', 'Adjacent match destroys a cake bomb and blasts its neighborhood', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ cakeBombs: [{ cells: [10], layers: 1 }] }),
  }),
  featureDebugLevel('candy-bombs', 'Candy Bomb', 'Candy Bomb', 'Candy bomb countdown explodes at turn end', {
    objectives: [{ type: 'ORDER', item: 1, amount: 6 }],
    features: standardFeatures({ candyBombs: [{ cell: 49, countdown: 1 }] }),
  }),
  featureDebugLevel('falling-icing', 'Falling Icing', 'Falling Icing', 'Adjacent match chips a layered falling icing blocker', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ fallingIcing: [{ cell: 10, layers: 2 }] }),
  }),
  featureDebugLevel('tile-group-gummy-rope', 'Tile Group: Mall-O-Matic', 'Gummy Rope', 'Gummy rope tile group clears from an adjacent match', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ tileGroups: [{ type: 'gummyRope', cells: [10, 11], layers: 1 }] }),
  }),
  featureDebugLevel('tile-group-heavy-layered', 'Tile Group: Citrus Chew', 'Heavy Layered', 'Heavy layered tile group clears from an adjacent match', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ tileGroups: [{ type: 'heavyLayered', cells: [10, 11], layers: 1 }] }),
  }),
  featureDebugLevel('tile-group-color-cluster', 'Tile Group: Color Cluster', 'Color Cluster', 'Red match clears matching color cluster pieces', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ tileGroups: [{ type: 'colorCluster', cells: [10, 11], colors: ['red', 'red'] }] }),
  }),
  featureDebugLevel('tile-group-nest', 'Tile Group: Sprinks’ Nest', 'Sprinks’ Nest', 'Adjacent match hatches a nest and releases a gummi ingredient', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ tileGroups: [{ type: 'nest', cells: [10, 11], strength: 1 }] }),
  }),
  featureDebugLevel('lucky-candy', 'Lucky Candy', 'Lucky Candy', 'Lucky candy removal advances the first order', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ candyModifiers: [{ cell: 17, modifier: 'lucky' }] }),
  }),
  featureDebugLevel('chameleon-candy', 'Chameleon Candy', 'Chameleon Candy', 'Chameleon candy removal advances the first order', {
    objectives: [{ type: 'ORDER', item: 4, amount: 2 }],
    features: standardFeatures({ candyModifiers: [{ cell: 17, modifier: 'chameleon' }] }),
  }),
  featureDebugLevel('mystery-candy', 'Mystery Candy', 'Mystery Candy', 'Mystery candy resolves deterministically when cleared', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ candyModifiers: [{ cell: 17, modifier: 'mystery' }] }),
  }),
  featureDebugLevel('time-candy', 'Time Candy', 'Time Candy', 'Time candy adds 15 seconds to the timed HUD', {
    objectives: ORDER_BLUE_2, features: standardFeatures({ candyModifiers: [{ cell: 17, modifier: 'time' }], timeLimit: 60 }),
  }),
  featureDebugLevel('extra-moves-candy', 'Extra Moves Candy', 'Extra Moves Candy', 'Extra moves candy adds three moves when cleared', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ candyModifiers: [{ cell: 17, modifier: 'extra-moves' }] }),
  }),
  featureDebugLevel('candy-frog', 'Candy Frog', 'Candy Frog', 'Adjacent match feeds the frog to completion and clears around it', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ frog: { cell: 10, stomachSize: 2, fed: 1, active: true } }),
  }),
  featureDebugLevel('moonstruck', 'Moonstruck', 'Moonstruck', 'Moonstruck triggers at turn end and clears its configured color', {
    objectives: ORDER_BLUE_2,
    features: standardFeatures({ moonstruck: { initialMovesUntil: 1, duration: 2, colorToRemove: 'red' } }),
  }),
  featureDebugLevel('odus-field', 'Odus / Owl field', 'Odus Field', 'Owl/Odus field flag stored and rendered on the board', {
    objectives: ORDER_BLUE_2, features: standardFeatures({ owlMode: true }),
  }),
  featureDebugLevel('ingredient-drop', 'Gummi Dragon Drop', 'Ingredient Drop', 'Gummi ingredient collected at the bottom collector', {
    mode: 'drop-down', objectives: [{ type: 'INGREDIENTS', amount: 1 }],
    features: { ingredients: [{ cell: 60, kind: 'gummi' }], ingredientCollectors: [60] },
  }),
  featureDebugLevel('sprinks-drop', 'Sprinks Drop', 'Sprinks Drop', 'Sprinks ingredient collected at the bottom collector', {
    mode: 'drop-down', objectives: [{ type: 'INGREDIENTS', amount: 1 }],
    features: { ingredients: [{ cell: 60, kind: 'sprinks' }], ingredientCollectors: [60] },
  }),
  featureDebugLevel('order-items', 'Order item IDs', 'Order Item IDs', 'Order mapping for red, wrapped, chocolate, frosting, licorice square and fish', {
    objectives: [
      { type: 'ORDER', item: 1, amount: 2 }, { type: 'ORDER', item: 7, amount: 1 },
      { type: 'ORDER', item: 16, amount: 1 }, { type: 'ORDER', item: 17, amount: 1 },
      { type: 'ORDER', item: 19, amount: 1 }, { type: 'ORDER', item: 21, amount: 1 },
    ],
    frosting: { 11: 1 }, chocolate: [34],
    features: standardFeatures({ licoriceSquares: [10] }),
    initialPieces: [
      { cell: 17, special: 'wrapped', color: 'red' },
      { cell: 18, special: 'fish', color: 'red' },
    ],
  }),
  featureDebugLevel('order-blockers', 'Order blocker IDs', 'Order Blocker IDs', 'Order mapping for popcorn and candy bomb removals', {
    objectives: [{ type: 'ORDER', item: 18, amount: 1 }, { type: 'ORDER', item: 20, amount: 1 }],
    features: standardFeatures({ cakeBombs: [{ cells: [33], layers: 1 }], candyBombs: [{ cell: 17, countdown: 1 }] }),
  }),
  featureDebugLevel('order-combos', 'Order combo IDs', 'Order Combos', 'Striped + striped combo collects order item 10', {
    objectives: [{ type: 'ORDER', item: 10, amount: 1 }],
    initialPieces: [
      { cell: 19, special: 'horizontal' },
      { cell: 27, special: 'horizontal' },
    ],
  }),
]

export const DEBUG_LEVELS: readonly DebugLevel[] = [
  debugLevel('horizontal-striped', 'Horizontal Striped', 'Horizontal Striped', 'Row-clearing stripes with combo partners', assertMatchFree(horizontalStripedBoard)),
  debugLevel('vertical-striped', 'Vertical Striped', 'Vertical Striped', 'Column-clearing stripes with combo partners', assertMatchFree(verticalStripedBoard)),
  debugLevel('wrapped', 'Wrapped', 'Wrapped', 'Wrapped pairs and wrapped combos', assertMatchFree(wrappedBoard)),
  debugLevel('color-bomb', 'Color Bomb', 'Color Bomb', 'Color Bomb pairs and special combinations', assertMatchFree(colorBombBoard)),
  debugLevel('fish', 'Fish', 'Fish', 'Fish pairs and Fish combos', assertMatchFree(fishBoard)),
  debugLevel('hammer', 'Hammer', 'Hammer', 'Licorice swirls and settled candies for Hammer', assertMatchFree(hammerBoard), { licorice: hammerLicorice, boosters: boosterInventory('hammer') }),
  debugLevel('shuffle', 'Shuffle', 'Shuffle', 'Mixed-color board for testing Shuffle', assertMatchFree(shuffleBoard), { boosters: boosterInventory('shuffle') }),
  debugLevel('extra-moves', '+3 Moves', '+3 Moves', 'Two-move board for testing the +3 Moves booster', assertMatchFree(extraMovesBoard), { moves: 2, boosters: boosterInventory('extraMoves') }),
  ...FEATURE_DEBUG_LEVELS,
]

export function createDebugGame(debug: DebugLevel, seed: number = debug.level.seed): Game {
  return applyInitialFeatures({
    board: debug.board.map(candy => candy ? { ...candy } : null),
    level: debug.level,
    jelly: [...debug.level.jelly],
    frosting: [...debug.level.frosting],
    chocolate: [...debug.level.chocolate],
    overlay: [...debug.level.overlay],
    features: createFeatureState(debug.level),
    ...(debug.level.features?.timeLimit !== undefined ? { timeRemaining: debug.level.features.timeLimit } : {}),
    seed: seed >>> 0,
    itemRng: deriveItemRng(seed >>> 0),
    lastSwap: null,
    nextId: Math.max(0, ...debug.board.map(candy => candy?.id ?? 0)) + 1,
    moves: debug.level.moves,
    remaining: debug.level.targetCount,
    score: 0,
    result: null,
    shuffles: 0,
    status: 'playing',
  })
}
