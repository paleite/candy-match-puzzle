import { levels, type Level } from '../levels/schema'
import { groups, footprint, type Special } from './specials'
export const size = 8
export const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type Color = typeof colors[number]
export type Candy = { id: number; color: Color; special?: Special; licorice?: true }
export type Board = readonly (Candy | null)[]
export type Game = { board: Board; level: Level; jelly: readonly number[]; frosting: readonly number[]; chocolate: readonly boolean[]; overlay: readonly number[]; seed: number; nextId: number; moves: number; remaining: number; status: 'playing' | 'won' | 'lost' | 'failed' }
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
function weightedColor(value: number, weights: Level['weights']): Color {
  let threshold = value * weights.reduce((sum, weight) => sum + weight, 0)
  for (const [index, weight] of weights.entries()) { threshold -= weight; if (threshold < 0) return colors[index]! }
  return colors[colors.length - 1]!
}
function refill(game: Game): Game {
  const board = [...game.board]
  const { topology } = game.level
  let seed = game.seed
  let nextId = game.nextId
  const priority = { vertical: 0, diagonal: 1, portal: 2 }
  const edges = [...topology.edges].sort((a, b) => priority[a.kind] - priority[b.kind] || b.destination - a.destination || a.source - b.source)
  for (let pass = 0; pass < 4096; pass++) {
    if (topology.playable.every((playable, index) => !playable || game.frosting[index]! > 0 || game.chocolate[index] || !!board[index])) return { ...game, board, seed, nextId }
    const reserved = new Set<number>()
    const transfers = edges.filter(edge => {
      if (game.overlay[edge.source]! > 0 || game.frosting[edge.destination]! > 0 || game.chocolate[edge.destination] || !board[edge.source] || board[edge.destination] || reserved.has(edge.source) || reserved.has(edge.destination)) return false
      reserved.add(edge.source); reserved.add(edge.destination)
      return true
    })
    for (const edge of transfers) { board[edge.destination] = board[edge.source] ?? null; board[edge.source] = null }
    let spawned = false
    for (const index of topology.dispensers) {
      if (board[index] || game.frosting[index]! > 0 || game.chocolate[index]) continue
      const [value, next] = random(seed)
      seed = next
      board[index] = { id: nextId++, color: weightedColor(value, game.level.weights) }
      spawned = true
    }
    if (!transfers.length && !spawned) return { ...game, board, seed, nextId }
  }
  return { ...game, board, seed, nextId, status: 'failed' }
}
function shuffle(game: Game): Game {
  let seed = game.seed
  for (let attempt = 0; attempt < 100; attempt++) {
    const board = [...game.board]
    const eligible = board.flatMap((candy, index) => candy && !candy.special && !candy.licorice && !game.overlay[index] ? [index] : [])
    for (let position = eligible.length - 1; position > 0; position--) {
      const index = eligible[position]!
      const [value, next] = random(seed)
      seed = next
      const target = eligible[Math.floor(value * (position + 1))]!
      const candy = board[index] ?? null
      board[index] = board[target] ?? null
      board[target] = candy
    }
    if (!matches(board).size && hasMove(board)) return { ...game, board, seed }
  }
  return { ...game, seed, status: 'failed' }
}
export function createGame(seed: number, level: Level = levels[0]!): Game {
  let game: Game = { board: Array<Candy | null>(size * size).fill(null), level, jelly: [...level.jelly], frosting: [...level.frosting], chocolate: [...level.chocolate], overlay: [...level.overlay], seed: seed >>> 0, nextId: 1, moves: level.moves, remaining: level.targetCount, status: 'playing' }
  for (let attempt = 0; attempt < 100; attempt++) {
    game = refill({ ...game, board: Array<Candy | null>(size * size).fill(null) })
    const board = game.board.map((candy, index) => candy && level.licorice[index] ? { ...candy, licorice: true as const } : candy)
    if (game.status !== 'failed' && !matches(board).size && hasMove(board)) return { ...game, board }
  }
  // Construct a match-free board directly if random generation is exhausted.
  const board: (Candy | null)[] = []
  for (let index = 0; index < size * size; index++) {
    if (!level.topology.playable[index] || level.frosting[index]! > 0 || level.chocolate[index]) { board.push(null); continue }
    const candidates = colors.filter(color => !(index % size >= 2 && board[index - 1]?.color === color && board[index - 2]?.color === color) && !(index >= size * 2 && board[index - size]?.color === color && board[index - size * 2]?.color === color) && !(index >= size && index % size > 0 && [index - 1, index - size, index - size - 1].every(cell => board[cell]?.color === color)))
    const [value, next] = random(game.seed)
    game = { ...game, seed: next, nextId: game.nextId + 1 }
    board.push({ id: game.nextId - 1, color: candidates[Math.floor(value * candidates.length)]!, ...(level.licorice[index] ? { licorice: true as const } : {}) })
  }
  game = { ...game, board }
  return hasMove(board) ? game : shuffle(game)
}
export function move(game: Game, first: number, second: number): MoveResult {
  const direct = first === second && !!game.board[first]?.special
  if (game.overlay[first]! > 0 || game.overlay[second]! > 0 || game.status !== 'playing' || (!direct && !adjacent(first, second)) || !game.board[first] || !game.board[second]) return { game, frames: [] }
  const board = swap(game.board, first, second)
  const activation = [...new Set([first, second])].filter(index => board[index]?.special)
  if (!matches(board).size && !activation.length) return { game, frames: [board, game.board] }
  let current: Game = { ...game, board, moves: game.moves - 1 }
  const frames: Board[] = [board]
  let chocolateRemoved = false
  let delayed: { id: number; radius: number }[] = []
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
    const nextDelayed: typeof delayed = []
    const working = [...current.board]
    let seed = current.seed
    const area = (anchor: number, radius: number, cross = false) => working.forEach((candy, index) => {
      if (!candy && !current.frosting[index] && !current.chocolate[index]) return
      const row = Math.abs(Math.floor(index / size) - Math.floor(anchor / size))
      const column = Math.abs(index % size - anchor % size)
      if (cross ? row <= radius || column <= radius : row <= radius && column <= radius) cleared.add(index)
    })
    const fish = (anchor: number, effect?: Special) => {
      const available = working.flatMap((candy, index) => candy && index !== anchor && !cleared.has(index) ? [index] : [])
      const objectives = available.filter(index => current.jelly[index]! > 0 || (current.remaining > 0 && working[index]?.color === current.level.targetColor))
      const candidates = objectives.length ? objectives : available
      if (!candidates.length) return
      const [value, next] = random(seed)
      seed = next
      const target = candidates[Math.floor(value * candidates.length)]!
      cleared.add(target)
      if (effect === 'wrapped') area(target, 1)
      else if (effect) for (const hit of footprint(working, size, target, effect)) cleared.add(hit)
    }
    for (const pending of delayed) {
      const anchor = working.findIndex(candy => candy?.id === pending.id)
      if (anchor >= 0) { activated.add(anchor); area(anchor, pending.radius) }
    }
    if (wave === 0 && activation.length === 2) {
      const left = working[first]!, right = working[second]!
      const stripe = (special: Special | undefined) => special === 'horizontal' || special === 'vertical'
      activated.add(first); activated.add(second)
      if (left.special === 'bomb' && right.special === 'bomb') working.forEach((candy, index) => { if (candy) cleared.add(index) })
      else if (left.special === 'bomb' || right.special === 'bomb') {
        const partner = left.special === 'bomb' ? right : left
        let count = 0
        working.forEach((candy, index) => {
          if (!candy || candy.color !== partner.color || activated.has(index)) return
          working[index] = { ...candy, special: stripe(partner.special) ? (count++ % 2 ? 'vertical' : 'horizontal') : partner.special }
          cleared.add(index)
        })
      } else if (left.special === 'fish' || right.special === 'fish') {
        const partner = left.special === 'fish' ? right.special : left.special
        for (let count = 0; count < 3; count++) fish(second, partner === 'fish' ? undefined : partner)
      } else if (left.special === 'wrapped' && right.special === 'wrapped') {
        area(second, 2)
        nextDelayed.push({ id: right.id, radius: 2 })
      } else area(second, left.special === 'wrapped' || right.special === 'wrapped' ? 1 : 0, true)
    }
    for (const index of cleared) {
      const candy = working[index]
      if (!candy?.special || activated.has(index) || current.overlay[index]! > 0) continue
      activated.add(index)
      const targetColor = wave === 0 && !direct && activation.includes(index) ? current.board[index === first ? second : first]?.color : colors.reduce((best, color) => current.board.filter(item => item?.color === color).length > current.board.filter(item => item?.color === best).length ? color : best, colors[0] as Color)
      if (candy.special === 'fish') fish(index)
      else if (candy.special === 'wrapped') area(index, 1)
      else if (candy.special === 'horizontal' || candy.special === 'vertical') {
        for (let target = 0; target < working.length; target++) if (current.level.topology.playable[target] && (candy.special === 'horizontal' ? Math.floor(target / size) === Math.floor(index / size) : target % size === index % size)) cleared.add(target)
      } else for (const hit of footprint(working, size, index, candy.special, targetColor)) cleared.add(hit)
      if (candy.special === 'wrapped') nextDelayed.push({ id: candy.id, radius: 1 })
    }
    if (!cleared.size) {
      if (!chocolateRemoved && current.chocolate.some(Boolean)) {
        const candidates = current.board.flatMap((candy, index) => candy && !candy.special && !current.overlay[index] && [index - 1, index + 1, index - size, index + size].some(neighbor => adjacent(index, neighbor) && current.chocolate[neighbor]) ? [index] : [])
        if (candidates.length) {
          const [value, seed] = random(current.seed)
          const target = candidates[Math.floor(value * candidates.length)]!
          current = { ...current, seed, chocolate: current.chocolate.map((present, index) => present || index === target), board: current.board.map((candy, index) => index === target ? null : candy) }
          frames.push(current.board)
        }
      }
      current = { ...current, status: current.remaining === 0 && !current.jelly.some(Boolean) && !current.frosting.some(Boolean) ? 'won' : current.moves === 0 ? 'lost' : 'playing' }
      if (current.status === 'playing' && !hasMove(current.board)) {
        current = shuffle(current)
        frames.push(current.board)
      }
      return { game: current, frames }
    }
    const chocolate = current.chocolate.map((present, index) => {
      const hit = present && (cleared.has(index) || [index - 1, index + 1, index - size, index + size].some(neighbor => adjacent(index, neighbor) && cleared.has(neighbor)))
      if (hit) chocolateRemoved = true
      return present && !hit
    })
    const frostingHits = new Set<number>()
    for (const index of cleared) {
      if (current.frosting[index]! > 0) frostingHits.add(index)
      for (const neighbor of [index - 1, index + 1, index - size, index + size]) {
        if (adjacent(index, neighbor) && current.frosting[neighbor]! > 0) frostingHits.add(neighbor)
      }
    }
    const frosting = current.frosting.map((layers, index) => frostingHits.has(index) ? Math.max(0, layers - 1) : layers)
    const overlay = current.overlay.map((layers, index) => cleared.has(index) ? Math.max(0, layers - 1) : layers)
    for (const index of cleared) if (current.overlay[index]! > 0) { cleared.delete(index); created.delete(index) }
    const retained = new Set(nextDelayed.map(effect => effect.id))
    const remaining = Math.max(0, current.remaining - [...cleared].filter(index => !working[index]?.licorice && working[index]?.color === current.level.targetColor && !retained.has(working[index]!.id)).length)
    delayed = nextDelayed
    const jelly = current.jelly.map((layers, index) => cleared.has(index) ? Math.max(0, layers - 1) : layers)
    current = { ...current, seed, nextId, remaining, jelly, frosting, overlay, chocolate, board: working.map((candy, index) => created.get(index) ?? (candy && retained.has(candy.id) ? { ...candy, special: undefined } : cleared.has(index) ? null : candy)) }
    frames.push(current.board)
    current = refill(current)
    frames.push(current.board)
    if (current.status === 'failed') return { game: current, frames }
  }
  return { game: { ...current, status: 'failed' }, frames }
}
