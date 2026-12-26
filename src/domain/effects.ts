import type { Board } from './core'

export type Axis = 'horizontal' | 'vertical'

export type DamageEffect = Readonly<{ cells: readonly number[]; adjacent?: readonly number[] }>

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

/** Normalize one effect. Each cell is hit at most once per effect and direct cells win over adjacent cells. */
export function effectTargets(effect: DamageEffect, cellCount: number): Readonly<{ cells: readonly number[]; adjacent: readonly number[] }> {
  const cells = new Set<number>()
  for (const index of effect.cells) {
    if (!Number.isInteger(index) || index < 0 || index >= cellCount) throw new RangeError('Invalid effect cell: ' + index)
    cells.add(index)
  }
  const adjacent = new Set<number>()
  for (const index of effect.adjacent ?? []) {
    if (!Number.isInteger(index) || index < 0 || index >= cellCount) throw new RangeError('Invalid adjacent effect cell: ' + index)
    if (!cells.has(index)) adjacent.add(index)
  }
  return { cells: [...cells], adjacent: [...adjacent] }
}
