export const DEFAULT_ROWS = 8
export const DEFAULT_COLUMNS = 8

export type BoardGeometry = Readonly<{ rows: number; columns: number }>

export function boardGeometry(rows: number, columns: number): BoardGeometry {
  return { rows, columns }
}

export function cellCount(geometry: BoardGeometry): number {
  return geometry.rows * geometry.columns
}

export function rowOf(index: number, columns: number): number {
  return Math.floor(index / columns)
}

export function columnOf(index: number, columns: number): number {
  return index % columns
}

export function cellIndexOf(row: number, column: number, columns: number): number {
  return row * columns + column
}

export function inBounds(row: number, column: number, geometry: BoardGeometry): boolean {
  return row >= 0 && column >= 0 && row < geometry.rows && column < geometry.columns
}

export function geometryOfTopology(topology: Readonly<{ rows?: number; columns?: number }>): BoardGeometry {
  return {
    rows: topology.rows ?? DEFAULT_ROWS,
    columns: topology.columns ?? DEFAULT_COLUMNS,
  }
}

export function orthogonalNeighbors(index: number, geometry: BoardGeometry): readonly number[] {
  const row = rowOf(index, geometry.columns)
  const column = columnOf(index, geometry.columns)
  const neighbors: number[] = []
  if (column > 0) neighbors.push(index - 1)
  if (column + 1 < geometry.columns) neighbors.push(index + 1)
  if (row > 0) neighbors.push(index - geometry.columns)
  if (row + 1 < geometry.rows) neighbors.push(index + geometry.columns)
  return neighbors
}

export function isOrthogonallyAdjacent(first: number, second: number, columns: number): boolean {
  if (first === second) return false
  const firstRow = rowOf(first, columns)
  const secondRow = rowOf(second, columns)
  const firstColumn = columnOf(first, columns)
  const secondColumn = columnOf(second, columns)
  return Math.abs(firstColumn - secondColumn) + Math.abs(firstRow - secondRow) === 1
}

export function manhattanDistance(first: number, second: number, columns: number): number {
  return Math.abs(columnOf(first, columns) - columnOf(second, columns)) + Math.abs(rowOf(first, columns) - rowOf(second, columns))
}
