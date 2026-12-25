import type { Board } from './core'

export type Axis = 'horizontal' | 'vertical'

export function stripeCells(board: Board, size: number, anchor: number, axis: Axis): number[] {
  const cells = [anchor]
  const stride = axis === 'horizontal' ? 1 : size
  for (const direction of [-1, 1]) {
    for (let target = anchor + direction * stride; target >= 0 && target < board.length; target += direction * stride) {
      if (axis === 'horizontal' && Math.floor(target / size) !== Math.floor(anchor / size)) break
      cells.push(target)
      if (board[target]?.licorice) break
    }
  }
  return cells
}

export function areaCells(boardSize: number, anchor: number, radius: number): number[] {
  return Array.from({ length: boardSize * boardSize }, (_, index) => index).filter(index =>
    Math.abs(Math.floor(index / boardSize) - Math.floor(anchor / boardSize)) <= radius &&
    Math.abs(index % boardSize - anchor % boardSize) <= radius)
}

export function countEffectHits(effects: readonly (readonly number[])[], cellCount: number): number[] {
  const hits = Array<number>(cellCount).fill(0)
  for (const effect of effects) {
    for (const index of new Set(effect)) {
      if (!Number.isInteger(index) || index < 0 || index >= cellCount) throw new RangeError('Invalid effect cell: ' + index)
      hits[index] = hits[index]! + 1
    }
  }
  return hits
}
