import { groups, footprint, type Special } from './specials'
export const size = 8
export const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type Color = typeof colors[number]
export type Candy = { id: number; color: Color; special?: Special }
export type Board = readonly (Candy | null)[]
export type Game = { board: Board; seed: number; nextId: number; moves: number; remaining: number; status: 'playing' | 'won' | 'lost' | 'failed' }
export type MoveResult = { game: Game; frames: Board[] }
function random(seed: number): [number, number] {
  const next = (seed + 0x6D2B79F5) >>> 0
  let value = Math.imul(next ^ (next >>> 15), next | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return [((value ^ (value >>> 14)) >>> 0) / 4294967296, next]
}
export function matches(board: Board): Set<number> {
  return new Set(groups(board, size).flatMap(group => group.cells))
}
function adjacent(first: number, second: number) {
  return Number.isInteger(first) && Number.isInteger(second) && first >= 0 && second >= 0 && first < size * size && second < size * size && Math.abs(first % size - second % size) + Math.abs(Math.floor(first / size) - Math.floor(second / size)) === 1
}
function swap(board: Board, first: number, second: number): Board {
  const copy = [...board]
  copy[first] = board[second] ?? null
  copy[second] = board[first] ?? null
  return copy
}
function hasMove(board: Board) {
  return board.some((candy, index) => candy && (candy.special || [index + 1, index + size].some(target => adjacent(index, target) && matches(swap(board, index, target)).size > 0)))
}
function refill(game: Game): Game {
  const board = [...game.board]
  let seed = game.seed
  let nextId = game.nextId
  for (let column = 0; column < size; column++) {
    let destination = size - 1
    for (let row = size - 1; row >= 0; row--) {
      const candy = board[row * size + column]
      if (candy) board[destination-- * size + column] = candy
    }
    while (destination >= 0) {
      const [value, next] = random(seed)
      seed = next
      board[destination-- * size + column] = { id: nextId++, color: colors[Math.floor(value * colors.length)]! }
    }
  }
  return { ...game, board, seed, nextId }
}
function shuffle(game: Game): Game {
  let seed = game.seed
  for (let attempt = 0; attempt < 100; attempt++) {
    const board = [...game.board]
    for (let index = board.length - 1; index > 0; index--) {
      const [value, next] = random(seed)
      seed = next
      const target = Math.floor(value * (index + 1))
      const candy = board[index] ?? null
      board[index] = board[target] ?? null
      board[target] = candy
    }
    if (!matches(board).size && hasMove(board)) return { ...game, board, seed }
  }
  return { ...game, seed, status: 'failed' }
}
export function createGame(seed: number): Game {
  let game: Game = { board: Array<Candy | null>(size * size).fill(null), seed: seed >>> 0, nextId: 1, moves: 25, remaining: 30, status: 'playing' }
  for (let attempt = 0; attempt < 100; attempt++) {
    game = refill({ ...game, board: Array<Candy | null>(size * size).fill(null) })
    if (!matches(game.board).size && hasMove(game.board)) return game
  }
  // Construct a match-free board directly if random generation is exhausted.
  const board: Candy[] = []
  for (let index = 0; index < size * size; index++) {
    const candidates = colors.filter(color => !(index % size >= 2 && board[index - 1]?.color === color && board[index - 2]?.color === color) && !(index >= size * 2 && board[index - size]?.color === color && board[index - size * 2]?.color === color))
    const [value, next] = random(game.seed)
    game = { ...game, seed: next, nextId: game.nextId + 1 }
    board.push({ id: game.nextId - 1, color: candidates[Math.floor(value * candidates.length)]! })
  }
  game = { ...game, board }
  return hasMove(board) ? game : shuffle(game)
}
export function move(game: Game, first: number, second: number): MoveResult {
  const direct = first === second && !!game.board[first]?.special
  if (game.status !== 'playing' || (!direct && !adjacent(first, second)) || !game.board[first] || !game.board[second]) return { game, frames: [] }
  const board = swap(game.board, first, second)
  const activation = [...new Set([first, second])].filter(index => board[index]?.special)
  if (!matches(board).size && !activation.length) return { game, frames: [board, game.board] }
  let current: Game = { ...game, board, moves: game.moves - 1 }
  const frames: Board[] = [board]
  for (let wave = 0; wave < 100; wave++) {
    const patterns = groups(current.board, size)
    const cleared = new Set(patterns.flatMap(group => group.cells))
    const created = new Map<number, Candy>()
    let nextId = current.nextId
    for (const group of patterns) {
      if (!group.special) continue
      const anchor = [...(wave === 0 ? [second, first] : []), ...group.intersections, ...group.cells].find(index => group.cells.includes(index) && !current.board[index]?.special)
      const candy = anchor === undefined ? null : current.board[anchor]
      if (anchor !== undefined && candy) created.set(anchor, { id: nextId++, color: candy.color, special: group.special })
    }
    if (wave === 0) for (const index of activation) cleared.add(index)
    const activated = new Set<number>()
    for (const index of cleared) {
      const candy = current.board[index]
      if (!candy?.special || activated.has(index)) continue
      activated.add(index)
      const targetColor = wave === 0 && !direct && activation.includes(index) ? current.board[index === first ? second : first]?.color : colors.reduce((best, color) => current.board.filter(item => item?.color === color).length > current.board.filter(item => item?.color === best).length ? color : best, colors[0] as Color)
      for (const hit of footprint(current.board, size, index, candy.special, targetColor)) cleared.add(hit)
    }
    if (!cleared.size) {
      current = { ...current, status: current.remaining === 0 ? 'won' : current.moves === 0 ? 'lost' : 'playing' }
      if (current.status === 'playing' && !hasMove(current.board)) {
        current = shuffle(current)
        frames.push(current.board)
      }
      return { game: current, frames }
    }
    const remaining = Math.max(0, current.remaining - [...cleared].filter(index => current.board[index]?.color === 'red').length)
    current = { ...current, nextId, remaining, board: current.board.map((candy, index) => created.get(index) ?? (cleared.has(index) ? null : candy)) }
    frames.push(current.board)
    current = refill(current)
    frames.push(current.board)
  }
  return { game: { ...current, status: 'failed' }, frames }
}
