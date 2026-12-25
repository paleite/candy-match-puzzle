export const size = 8
export const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type Color = typeof colors[number]
export type Candy = { id: number; color: Color }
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
  const result = new Set<number>()
  for (let index = 0; index < size * size; index++) {
    const candy = board[index]
    if (!candy) continue
    for (const stride of [1, size]) {
      const run = [index]
      for (let next = index + stride; next < size * size; next += stride) {
        if (stride === 1 && Math.floor(next / size) !== Math.floor(index / size)) break
        if (board[next]?.color !== candy.color) break
        run.push(next)
      }
      if (run.length >= 3) for (const cell of run) result.add(cell)
    }
  }
  return result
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
  return board.some((candy, index) => candy && [index + 1, index + size].some(target => adjacent(index, target) && matches(swap(board, index, target)).size > 0))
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
  if (game.status !== 'playing' || !adjacent(first, second) || !game.board[first] || !game.board[second]) return { game, frames: [] }
  const board = swap(game.board, first, second)
  if (!matches(board).size) return { game, frames: [board, game.board] }
  let current: Game = { ...game, board, moves: game.moves - 1 }
  const frames: Board[] = [board]
  for (let wave = 0; wave < 100; wave++) {
    const cleared = matches(current.board)
    if (!cleared.size) {
      current = { ...current, status: current.remaining === 0 ? 'won' : current.moves === 0 ? 'lost' : 'playing' }
      if (current.status === 'playing' && !hasMove(current.board)) {
        current = shuffle(current)
        frames.push(current.board)
      }
      return { game: current, frames }
    }
    const remaining = Math.max(0, current.remaining - [...cleared].filter(index => current.board[index]?.color === 'red').length)
    current = { ...current, remaining, board: current.board.map((candy, index) => cleared.has(index) ? null : candy) }
    frames.push(current.board)
    current = refill(current)
    frames.push(current.board)
  }
  return { game: { ...current, status: 'failed' }, frames }
}
