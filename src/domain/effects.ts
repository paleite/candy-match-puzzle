import type { Board } from './core'
import { rowOf } from './geometry'

export type Axis = 'horizontal' | 'vertical'

export type DamageEffect = Readonly<{
  cells: readonly number[]
  adjacent?: readonly number[]
  /** Match color that produced this effect; used by feature blockers. */
  matchColor?: string
  /** Direct-hit source marker used by feature hit reactions. */
  hitSource?: 'match' | 'special' | 'booster'
}>

export function stripeCells(board: Board, columns: number, anchor: number, axis: Axis, rows = columns): number[] {
  const cells = [anchor]
  const stride = axis === 'horizontal' ? 1 : columns
  const anchorRow = rowOf(anchor, columns)
  for (const direction of [-1, 1]) {
    for (let target = anchor + direction * stride; target >= 0 && target < board.length; target += direction * stride) {
      if (axis === 'horizontal' && rowOf(target, columns) !== anchorRow) break
      const targetRow = rowOf(target, columns)
      if (targetRow < 0 || targetRow >= rows) break
      if (axis === 'vertical' && target % columns !== anchor % columns) break
      cells.push(target)
      if (board[target]?.licorice) break
    }
  }
  return cells
}

export function areaCells(first: number, second: number, third: number, fourth?: number): number[] {
  const rows = first
  const columns = fourth === undefined ? first : second
  const anchor = fourth === undefined ? second : third
  const radius = fourth ?? third
  const anchorRow = rowOf(anchor, columns)
  const anchorColumn = anchor % columns
  const result: number[] = []
  for (let index = 0; index < rows * columns; index++) {
    const row = rowOf(index, columns)
    const column = index % columns
    if (Math.abs(row - anchorRow) <= radius && Math.abs(column - anchorColumn) <= radius) result.push(index)
  }
  return result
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
