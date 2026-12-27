import type { Board, Color } from './core'
export type Special = 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'
export type MatchGroup = Readonly<{ cells: number[]; special?: Special; intersections: number[] }>
type Pattern = { cells: number[]; kind: 'horizontal' | 'vertical' | 'square' }
export function groups(board: Board, size: number): MatchGroup[] {
  const patterns: Pattern[] = []
  const colorAt = (index: number) => board[index]?.armed || board[index]?.licorice || board[index]?.special === 'bomb' ? undefined : board[index]?.color
  for (let index = 0; index < board.length; index++) {
    const color = colorAt(index)
    if (!color) continue
    for (const stride of [1, size]) {
      const previous = index - stride
      if (previous >= 0 && (stride === size || index % size !== 0) && colorAt(previous) === color) continue
      const cells = [index]
      for (let next = index + stride; next < board.length && (stride === size || Math.floor(next / size) === Math.floor(index / size)) && colorAt(next) === color; next += stride) cells.push(next)
      if (cells.length >= 3) patterns.push({ cells, kind: stride === 1 ? 'horizontal' : 'vertical' })
    }
    if (index % size < size - 1 && index + size + 1 < board.length && [index + 1, index + size, index + size + 1].every(cell => colorAt(cell) === color)) patterns.push({ cells: [index, index + 1, index + size, index + size + 1], kind: 'square' })
  }
  const connected: Pattern[][] = []
  for (const pattern of patterns) {
    const overlapping = connected.filter(group => group.some(other => other.cells.some(cell => pattern.cells.includes(cell))))
    for (const group of overlapping) connected.splice(connected.indexOf(group), 1)
    connected.push([pattern, ...overlapping.flat()])
  }
  return connected.map(group => {
    const cells = [...new Set(group.flatMap(pattern => pattern.cells))].sort((a, b) => a - b)
    const horizontal = group.filter(pattern => pattern.kind === 'horizontal')
    const vertical = group.filter(pattern => pattern.kind === 'vertical')
    const intersections = [...new Set(horizontal.flatMap(pattern => pattern.cells.filter(cell => vertical.some(other => other.cells.includes(cell)))))].sort((first, second) => first - second)
    let special: Special | undefined
    if (group.some(pattern => pattern.kind !== 'square' && pattern.cells.length >= 5)) special = 'bomb'
    else if (intersections.length) special = 'wrapped'
    else if (horizontal.some(pattern => pattern.cells.length === 4)) special = 'vertical'
    else if (vertical.some(pattern => pattern.cells.length === 4)) special = 'horizontal'
    else if (group.some(pattern => pattern.kind === 'square')) special = 'fish'
    return { cells, special, intersections }
  })
}
/** Match groups excluding in-flight occupants; armed, licorice and bomb cells stay ineligible in groups(). */
export function eligibleGroups(board: Board, excludedIds: ReadonlySet<number>, size: number): MatchGroup[] {
  return groups(board.map(occupant => occupant && !excludedIds.has(occupant.id) ? occupant : null), size)
}
export function footprint(board: Board, size: number, anchor: number, special: Special, color?: Color): number[] {
  const row = Math.floor(anchor / size), column = anchor % size
  if (special === 'fish') {
    const target = board.findIndex((candy, index) => index !== anchor && candy?.color === 'red')
    return target < 0 ? [anchor] : [anchor, target]
  }
  return board.flatMap((candy, index) => {
    if (!candy) return []
    const rowDistance = Math.abs(Math.floor(index / size) - row)
    const columnDistance = Math.abs(index % size - column)
    const hit = special === 'horizontal' ? rowDistance === 0 : special === 'vertical' ? columnDistance === 0 : special === 'wrapped' ? rowDistance <= 1 && columnDistance <= 1 : candy.color === color
    return hit || index === anchor ? [index] : []
  })
}
