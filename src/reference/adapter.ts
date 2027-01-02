import {
  type CakeBombSpec,
  type CannonSpec,
  type CobraSpec,
  type FallingIcingSpec,
  type GateSpec,
  type MagicMixerElement,
  type MagicMixerSpec,
  type OrderLockSpec,
  type PortalSpec,
  type ReferenceColor,
  type ReferenceGameModeName,
  type ReferenceLevelDefinition,
  type ReferenceObjective,
  type ReferenceSmokeSpec,
  type ReferenceSpecial,
  type SkullSpec,
  type TileGroupSpec,
  type WrapperSpec,
} from './types'

/**
 * Structural subset of the bundled reference-level schema consumed by the debug
 * runtime. Excluded legacy/unresolved fields are intentionally ignored rather
 * than emulated: shield*, candyBars, butterscotchBashers, levelType, randomConfig,
 * preferredColors, qa, name.
 */
export type ReferenceCompatibleLevel = Readonly<{
  gameModeName: ReferenceGameModeName
  boardRows?: number
  boardColumns?: number
  numberOfColours?: number
  randomSeed?: number
  moveLimit: number
  scoreTargets: readonly [number, number, number]
  tileMap: readonly (readonly string[])[]
  tileGroups?: readonly Readonly<{
    type: 'gummyRope' | 'heavyLayered' | 'colorCluster' | 'nest'
    tiles: readonly (readonly [number, number])[]
    params?: Readonly<{ colors?: '0000' | '1111' | '2222' | '3102' | '3333'; strength?: number }>
  }>[]
  orlocks?: readonly (readonly number[] | Readonly<{ data: readonly number[] }>)[]
  portals?: readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[]
  gates?: readonly (readonly [readonly [number, number], readonly [number, number], readonly [number], readonly [number]])[]
  skulls?: readonly (readonly number[])[]
  candyCobras?: readonly (readonly number[])[]
  wonderfulWrappers?: readonly (readonly number[])[]
  cannons?: readonly (readonly number[])[]
  ammoCannons?: readonly (readonly number[])[]
  evilSpawnerCount?: number
  evilSpawnerInterval?: number
  evilSpawnerAmount?: number
  evilSpawnerElements?: readonly number[]
  ingredients?: readonly [number, number]
  objectives?: readonly ReferenceObjective[]
  _itemsToOrder?: readonly Readonly<{ item: number; quantity: number }>[]
  rainbowRapidsTargets?: number
  stripedRowCandySpawn?: number
  stripedColumnCandySpawn?: number
  stripedCandySpawn?: number
  wrappedCandySpawn?: number
  colorBombSpawn?: number
  fishSpawn?: number
  initialMovesUntilMoonStruck?: number
  initialMovesDuringMoonStruck?: number
  leftWeightToTriggerMoonStruck?: number
  rightWeightToTriggerMoonStruck?: number
  totalWeightToTriggerMoonStruck?: number
  isOwlModeEnabled?: boolean
  fallingIcingLevel?: number
}>

export type ReferenceAdaptationMeta = Readonly<{
  id: string
  title: string
  description: string
  smoke: ReferenceSmokeSpec
}>

