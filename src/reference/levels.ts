import type {
  ReferenceCandyModifier,
  ReferenceColor,
  ReferenceDebugLevel,
  ReferenceGameState,
  ReferenceInitialPiece,
  ReferencePiece,
  ReferenceSmokeSpec,
  ReferenceSpecial,
} from './types'

/**
 * Deterministic debug levels for the reference feature runtime. Every level is an original 9x9
 * (or 11x9 for geometry coverage) layout with one explicit, deterministic smoke swap.
 */

const BOARD_ROWS = 9
const BOARD_COLUMNS = 9
const FAR_JELLY_CELL = 80

/** Standard red match: cells 31 and 32 are red, swapping 33 with 24 completes the three. */
const STANDARD_OVERRIDES: BoardOverrides = { 31: 'r' }
const STANDARD_SWAP: readonly [number, number] = [33, 24]

const BASE_COLORS: readonly ReferenceColor[] = ['red', 'blue', 'green', 'yellow']

const COLOR_CODES: Readonly<Record<string, ReferenceColor>> = {
  r: 'red',
  b: 'blue',
  g: 'green',
  y: 'yellow',
  p: 'purple',
  o: 'orange',
}

const SPECIAL_CODES: Readonly<Record<string, ReferenceSpecial>> = {
  H: 'horizontal',
  V: 'vertical',
  W: 'wrapped',
  B: 'bomb',
  F: 'fish',
}

const MODIFIER_CODES: Readonly<Record<string, ReferenceCandyModifier>> = {
  L: 'lucky',
  C: 'chameleon',
  M: 'mystery',
  T: 'time',
  E: 'extra-moves',
  K: 'sugar-key',
}

const TILE_COLOR_TOKENS: Readonly<Record<ReferenceColor, string>> = {
  red: '055',
  yellow: '056',
  blue: '057',
  green: '058',
  orange: '059',
  purple: '060',
}

const DEFAULT_WEIGHTS: readonly [number, number, number, number, number, number] = [1, 1, 1, 1, 0, 0]
const DEFAULT_SCORE_TARGETS: readonly [number, number, number] = [10, 20, 30]

type BoardOverrides = Readonly<Record<number, string | null>>

type LevelSpec = Omit<
  ReferenceDebugLevel,
  'id' | 'title' | 'description' | 'playable' | 'scoreTargets' | 'weights' | 'seed' | 'moveLimit'
> & Readonly<{
  title: string
  description: string
  playable?: readonly boolean[]
  voidCells?: readonly number[]
  scoreTargets?: readonly [number, number, number]
  weights?: readonly [number, number, number, number, number, number]
  seed?: number
  moveLimit?: number
}>

type CandyPiece = Extract<ReferencePiece, { kind: 'candy' }>

function baseColor(row: number, column: number): ReferenceColor {
  return BASE_COLORS[(row + column) % BASE_COLORS.length] ?? 'red'
}

function seedFor(value: string): number {
  let hash = 7
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) % 520_000
  return hash + 1
}

/**
 * Cell code grammar: a lowercase colour letter, optional uppercase flags.
 * Specials: H horizontal, V vertical, W wrapped, B bomb, F fish.
 * Modifiers: L lucky, C chameleon, M mystery, T time, E extra-moves, K sugar-key.
 * X locks the candy. I and S are gummi and sprinks ingredients.
 */
function parseCell(code: string): ReferenceInitialPiece {
  if (code === 'I') return { kind: 'ingredient', ingredient: 'gummi' }
  if (code === 'S') return { kind: 'ingredient', ingredient: 'sprinks' }
  const color = COLOR_CODES[code[0] ?? '']
  if (!color) throw new Error(`Unknown reference board cell code: ${code}`)
  let special: ReferenceSpecial | undefined
  let modifier: ReferenceCandyModifier | undefined
  let locked = false
  for (const flag of code.slice(1)) {
    const specialCode = SPECIAL_CODES[flag]
    if (specialCode) {
      special = specialCode
      continue
    }
    const modifierCode = MODIFIER_CODES[flag]
    if (modifierCode) {
      modifier = modifierCode
      continue
    }
    if (flag === 'X') {
      locked = true
      continue
    }
    throw new Error(`Unknown reference board cell flag: ${flag}`)
  }
  return {
    color,
    ...(special ? { special } : {}),
    ...(modifier ? { modifier } : {}),
    ...(locked ? { locked: true } : {}),
  }
}

function buildBoard(
  rows: number,
  columns: number,
  overrides: BoardOverrides = {},
): readonly (ReferenceInitialPiece | null)[] {
  const cells: (ReferenceInitialPiece | null)[] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const cell = row * columns + column
      if (Object.hasOwn(overrides, cell)) {
        const code = overrides[cell]
        cells.push(typeof code === 'string' ? parseCell(code) : null)
      } else {
        cells.push({ color: baseColor(row, column) })
      }
    }
  }
  return cells
}

