import { type BoardGeometry,cellCount, geometryOfTopology } from '../domain/geometry'
import { objectiveTotal } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { runCalibration, type SimulationOptions, type SimulationReport } from './simulator'

export type LevelStructureReport = Readonly<{
  playableCells: number
  components: number
  smallestComponent: number
  colors: number
  targetCount: number
  jellyLayers: number
  frostingLayers: number
  objectiveTotal: number
  objectivePerMove: number
  lineMatchableCells: number
  squareMatchableCells: number
  matchableCells: number
  jellyCells: number
  jellyCellsOnLines: number
  jellyCellsRequiringSpecials: number
  frostingCells: number
  frostingCellsRequiringSpecials: number
}>

export type DifficultyReport = Readonly<{
  structure: LevelStructureReport
  calibration: SimulationReport
  evaluation: SimulationReport
}>

function neighbors(index: number, geometry: BoardGeometry): number[] {
  const row = Math.floor(index / geometry.columns)
  const column = index % geometry.columns
  const result: number[] = []
  if (row > 0) result.push(index - geometry.columns)
  if (row + 1 < geometry.rows) result.push(index + geometry.columns)
  if (column > 0) result.push(index - 1)
  if (column + 1 < geometry.columns) result.push(index + 1)
  return result
}

/**
 * Static geometry checks for normal matches: 3+ contiguous cells or a 2x2
 * square. It intentionally ignores colour availability and blockers, so it is
 * an early warning about unreachable objective cells, not a solvability proof.
 */
export function analyzeLevelStructure(level: Level): LevelStructureReport {
  const geometry = geometryOfTopology(level.topology)
  const { rows, columns } = geometry
  const playable = (index: number): boolean => level.topology.playable[index] === true
  const lineCells = new Set<number>()

  for (let row = 0; row < rows; row++) {
    let column = 0
    while (column < columns) {
      const start = row * columns + column
      if (!playable(start)) {
        column++
        continue
      }
      let end = column + 1
      while (end < columns && playable(row * columns + end)) end++
      if (end - column >= 3) {
        for (let cell = column; cell < end; cell++) lineCells.add(row * columns + cell)
      }
      column = end
    }
  }

  for (let column = 0; column < columns; column++) {
    let row = 0
    while (row < rows) {
      const start = row * columns + column
      if (!playable(start)) {
        row++
        continue
      }
      let end = row + 1
      while (end < rows && playable(end * columns + column)) end++
      if (end - row >= 3) {
        for (let cell = row; cell < end; cell++) lineCells.add(cell * columns + column)
      }
      row = end
    }
  }

  const squareCells = new Set<number>()
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const cells = [
        row * columns + column,
        row * columns + column + 1,
        (row + 1) * columns + column,
        (row + 1) * columns + column + 1,
      ]
      if (cells.every(playable)) for (const cell of cells) squareCells.add(cell)
    }
  }

  const matchableCells = new Set([...lineCells, ...squareCells])
  const seen = new Set<number>()
  const componentSizes: number[] = []
  for (let index = 0; index < cellCount(geometry); index++) {
    if (!playable(index) || seen.has(index)) continue
    const stack = [index]
    seen.add(index)
    let componentSize = 0
    while (stack.length) {
      const cell = stack.pop()!
      componentSize++
      for (const neighbor of neighbors(cell, geometry)) {
        if (playable(neighbor) && !seen.has(neighbor)) {
          seen.add(neighbor)
          stack.push(neighbor)
        }
      }
    }
    componentSizes.push(componentSize)
  }

  const cellsWith = (layers: readonly number[]): number[] =>
    layers.flatMap((count, index) => count > 0 ? [index] : [])
  const jellyCells = cellsWith(level.jelly)
  const frostingCells = cellsWith(level.frosting)
  const jellyLayers = level.jelly.reduce((total, layers) => total + layers, 0)
  const frostingLayers = level.frosting.reduce((total, layers) => total + layers, 0)
  const totalObjective = objectiveTotal(level)

  return {
    playableCells: level.topology.playable.filter(Boolean).length,
    components: componentSizes.length,
    smallestComponent: componentSizes.length ? Math.min(...componentSizes) : 0,
    colors: level.weights.filter(weight => weight > 0).length,
    targetCount: level.targetCount,
    jellyLayers,
    frostingLayers,
    objectiveTotal: totalObjective,
    objectivePerMove: totalObjective / level.moves,
    lineMatchableCells: lineCells.size,
    squareMatchableCells: squareCells.size,
    matchableCells: matchableCells.size,
    jellyCells: jellyCells.length,
    jellyCellsOnLines: jellyCells.filter(index => lineCells.has(index)).length,
    jellyCellsRequiringSpecials: jellyCells.filter(index => !matchableCells.has(index)).length,
    frostingCells: frostingCells.length,
    frostingCellsRequiringSpecials: frostingCells.filter(index => !matchableCells.has(index) && neighbors(index, geometry).every(neighbor => !matchableCells.has(neighbor))).length,
  }
}

export function assessLevelDifficulty(level: Level, options: SimulationOptions = {}): DifficultyReport {
  const report = runCalibration(level, options)
  return {
    structure: analyzeLevelStructure(level),
    calibration: report.calibration,
    evaluation: report.evaluation,
  }
}