const COLOR_TOKEN: Readonly<Record<number, ReferenceColor>> = { 55: 'red', 56: 'yellow', 57: 'blue', 58: 'green', 59: 'orange', 60: 'purple' }
const WRAPPER_REVEAL: Readonly<Record<number, ReferenceSpecial>> = { 44: 'bomb', 45: 'horizontal', 46: 'vertical', 47: 'wrapped', 49: 'fish' }
const WRAPPER_COLORS: readonly ReferenceColor[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']
const CLUSTER_COLORS: readonly ReferenceColor[] = ['red', 'blue', 'green', 'yellow']

function rowsOf(tileMap: readonly (readonly string[])[]): number {
  return tileMap.length
}

function columnsOf(tileMap: readonly (readonly string[])[]): number {
  return tileMap[0]?.length ?? 0
}

function cellAt(x: number, y: number, columns: number): number {
  return y * columns + x
}

function hasToken(cell: string | undefined, token: string): boolean {
  if (!cell) return false
  for (let offset = 0; offset < cell.length; offset += 3) {
    if (cell.slice(offset, offset + 3) === token) return true
  }
  return false
}

function cellsWithToken(tileMap: readonly (readonly string[])[], token: string, columns: number): number[] {
  const cells: number[] = []
  for (let row = 0; row < tileMap.length; row++) {
    const sourceRow = tileMap[row] ?? []
    for (let column = 0; column < columns; column++) {
      if (hasToken(sourceRow[column], token)) cells.push(cellAt(column, row, columns))
    }
  }
  return cells
}

function unmask(value: number): number {
  return (value >>> 0) & 0xffff
}

function linePath(from: number, to: number, columns: number): number[] {
  const fromRow = Math.floor(from / columns)
  const fromColumn = from % columns
  const toRow = Math.floor(to / columns)
  const toColumn = to % columns
  const path: number[] = []
  if (fromRow === toRow) {
    const step = fromColumn <= toColumn ? 1 : -1
    for (let column = fromColumn; column !== toColumn + step; column += step) path.push(cellAt(column, fromRow, columns))
  } else if (fromColumn === toColumn) {
    const step = fromRow <= toRow ? 1 : -1
    for (let row = fromRow; row !== toRow + step; row += step) path.push(cellAt(fromColumn, row, columns))
  } else {
    path.push(from, to)
  }
  return path
}

function orlockValues(entry: readonly number[] | Readonly<{ data: readonly number[] }>): readonly number[] {
  return 'data' in entry ? entry.data : entry
}

function parseOrlocks(input: ReferenceCompatibleLevel): OrderLockSpec[] {
  return (input.orlocks ?? []).flatMap(entry => {
    const data = orlockValues(entry)
    const [x, y, width, height, item, quantity] = data
    if (x === undefined || y === undefined || width === undefined || height === undefined || item === undefined || quantity === undefined) return []
    return [{ x, y, width, height, item, quantity }]
  })
}

function parsePortals(input: ReferenceCompatibleLevel, columns: number): PortalSpec[] {
  return (input.portals ?? []).flatMap(portal => {
    const [first, second] = portal
    return [{ a: cellAt(first[0], first[1], columns), b: cellAt(second[0], second[1], columns) }]
  })
}

function parseGates(input: ReferenceCompatibleLevel, columns: number): GateSpec[] {
  return (input.gates ?? []).flatMap(gate => {
    const [from, to, direction, portal] = gate
    const directionValue = direction[0]
    const portalValue = portal[0]
    if (directionValue < 0 || directionValue > 3 || portalValue < 0 || portalValue > 3) return []
    return [{
      from: cellAt(from[0], from[1], columns),
      to: cellAt(to[0], to[1], columns),
      direction: directionValue as 0 | 1 | 2 | 3,
      portal: portalValue as 0 | 1 | 2 | 3,
    }]
  })
}

function parseSkulls(input: ReferenceCompatibleLevel, columns: number): SkullSpec[] {
  return (input.skulls ?? []).flatMap(skull => {
    const [x, y] = skull
    if (x === undefined || y === undefined) return []
    const cell = cellAt(x, y, columns)
    return [{ cell, pedestals: [cell], hits: 5 }]
  })
}

function parseCobras(input: ReferenceCompatibleLevel, columns: number): CobraSpec[] {
  return (input.candyCobras ?? []).flatMap(cobra => {
    const [x, y, charge, targetX, targetY] = cobra
    if (x === undefined || y === undefined || charge === undefined || targetX === undefined || targetY === undefined) return []
    const cell = cellAt(x, y, columns)
    const basket = cellAt(targetX, targetY, columns)
    return [{ cell, charge: Math.max(0, charge - 1), maxCharge: 5, basket, path: linePath(cell, basket, columns) }]
  })
}

function parseWrappers(input: ReferenceCompatibleLevel, columns: number): WrapperSpec[] {
  return (input.wonderfulWrappers ?? []).flatMap(wrapper => {
    const [x, y, width, ...rest] = wrapper
    if (x === undefined || y === undefined || width === undefined) return []
    const colorValues = rest.slice(0, 5)
    const revealIds = rest.slice(5, 7)
    const ribbons = colorValues
      .filter(value => value >= 0 && value <= 5)
      .map(value => WRAPPER_COLORS[value] ?? 'red')
    const revealId = revealIds.find(value => value in WRAPPER_REVEAL)
    const revealSpecial = revealId === undefined ? undefined : WRAPPER_REVEAL[revealId]
    const safeWidth = width >= 2 ? 2 : 1
    const cells = Array.from({ length: safeWidth }, (_, offset) => cellAt(x + offset, y, columns))
    return [{
      cells,
      ribbons: ribbons.length ? ribbons : ['red'],
      ...(revealSpecial ? { revealSpecial, revealColor: 'red' as const } : {}),
    }]
  })
}

function parseTileGroups(input: ReferenceCompatibleLevel, columns: number): TileGroupSpec[] {
  const specs: TileGroupSpec[] = []
  for (const group of input.tileGroups ?? []) {
    const cells = group.tiles.map(([x, y]) => cellAt(x, y, columns))
    if (group.type === 'gummyRope') specs.push({ type: 'gummyRope', cells })
    else if (group.type === 'heavyLayered') specs.push({ type: 'heavyLayered', cells })
    else if (group.type === 'colorCluster') {
      const colorCode = group.params?.colors ?? '0000'
      const colors = [...colorCode].map((digit, index) => CLUSTER_COLORS[(Number(digit) || index) % CLUSTER_COLORS.length] ?? 'red')
      specs.push({ type: 'colorCluster', cells, colors })
    } else specs.push({ type: 'nest', cells, strength: group.params?.strength ?? 1 })
  }
  return specs
}

function parseCannons(input: ReferenceCompatibleLevel, columns: number): CannonSpec[] {
  const cells = cellsWithToken(input.tileMap, '005', columns)
  const entries = input.ammoCannons ?? input.cannons ?? []
  return cells.map((cell, index) => {
    const entry = entries[index] ?? []
    const ammo = entry.flatMap(value => {
      const color = COLOR_TOKEN[unmask(value)]
      return color ? [color] : []
    })
    return { cell, ammo: ammo.length ? ammo : ['red' as const] }
  })
}

function parseMixers(input: ReferenceCompatibleLevel, columns: number): MagicMixerSpec[] {
  const cells = cellsWithToken(input.tileMap, '062', columns)
  const elements: MagicMixerElement[] = (input.evilSpawnerElements ?? []).flatMap(value => {
    const type = unmask(value)
    if (type === 7 || (type >= 19 && type <= 23)) return ['frosting' as const]
    if (type === 17) return ['licorice' as const]
    return ['chocolate' as const]
  })
  return cells.map(cell => ({
    cell,
    hits: 5,
    interval: input.evilSpawnerInterval ?? 3,
    elements: elements.length ? elements : ['chocolate' as const],
    amount: input.evilSpawnerAmount ?? 1,
  }))
}

function deriveObjectives(input: ReferenceCompatibleLevel): ReferenceObjective[] {
  if (input.objectives?.length) return [...input.objectives]
  const objectives: ReferenceObjective[] = []
  const mode = input.gameModeName
  const hasOrder = mode === 'Order' || mode === 'Jelly Order' || mode === 'Order Drop Down' || mode === 'Rainbow Rapids Order'
  const hasDrop = mode === 'Drop down' || mode === 'Order Drop Down' || mode === 'Jelly Drop down' || mode === 'Rainbow Rapids Drop Down'
  const hasJelly = mode === 'Light up' || mode === 'Jelly Order' || mode === 'Jelly Drop down' || mode === 'Rainbow Rapids Jelly'
  const hasRainbow = mode.startsWith('Rainbow Rapids')
  if (hasJelly) objectives.push({ type: 'JELLY' })
  if (hasOrder) {
    for (const entry of input._itemsToOrder ?? []) objectives.push({ type: 'ORDER', item: entry.item, amount: entry.quantity })
  }
  if (hasDrop) objectives.push({ type: 'INGREDIENTS', amount: input.ingredients?.[1] ?? 1 })
  if (hasRainbow) objectives.push({ type: 'RAINBOW_RAPIDS', amount: input.rainbowRapidsTargets ?? 1 })
  if (objectives.length === 0) objectives.push({ type: 'JELLY' })
  return objectives
}

/** Adapt a reference-shaped level definition into a debug-runtime level definition. */
export function adaptReferenceLevel(input: ReferenceCompatibleLevel, meta: ReferenceAdaptationMeta): ReferenceLevelDefinition {
  const rows = input.boardRows ?? rowsOf(input.tileMap)
  const columns = input.boardColumns ?? columnsOf(input.tileMap)
  if (rows !== 9 && rows !== 11) throw new Error(`reference level rows must be 9 or 11, got ${rows}`)
  if (columns !== 9) throw new Error(`reference level columns must be 9, got ${columns}`)
  if (input.tileMap.length !== rows || input.tileMap.some(row => row.length !== columns)) throw new Error('tileMap dimensions do not match boardRows/boardColumns')
  const playable = input.tileMap.flatMap(row => Array.from({ length: columns }, (_, column) => !hasToken(row[column], '000')))
  const colorCount = Math.min(6, Math.max(2, input.numberOfColours ?? 6))
  const weights = Array.from({ length: 6 }, (_, index) => index < colorCount ? 1 : 0) as [number, number, number, number, number, number]
  const baseObjectives = deriveObjectives(input)
  const fallingIcingLevel = input.fallingIcingLevel ?? 0
  const fallingIcing: FallingIcingSpec[] = fallingIcingLevel > 0
    ? [{ cell: rows * columns - 1, layers: Math.min(5, Math.max(1, fallingIcingLevel)) }]
    : []
  const cakeBombs: CakeBombSpec[] = cellsWithToken(input.tileMap, '035', columns).map(cell => ({ cells: [cell], layers: 1 }))
  const specialSpawners = (() => {
    const spawners: Partial<Record<ReferenceSpecial, number>> = {}
    const striped = (input.stripedCandySpawn ?? 0) + (input.stripedRowCandySpawn ?? 0) + (input.stripedColumnCandySpawn ?? 0)
    if (striped > 0) spawners.horizontal = striped
    if ((input.wrappedCandySpawn ?? 0) > 0) spawners.wrapped = input.wrappedCandySpawn
    if ((input.colorBombSpawn ?? 0) > 0) spawners.bomb = input.colorBombSpawn
    if ((input.fishSpawn ?? 0) > 0) spawners.fish = input.fishSpawn
    return Object.keys(spawners).length ? spawners : undefined
  })()
  const moonstruck = input.initialMovesUntilMoonStruck !== undefined
    ? {
      initialMovesUntil: input.initialMovesUntilMoonStruck,
      duration: input.initialMovesDuringMoonStruck ?? 5,
      totalWeight: input.totalWeightToTriggerMoonStruck,
      leftWeight: input.leftWeightToTriggerMoonStruck,
      rightWeight: input.rightWeightToTriggerMoonStruck,
    }
    : undefined

  return {
    id: meta.id,
    title: meta.title,
    description: meta.description,
    gameModeName: input.gameModeName,
    rows,
    columns,
    playable,
    tileMap: input.tileMap,
    moveLimit: Math.max(1, input.moveLimit),
    scoreTargets: input.scoreTargets,
    ...(input.numberOfColours !== undefined ? { numberOfColours: input.numberOfColours } : {}),
    weights,
    seed: input.randomSeed ?? 1,
    objectives: baseObjectives,
    ...(input._itemsToOrder ? { itemsToOrder: input._itemsToOrder } : {}),
    ...(parseOrlocks(input).length ? { orderLocks: parseOrlocks(input) } : {}),
    ...(parseMixers(input, columns).length ? { magicMixers: parseMixers(input, columns) } : {}),
    ...(parseCannons(input, columns).length ? { cannons: parseCannons(input, columns) } : {}),
    ...(parseGates(input, columns).length ? { gates: parseGates(input, columns) } : {}),
    ...(parsePortals(input, columns).length ? { portals: parsePortals(input, columns) } : {}),
    ...(parseSkulls(input, columns).length ? { skulls: parseSkulls(input, columns) } : {}),
    ...(parseCobras(input, columns).length ? { cobras: parseCobras(input, columns) } : {}),
    ...(parseWrappers(input, columns).length ? { wrappers: parseWrappers(input, columns) } : {}),
    ...(parseTileGroups(input, columns).length ? { tileGroups: parseTileGroups(input, columns) } : {}),
    ...(cakeBombs.length ? { cakeBombs } : {}),
    ...(fallingIcing.length ? { fallingIcing } : {}),
    ...(specialSpawners ? { specialSpawners } : {}),
    ...(moonstruck ? { moonstruck } : {}),
    ...(input.isOwlModeEnabled ? { owlMode: true } : {}),
    ...(input.rainbowRapidsTargets !== undefined && input.gameModeName.startsWith('Rainbow Rapids')
      ? { rainbowRapids: { path: cellsWithToken(input.tileMap, '003', columns).slice(0, Math.max(1, input.rainbowRapidsTargets)), faucet: 0, mold: rows * columns - 1, target: input.rainbowRapidsTargets } }
      : {}),
    smoke: meta.smoke,
  }
}