/** Build the match-free 4-colour base board with the standard red match overrides. */
function standardBoard(extra: BoardOverrides = {}): readonly (ReferenceInitialPiece | null)[] {
  return buildBoard(BOARD_ROWS, BOARD_COLUMNS, { ...STANDARD_OVERRIDES, ...extra })
}

function buildTileMap(
  rows: number,
  columns: number,
  overrides: Readonly<Record<number, string>> = {},
): readonly (readonly string[])[] {
  const result: string[][] = []
  for (let row = 0; row < rows; row++) {
    const cells: string[] = []
    for (let column = 0; column < columns; column++) {
      const cell = row * columns + column
      cells.push(overrides[cell] ?? TILE_COLOR_TOKENS[baseColor(row, column)])
    }
    result.push(cells)
  }
  return result
}

function layer(
  rows: number,
  columns: number,
  entries: readonly (readonly [number, number])[] = [],
): readonly number[] {
  const values = Array<number>(rows * columns).fill(0)
  for (const [cell, amount] of entries) values[cell] = amount
  return values
}

function playableMask(rows: number, columns: number, voidCells: readonly number[] = []): readonly boolean[] {
  const values = Array<boolean>(rows * columns).fill(true)
  for (const cell of voidCells) values[cell] = false
  return values
}

const LIGHT_UP_FAR_JELLY = {
  gameModeName: 'Light up',
  objectives: [{ type: 'JELLY', amount: 1 }],
  jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[FAR_JELLY_CELL, 1]]),
} as const

function referenceLevel(slug: string, spec: LevelSpec): ReferenceDebugLevel {
  const { title, description, playable, voidCells, scoreTargets, weights, seed, moveLimit, ...rest } = spec
  return {
    ...rest,
    id: `ref-${slug}`,
    title: `Reference: ${title}`,
    description,
    playable: playable ?? playableMask(spec.rows, spec.columns, voidCells),
    moveLimit: moveLimit ?? 3,
    scoreTargets: scoreTargets ?? DEFAULT_SCORE_TARGETS,
    weights: weights ?? DEFAULT_WEIGHTS,
    seed: seed ?? seedFor(`ref-${slug}`),
  }
}

function metric(state: ReferenceGameState, key: string): number {
  return state.metrics[key] ?? 0
}

function candyAt(state: ReferenceGameState, cell: number): CandyPiece | undefined {
  const piece = state.board[cell]
  return piece?.kind === 'candy' ? piece : undefined
}

function smoke(
  description: string,
  swaps: readonly (readonly [number, number])[],
  expect: (state: ReferenceGameState) => boolean,
): ReferenceSmokeSpec {
  return { description, swaps, expect }
}

function standardSmoke(
  description: string,
  expect: (state: ReferenceGameState) => boolean,
): ReferenceSmokeSpec {
  return smoke(description, [STANDARD_SWAP], expect)
}

