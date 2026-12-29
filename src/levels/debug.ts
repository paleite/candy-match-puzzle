import type { BoosterInventory } from '../domain/boosters'
import type { Board, Candy, Color, Game } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { deriveItemRng } from '../domain/random'
import type { Special } from '../domain/specials'
import { type Level, LevelSchema } from './schema'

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
function assertMatchFree(board: Board): Board {
  for (const color of COLORS) {
    for (let index = 0; index < board.length; index++) {
      const occupant = board[index]
      if (!occupant || occupant.licorice || occupant.special === 'bomb' || isTemporaryWrapped(occupant) || occupant.color !== color) continue
      const row = Math.floor(index / 8), column = index % 8
      const at = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8 ? board[r * 8 + c] : null
      const same = (r: number, c: number) => {
        const other = at(r, c)
        return !!other && !other.licorice && other.special !== 'bomb' && !isTemporaryWrapped(other) && other.color === color
      }
      if (column <= 5 && same(row, column + 1) && same(row, column + 2)) throw new Error(`Debug board has a horizontal match at ${index}`)
      if (row <= 5 && same(row + 1, column) && same(row + 2, column)) throw new Error(`Debug board has a vertical match at ${index}`)
      if (row <= 6 && column <= 6 && same(row, column + 1) && same(row + 1, column) && same(row + 1, column + 1)) throw new Error(`Debug board has a square match at ${index}`)
    }
  }
  return board
}

export const DEBUG_LEVELS: readonly DebugLevel[] = [
  debugLevel('horizontal-striped', 'Horizontal Striped', 'Horizontal Striped', 'Row-clearing stripes with combo partners', assertMatchFree(horizontalStripedBoard)),
  debugLevel('vertical-striped', 'Vertical Striped', 'Vertical Striped', 'Column-clearing stripes with combo partners', assertMatchFree(verticalStripedBoard)),
  debugLevel('wrapped', 'Wrapped', 'Wrapped', 'Wrapped pairs and wrapped combos', assertMatchFree(wrappedBoard)),
  debugLevel('color-bomb', 'Color Bomb', 'Color Bomb', 'Color Bomb pairs and special combinations', assertMatchFree(colorBombBoard)),
  debugLevel('fish', 'Fish', 'Fish', 'Fish pairs and Fish combos', assertMatchFree(fishBoard)),
  debugLevel('hammer', 'Hammer', 'Hammer', 'Licorice swirls and settled candies for Hammer', assertMatchFree(hammerBoard), { licorice: hammerLicorice, boosters: boosterInventory('hammer') }),
  debugLevel('shuffle', 'Shuffle', 'Shuffle', 'Mixed-color board for testing Shuffle', assertMatchFree(shuffleBoard), { boosters: boosterInventory('shuffle') }),
  debugLevel('extra-moves', '+3 Moves', '+3 Moves', 'Two-move board for testing the +3 Moves booster', assertMatchFree(extraMovesBoard), { moves: 2, boosters: boosterInventory('extraMoves') }),
]

export function createDebugGame(debug: DebugLevel, seed: number = debug.level.seed): Game {
  return {
    board: debug.board.map(candy => candy ? { ...candy } : null),
    level: debug.level,
    jelly: [...debug.level.jelly],
    frosting: [...debug.level.frosting],
    chocolate: [...debug.level.chocolate],
    overlay: [...debug.level.overlay],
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
  }
}