export const REFERENCE_DEBUG_LEVELS: readonly ReferenceDebugLevel[] = [
  // Board geometry and decoder coverage.
  referenceLevel('board-9x9', {
    title: 'Board 9x9',
    description: 'Full 9x9 board with a seeded opening and one deterministic red match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 3 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    initialBoard: standardBoard(),
    smoke: standardSmoke('Swaps 33 and 24 to clear the opening match in one accepted turn.', state =>
      state.turn === 1
      && state.status === 'won'
      && state.jellyRemaining === 0
      && metric(state, 'candiesCleared') >= 3,
    ),
  }),
  referenceLevel('board-11x9', {
    title: 'Board 11x9',
    description: 'Full 11-row by 9-column board using the same deterministic match next to the 9x9 fixture.',
    rows: 11,
    columns: 9,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 3 }],
    jelly: layer(11, 9, [[31, 1], [32, 1], [33, 1]]),
    initialBoard: buildBoard(11, 9, { 31: 'r' }),
    smoke: standardSmoke('Swaps 33 and 24 on the 11x9 board and clears the jelly objectives.', state =>
      state.turn === 1
      && state.rows === 11
      && state.columns === 9
      && state.status === 'won'
      && state.jellyRemaining === 0,
    ),
  }),
  referenceLevel('board-shaped-void', {
    title: 'Board shaped void',
    description: '9x9 board with void cut-outs in two corners and a playable deterministic match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    voidCells: [0, 1, 9, 10, 70, 71, 79, 80],
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 3 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    initialBoard: standardBoard({ 0: null, 1: null, 9: null, 10: null, 70: null, 71: null, 79: null, 80: null }),
    smoke: standardSmoke('Swaps 33 and 24 across playable cells while void cells stay empty.', state =>
      state.turn === 1
      && state.level.playable[0] === false
      && state.level.playable[80] === false
      && state.board[0] === null
      && state.board[80] === null
      && state.status === 'won'
      && state.jellyRemaining === 0,
    ),
  }),
  referenceLevel('tilemap-decoder', {
    title: 'Tilemap decoder',
    description: 'Reference token tile map decoding jelly, frosting, locks, squares, marmalade, chest, specials and colours.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 5 }],
    weights: [1, 1, 1, 1, 1, 1],
    tileMap: buildTileMap(BOARD_ROWS, BOARD_COLUMNS, {
      8: '003055',
      22: '020',
      31: '003055',
      32: '004055',
      33: '003057',
      54: '045055',
      55: '047057',
      56: '017',
      57: '025055',
      58: '038',
      60: '008055',
      70: '059',
      71: '060',
    }),
    initialBoard: standardBoard({
      8: 'r',
      22: null,
      54: 'rH',
      55: 'bW',
      56: null,
      57: 'r',
      58: null,
      60: 'rX',
      70: 'o',
      71: 'p',
    }),
    smoke: standardSmoke('Swaps 33 and 24 to clear decoded jelly and frosting while untouched tokens stay decoded.', state =>
      state.turn === 1
      && state.jelly[31] === 0
      && state.jelly[33] === 0
      && (state.jelly[32] ?? 0) <= 1
      && state.jelly[8] === 1
      && state.frosting[22] === 1
      && metric(state, 'jellyCleared') >= 3
      && metric(state, 'frostingRemoved') >= 1
      && state.features.licoriceSquares[56] === true
      && state.marmalade[57] === 1
      && state.features.sugarChests[0]?.cell === 58
      && state.features.sugarChests[0].layers === 1
      && state.features.sugarChests[0].removed === false
      && candyAt(state, 60)?.locked === true
      && candyAt(state, 54)?.special === 'horizontal'
      && candyAt(state, 55)?.special === 'wrapped'
      && candyAt(state, 70)?.color === 'orange'
      && candyAt(state, 71)?.color === 'purple',
    ),
  }),
  referenceLevel('score-targets-3', {
    title: 'Score targets 3',
    description: 'Low three-tier score targets reached by one jelly-clearing match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 3 }],
    scoreTargets: [10, 20, 30],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    initialBoard: standardBoard(),
    smoke: standardSmoke('One match reaches all three score stars and completes the jelly objective.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && state.score >= 30
      && state.stars === 3,
    ),
  }),

  // Game modes.
  referenceLevel('mode-light-up', {
    title: 'Light up mode',
    description: 'Light up objective clears jelly under the matched cells.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 3 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    initialBoard: standardBoard(),
    smoke: standardSmoke('Red match clears all three single-layer jelly cells.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && metric(state, 'jellyCleared') >= 3,
    ),
  }),
  referenceLevel('mode-order', {
    title: 'Order mode',
    description: 'Order item 1 collects three red candies from one match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Order',
    objectives: [{ type: 'ORDER', item: 1, amount: 3 }],
    initialBoard: standardBoard(),
    smoke: standardSmoke('Red match collects the three red candies required by the order.', state =>
      state.status === 'won'
      && state.orders[0]?.remaining === 0
      && metric(state, 'orderItemsCollected') >= 3,
    ),
  }),
  referenceLevel('mode-jelly-order', {
    title: 'Jelly Order mode',
    description: 'Combined jelly and red-candy order objectives completed by one match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Jelly Order',
    objectives: [{ type: 'JELLY', amount: 3 }, { type: 'ORDER', item: 1, amount: 3 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    initialBoard: standardBoard(),
    smoke: standardSmoke('Red match clears the jelly and collects the red order together.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && state.orders[0]?.remaining === 0,
    ),
  }),
  referenceLevel('mode-drop-down', {
    title: 'Drop down mode',
    description: 'Drop down ingredient above an empty bottom cell falls and is collected after the match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Drop down',
    objectives: [{ type: 'INGREDIENTS', amount: 1 }],
    ingredients: [{ cell: 67, kind: 'gummi' }],
    initialBoard: standardBoard({ 67: 'I', 76: null }),
    smoke: standardSmoke('Red match triggers gravity so the gummi ingredient drops to the bottom row.', state =>
      state.status === 'won'
      && metric(state, 'ingredientsCollected') >= 1,
    ),
  }),
  referenceLevel('mode-order-drop-down', {
    title: 'Order Drop Down mode',
    description: 'Red order and one dropped ingredient completed by the same match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Order Drop Down',
    objectives: [{ type: 'ORDER', item: 1, amount: 3 }, { type: 'INGREDIENTS', amount: 1 }],
    ingredients: [{ cell: 67, kind: 'gummi' }],
    initialBoard: standardBoard({ 67: 'I', 76: null }),
    smoke: standardSmoke('Red match collects the red order while the ingredient falls to the bottom.', state =>
      state.status === 'won'
      && state.orders[0]?.remaining === 0
      && metric(state, 'ingredientsCollected') >= 1,
    ),
  }),
  referenceLevel('mode-jelly-drop-down', {
    title: 'Jelly Drop down mode',
    description: 'Jelly under the match plus one dropped ingredient completed together.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Jelly Drop down',
    objectives: [{ type: 'JELLY', amount: 3 }, { type: 'INGREDIENTS', amount: 1 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    ingredients: [{ cell: 67, kind: 'gummi' }],
    initialBoard: standardBoard({ 67: 'I', 76: null }),
    smoke: standardSmoke('Red match clears the jelly while the ingredient drops to the bottom.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && metric(state, 'ingredientsCollected') >= 1,
    ),
  }),
  referenceLevel('mode-rainbow-rapids', {
    title: 'Rainbow Rapids mode',
    description: 'Frosting on the Rainbow Rapids path is hit by the adjacent match to advance progress.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Rainbow Rapids',
    objectives: [{ type: 'RAINBOW_RAPIDS', amount: 1 }],
    frosting: layer(BOARD_ROWS, BOARD_COLUMNS, [[22, 1]]),
    rainbowRapids: { path: [22, 13, 4], faucet: 22, mold: 4, target: 1 },
    initialBoard: standardBoard({ 22: null }),
    smoke: standardSmoke('Match hits frosting on the path and fills the first Rainbow Rapids target.', state =>
      state.status === 'won'
      && (state.features.rainbowRapids?.progress ?? 0) >= 1
      && metric(state, 'rainbowRapidsProgress') >= 1,
    ),
  }),
  referenceLevel('mode-rainbow-rapids-order', {
    title: 'Rainbow Rapids Order mode',
    description: 'Red order and Rainbow Rapids path cells cleared by one match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Rainbow Rapids Order',
    objectives: [{ type: 'ORDER', item: 1, amount: 3 }, { type: 'RAINBOW_RAPIDS', amount: 1 }],
    rainbowRapids: { path: [31, 32, 33], faucet: 31, mold: 33, target: 1 },
    initialBoard: standardBoard(),
    smoke: standardSmoke('Red match clears path cells and collects the red order.', state =>
      state.status === 'won'
      && state.orders[0]?.remaining === 0
      && (state.features.rainbowRapids?.progress ?? 0) >= 1
      && metric(state, 'rainbowRapidsProgress') >= 1,
    ),
  }),
  referenceLevel('mode-rainbow-rapids-jelly', {
    title: 'Rainbow Rapids Jelly mode',
    description: 'Jelly under matched path cells clears alongside Rainbow Rapids progress.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Rainbow Rapids Jelly',
    objectives: [{ type: 'JELLY', amount: 3 }, { type: 'RAINBOW_RAPIDS', amount: 1 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[31, 1], [32, 1], [33, 1]]),
    rainbowRapids: { path: [31, 32, 33], faucet: 31, mold: 33, target: 1 },
    initialBoard: standardBoard(),
    smoke: standardSmoke('Red match clears jelly and advances Rainbow Rapids on the same cells.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && (state.features.rainbowRapids?.progress ?? 0) >= 1
      && metric(state, 'rainbowRapidsProgress') >= 1,
    ),
  }),
  referenceLevel('mode-rainbow-rapids-drop-down', {
    title: 'Rainbow Rapids Drop Down mode',
    description: 'Ingredient drop and Rainbow Rapids path progress completed by one match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Rainbow Rapids Drop Down',
    objectives: [{ type: 'RAINBOW_RAPIDS', amount: 1 }, { type: 'INGREDIENTS', amount: 1 }],
    rainbowRapids: { path: [31, 32, 33], faucet: 31, mold: 33, target: 1 },
    ingredients: [{ cell: 67, kind: 'gummi' }],
    initialBoard: standardBoard({ 67: 'I', 76: null }),
    smoke: standardSmoke('Red match advances Rainbow Rapids while the ingredient drops to the bottom.', state =>
      state.status === 'won'
      && (state.features.rainbowRapids?.progress ?? 0) >= 1
      && metric(state, 'rainbowRapidsProgress') >= 1
      && metric(state, 'ingredientsCollected') >= 1,
    ),
  }),

  // Specials.
  referenceLevel('special-striped', {
    title: 'Striped candy',
    description: 'A horizontal striped candy matched in its own colour clears its entire row of jelly.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 9 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [
      [27, 1], [28, 1], [29, 1], [30, 1], [31, 1], [32, 1], [33, 1], [34, 1], [35, 1],
    ]),
    initialBoard: standardBoard({ 32: 'rH' }),
    smoke: standardSmoke('Matched striped candy activates and clears the whole third row of jelly.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && metric(state, 'specialsActivated') >= 1,
    ),
  }),
  referenceLevel('special-wrapped', {
    title: 'Wrapped candy',
    description: 'A wrapped candy matched in its own colour clears a 3x3 ring of jelly.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 9 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [
      [22, 1], [23, 1], [24, 1], [31, 1], [32, 1], [33, 1], [40, 1], [41, 1], [42, 1],
    ]),
    initialBoard: standardBoard({ 32: 'rW' }),
    smoke: standardSmoke('Matched wrapped candy activates and clears the 3x3 jelly block.', state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && metric(state, 'specialsActivated') >= 1,
    ),
  }),
  referenceLevel('special-color-bomb', {
    title: 'Color bomb',
    description: 'A color bomb swapped with an ordinary blue candy clears every blue candy.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Light up',
    objectives: [{ type: 'JELLY', amount: 2 }],
    jelly: layer(BOARD_ROWS, BOARD_COLUMNS, [[1, 1], [9, 1]]),
    initialBoard: buildBoard(BOARD_ROWS, BOARD_COLUMNS, { 32: 'rB' }),
    smoke: smoke('Swaps the color bomb with the adjacent blue candy and clears blue jelly cells.', [[32, 33]], state =>
      state.status === 'won'
      && state.jellyRemaining === 0
      && metric(state, 'jellyCleared') >= 2
      && metric(state, 'specialsActivated') >= 1,
    ),
  }),
  referenceLevel('special-fish', {
    title: 'Fish candy',
    description: 'A fish candy swapped with an adjacent ordinary candy activates and clears a target.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    initialBoard: buildBoard(BOARD_ROWS, BOARD_COLUMNS, { 32: 'rF' }),
    smoke: smoke('Swaps the fish candy with an adjacent blue candy to activate it.', [[32, 33]], state =>
      state.turn === 1
      && metric(state, 'specialsActivated') >= 1,
    ),
  }),

  // Board features and blockers.
  referenceLevel('order-lock', {
    title: 'Order lock',
    description: 'A 2x2 order lock unlocks when its red-candy order is fulfilled outside the lock.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    orderLocks: [{ x: 0, y: 0, width: 2, height: 2, item: 1, quantity: 2 }],
    initialBoard: standardBoard({ 0: null, 1: null, 9: null, 10: null }),
    smoke: standardSmoke('Red match outside the lock unlocks it.', state =>
      state.features.orderLocks[0]?.unlocked === true
      && metric(state, 'orderLocksUnlocked') >= 1,
    ),
  }),
  referenceLevel('sugar-chest', {
    title: 'Sugar chest',
    description: 'Clearing a sugar-key candy removes the layer from the sugar chest.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    sugarChests: [{ cell: 0, layers: 1 }],
    candyModifiers: [{ cell: 32, modifier: 'sugar-key' }],
    initialBoard: standardBoard({ 0: null, 32: 'rK' }),
    smoke: standardSmoke('The matched sugar-key candy opens the single-layer sugar chest.', state =>
      state.features.sugarChests[0]?.removed === true
      && metric(state, 'sugarKeysCollected') >= 1
      && metric(state, 'sugarChestsRemoved') >= 1,
    ),
  }),
  referenceLevel('magic-mixer', {
    title: 'Magic mixer',
    description: 'An adjacent match hits the magic mixer; its spawn timer then adds one chocolate.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    magicMixers: [{
      cell: 30,
      hits: 2,
      interval: 2,
      elements: ['chocolate'],
      amount: 1,
      turnsSinceSpawn: 1,
    }],
    initialBoard: standardBoard({ 30: null }),
    smoke: standardSmoke('Adjacent red match hits the mixer once and reaches its spawn interval.', state =>
      state.features.magicMixers[0]?.hits === 1
      && metric(state, 'mixerHits') >= 1
      && metric(state, 'mixerSpawned') >= 1,
    ),
  }),
  referenceLevel('color-cannon', {
    title: 'Color cannon',
    description: 'An adjacent match fires the color cannon into the empty cell directly below it.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    cannons: [{ cell: 0, ammo: ['blue'] }],
    initialBoard: standardBoard({ 0: null, 9: null }),
    smoke: standardSmoke('The turn fires a blue candy into the empty cell below the cannon.', state =>
      (state.features.cannons[0]?.spawned ?? 0) >= 1
      && metric(state, 'cannonsSpawned') >= 1
      && candyAt(state, 9)?.color === 'blue',
    ),
  }),
  referenceLevel('conveyor-belt', {
    title: 'Conveyor belt',
    description: 'A four-gate conveyor cycle moves candies after a match elsewhere on the board.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    gates: [
      { from: 0, to: 1, direction: 1 },
      { from: 1, to: 2, direction: 1 },
      { from: 2, to: 3, direction: 1 },
      { from: 3, to: 0, direction: 3 },
    ],
    initialBoard: standardBoard(),
    smoke: standardSmoke('The end-of-turn conveyor cycle reports moved pieces.', state =>
      state.features.gates.length === 4
      && metric(state, 'conveyorMoves') >= 1,
    ),
  }),
  referenceLevel('teleporter', {
    title: 'Teleporter',
    description: 'A lone candy on one portal endpoint crosses to the empty paired endpoint after the turn.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    portals: [{ a: 0, b: 8 }],
    initialBoard: standardBoard({ 8: null }),
    smoke: standardSmoke('The lone candy moves from portal endpoint 0 to empty endpoint 8.', state =>
      metric(state, 'portalsUsed') >= 1
      && (state.features.portals[0]?.uses ?? 0) >= 1
      && state.board[0] === null
      && state.board[8] !== null,
    ),
  }),
  referenceLevel('sour-skull', {
    title: 'Sour skull',
    description: 'An adjacent match hits the sour skull once and sends it to its alternate pedestal.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    skulls: [{ cell: 40, pedestals: [40, 44], hits: 2 }],
    initialBoard: standardBoard({ 40: null, 44: null }),
    smoke: standardSmoke('Adjacent red match damages the skull and jumps it to pedestal 44.', state =>
      state.features.skulls[0]?.hits === 1
      && state.features.skulls[0].cell === 44
      && metric(state, 'skullMoved') >= 1,
    ),
  }),
  referenceLevel('candy-cobra', {
    title: 'Candy cobra',
    description: 'At full charge the cobra clears the candies on its path to the basket.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    cobras: [{
      cell: 40,
      charge: 4,
      maxCharge: 5,
      basket: 44,
      path: [41, 42, 43, 44],
    }],
    initialBoard: standardBoard({ 40: null }),
    smoke: standardSmoke('Adjacent red match charges the cobra to maximum and clears its path.', state =>
      state.features.cobras[0]?.done === true
      && metric(state, 'cobrasActivated') >= 1,
    ),
  }),
  referenceLevel('wonderful-wrapper', {
    title: 'Wonderful wrapper',
    description: 'A single-tile red-ribbon wrapper reveals a wrapped candy when hit by a red match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    wrappers: [{
      cells: [40],
      ribbons: ['red'],
      revealSpecial: 'wrapped',
      revealColor: 'red',
    }],
    initialBoard: standardBoard({ 40: null }),
    smoke: standardSmoke('The red match hits the wrapper, removing it and revealing a wrapped candy at cell 40.', state =>
      state.features.wrappers[0]?.removed === true
      && state.features.wrappers[0].revealedSpecial === 'wrapped'
      && metric(state, 'wrappersRevealed') >= 1
      && candyAt(state, 40)?.special === 'wrapped',
    ),
  }),
  referenceLevel('multi-frosting', {
    title: 'Multi-layer frosting',
    description: 'A two-layer frosting cell adjacent to a match loses exactly one layer.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    frosting: layer(BOARD_ROWS, BOARD_COLUMNS, [[22, 2]]),
    initialBoard: standardBoard({ 22: null }),
    smoke: standardSmoke('The adjacent match reduces frosting at cell 22 from two layers to one.', state =>
      state.frosting[22] === 1
      && metric(state, 'frostingRemoved') >= 1,
    ),
  }),
  referenceLevel('licorice-lock', {
    title: 'Licorice lock',
    description: 'An adjacent match removes the licorice lock from the existing candy.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    licoriceLocks: [22],
    initialBoard: standardBoard({ 22: 'gX' }),
    smoke: standardSmoke('The adjacent match unlocks the candy at cell 22.', state =>
      candyAt(state, 22)?.locked === false
      && metric(state, 'licoriceLocksRemoved') >= 1,
    ),
  }),
  referenceLevel('licorice-square', {
    title: 'Licorice square',
    description: 'An adjacent match removes the licorice square blocker.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    licoriceSquares: [22],
    initialBoard: standardBoard({ 22: null }),
    smoke: standardSmoke('The adjacent match clears the licorice square at cell 22.', state =>
      state.features.licoriceSquares[22] === false
      && metric(state, 'licoriceSquaresRemoved') >= 1,
    ),
  }),
  referenceLevel('marmalade', {
    title: 'Marmalade',
    description: 'An adjacent match removes the marmalade overlay from its candy.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    marmalade: layer(BOARD_ROWS, BOARD_COLUMNS, [[22, 1]]),
    initialBoard: standardBoard(),
    smoke: standardSmoke('The adjacent match strips marmalade from cell 22.', state =>
      state.marmalade[22] === 0
      && metric(state, 'marmaladeRemoved') >= 1,
    ),
  }),
  referenceLevel('cake-bomb', {
    title: 'Cake bomb',
    description: 'A single-layer 2x2 cake bomb explodes when an adjacent match hits it.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    cakeBombs: [{ cells: [42, 43, 51, 52], layers: 1 }],
    initialBoard: standardBoard({ 42: null, 43: null, 51: null, 52: null }),
    smoke: standardSmoke('The adjacent red match detonates the cake bomb.', state =>
      state.features.cakeBombs[0]?.removed === true
      && metric(state, 'cakeBombsExploded') >= 1,
    ),
  }),
  referenceLevel('candy-bomb', {
    title: 'Candy bomb',
    description: 'A candy bomb cleared in a match is defused without losing the level.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    candyBombs: [{ cell: 32, countdown: 3 }],
    initialBoard: standardBoard(),
    smoke: standardSmoke('The matched candy bomb at cell 32 is cleared while the level stays in play.', state =>
      metric(state, 'candyBombsCleared') >= 1
      && state.status === 'playing',
    ),
  }),
  referenceLevel('falling-icing', {
    title: 'Falling icing',
    description: 'A hit two-layer falling icing drops into the empty playable cell beneath it and loses one layer.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    fallingIcing: [{ cell: 22, layers: 2 }],
    initialBoard: buildBoard(BOARD_ROWS, BOARD_COLUMNS, { 22: null, 31: null, 23: 'r' }),
    smoke: smoke('Swaps 25 and 16 to hit the icing with the row-two match, then the icing falls to cell 31.', [[25, 16]], state =>
      state.turn === 1
      && state.features.fallingIcing[0]?.layers === 1
      && state.features.fallingIcing[0].cell === 31
      && metric(state, 'fallingIcingMoved') >= 1,
    ),
  }),
  referenceLevel('mall-o-matic', {
    title: 'Mall-o-matic gummy rope',
    description: 'A two-layer gummy rope loses one layer when adjacent to a match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    tileGroups: [{ type: 'gummyRope', cells: [42, 43, 44], layers: 2 }],
    initialBoard: standardBoard({ 42: null, 43: null, 44: null }),
    smoke: standardSmoke('The adjacent red match hits the gummy rope once, leaving one layer.', state => {
      const group = state.features.tileGroups[0]
      return group?.type === 'gummyRope'
        && group.layers === 1
        && metric(state, 'tileGroupHits') >= 1
    }),
  }),
  referenceLevel('citrus-chew', {
    title: 'Citrus chew heavy layered',
    description: 'A two-layer 2x2 heavy layered tile group loses one layer when adjacent to a match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    tileGroups: [{ type: 'heavyLayered', cells: [42, 43, 51, 52], layers: 2 }],
    initialBoard: standardBoard({ 42: null, 43: null, 51: null, 52: null }),
    smoke: standardSmoke('The adjacent red match hits the heavy layered group once, leaving one layer.', state => {
      const group = state.features.tileGroups[0]
      return group?.type === 'heavyLayered'
        && group.layers === 1
        && metric(state, 'tileGroupHits') >= 1
    }),
  }),
  referenceLevel('color-cluster', {
    title: 'Color cluster',
    description: 'A red match adjacent to the red quadrant removes only the red color-cluster piece.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    tileGroups: [{
      type: 'colorCluster',
      cells: [42, 43, 51, 52],
      colors: ['red', 'blue', 'green', 'yellow'],
    }],
    initialBoard: standardBoard({ 42: null, 43: null, 51: null, 52: null }),
    smoke: standardSmoke('The adjacent red match clears the red piece of the color cluster.', state => {
      const group = state.features.tileGroups[0]
      return group?.type === 'colorCluster'
        && group.pieces.some(piece => piece.cell === 42 && piece.removed)
        && metric(state, 'colorClusterPieces') >= 1
    }),
  }),
  referenceLevel('sprinks-nest', {
    title: 'Sprinks nest',
    description: 'A strength-one 2x2 nest hatches and is removed when hit by an adjacent match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    tileGroups: [{ type: 'nest', cells: [42, 43, 51, 52], strength: 1 }],
    initialBoard: standardBoard({ 42: null, 43: null, 51: null, 52: null }),
    smoke: standardSmoke('The adjacent red match breaks the nest, hatching and removing it.', state => {
      const group = state.features.tileGroups[0]
      return group?.type === 'nest'
        && group.hatched === true
        && group.removed === true
        && metric(state, 'nestsHatched') >= 1
    }),
  }),

  // Candy modifiers and objectives.
  referenceLevel('lucky-candy', {
    title: 'Lucky candy',
    description: 'A matched lucky candy decrements the wrapped-candy order without clearing a wrapped candy.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Order',
    objectives: [{ type: 'ORDER', item: 7, amount: 1 }],
    candyModifiers: [{ cell: 32, modifier: 'lucky' }],
    initialBoard: standardBoard({ 31: 'b', 32: 'bL', 33: 'r', 24: 'b' }),
    smoke: standardSmoke('The blue match clears the lucky candy and completes the wrapped-candy order.', state =>
      state.status === 'won'
      && state.orders[0]?.remaining === 0
      && metric(state, 'luckyCollected') >= 1,
    ),
  }),
  referenceLevel('chameleon-candy', {
    title: 'Chameleon candy',
    description: 'A chameleon candy outside the match changes colour at the end of the turn.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    candyModifiers: [{ cell: 70, modifier: 'chameleon' }],
    initialBoard: standardBoard({ 70: 'rC' }),
    smoke: standardSmoke('The successful red match changes the untouched chameleon candy from red.', state =>
      metric(state, 'chameleonChanged') >= 1
      && candyAt(state, 70)?.color !== 'red',
    ),
  }),
  referenceLevel('mystery-candy', {
    title: 'Mystery candy',
    description: 'A matched mystery candy resolves its deterministic good or bad outcome.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    candyModifiers: [{ cell: 32, modifier: 'mystery' }],
    initialBoard: standardBoard({ 32: 'rM' }),
    smoke: standardSmoke('The red match clears the mystery candy and resolves one mystery outcome.', state =>
      metric(state, 'mysteryGood') + metric(state, 'mysteryBad') >= 1,
    ),
  }),
  referenceLevel('time-candy', {
    title: 'Time candy',
    description: 'A matched time candy adds fifteen seconds while the turn still costs ten.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    timeLimit: 30,
    candyModifiers: [{ cell: 32, modifier: 'time' }],
    initialBoard: standardBoard({ 32: 'rT' }),
    smoke: standardSmoke('The time candy leaves the clock above its thirty-second starting value.', state =>
      (state.timeRemaining ?? 0) > 30
      && metric(state, 'timeCandyCollected') >= 1,
    ),
  }),
  referenceLevel('extra-moves-candy', {
    title: 'Extra moves candy',
    description: 'A matched extra-moves candy adds three moves to the two-move debug budget.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    moveLimit: 2,
    candyModifiers: [{ cell: 32, modifier: 'extra-moves' }],
    initialBoard: standardBoard({ 32: 'rE' }),
    smoke: standardSmoke('The extra-moves candy leaves at least four remaining moves.', state =>
      state.moves >= 4
      && metric(state, 'extraMovesCollected') >= 1,
    ),
  }),
  referenceLevel('candy-frog', {
    title: 'Candy frog',
    description: 'A fed active frog eats an adjacent match, reaches its stomach size and finishes.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    frog: { cell: 40, stomachSize: 2, fed: 1, active: true },
    initialBoard: standardBoard({ 40: null }),
    smoke: standardSmoke('The adjacent red match feeds the frog to its stomach size and activates it.', state =>
      state.features.frog?.done === true
      && metric(state, 'frogActivated') >= 1,
    ),
  }),
  referenceLevel('moonstruck-odus', {
    title: 'Moonstruck Odus',
    description: 'Owl mode triggers Moonstruck on the first successful turn and clears orange candies.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    ...LIGHT_UP_FAR_JELLY,
    weights: [1, 1, 1, 1, 0, 1],
    owlMode: true,
    moonstruck: { initialMovesUntil: 0, duration: 5, colorToRemove: 'orange' },
    initialBoard: standardBoard({ 0: 'o', 8: 'o', 72: 'o' }),
    smoke: standardSmoke('The first successful turn triggers Moonstruck and clears the orange candies.', state =>
      state.features.moonstruck?.active === true
      && metric(state, 'moonstruckTriggered') >= 1
      && metric(state, 'moonstruckCleared') >= 1,
    ),
  }),
  referenceLevel('ingredient-drop', {
    title: 'Ingredient drop',
    description: 'A sprinks ingredient above an empty bottom cell drops and is collected after the match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Drop down',
    objectives: [{ type: 'INGREDIENTS', amount: 1 }],
    ingredients: [{ cell: 67, kind: 'sprinks' }],
    initialBoard: standardBoard({ 67: 'S', 76: null }),
    smoke: standardSmoke('The red match triggers gravity so the sprinks ingredient falls to the bottom row.', state =>
      state.status === 'won'
      && metric(state, 'ingredientsCollected') >= 1,
    ),
  }),
  referenceLevel('order-items', {
    title: 'Order items',
    description: 'Order item 7 counts a wrapped candy cleared directly by a red match.',
    rows: BOARD_ROWS,
    columns: BOARD_COLUMNS,
    gameModeName: 'Order',
    objectives: [{ type: 'ORDER', item: 7, amount: 1 }],
    initialBoard: standardBoard({ 32: 'rW' }),
    smoke: standardSmoke('The red match clears the wrapped candy and completes the wrapped-candy order.', state =>
      state.status === 'won'
      && state.orders[0]?.remaining === 0
      && metric(state, 'orderItemsCollected') >= 1,
    ),
  }),
]

export function getReferenceDebugLevel(id: string): ReferenceDebugLevel | undefined {
  const normalized = id.startsWith('ref-') ? id : `ref-${id}`
  return REFERENCE_DEBUG_LEVELS.find(level => level.id === normalized)
}
