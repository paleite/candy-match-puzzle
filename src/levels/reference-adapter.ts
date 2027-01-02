import { z } from 'zod'

import type { Color } from '../domain/core'
import { blockCellsForSpecs } from '../domain/feature-state'
import type { Topology } from '../domain/topology'
import { TopologySchema } from '../domain/topology'
import { type InitialPieceSpec, type LevelFeatures, type MagicMixerElement, type ReferenceObjective, type TileGroupSpec } from './features'
import { decodeReferenceTileMap } from './reference-tilemap'
import { type Level, type LevelMode,LevelSchema } from './schema'

export const REFERENCE_GAME_MODES = [
  'Light up', 'Order', 'Jelly Order', 'Drop down', 'Order Drop Down',
  'Jelly Drop down', 'Rainbow Rapids', 'Rainbow Rapids Order', 'Rainbow Rapids Jelly', 'Rainbow Rapids Drop Down',
] as const
export type ReferenceGameModeName = typeof REFERENCE_GAME_MODES[number]

export const REFERENCE_GAME_MODE_CANONICAL: Readonly<Record<ReferenceGameModeName, LevelMode>> = {
  'Light up': 'light-up',
  'Order': 'order',
  'Jelly Order': 'jelly-order',
  'Drop down': 'drop-down',
  'Order Drop Down': 'order-drop-down',
  'Jelly Drop down': 'jelly-drop-down',
  'Rainbow Rapids': 'rainbow-rapids',
  'Rainbow Rapids Order': 'rainbow-rapids-order',
  'Rainbow Rapids Jelly': 'rainbow-rapids-jelly',
  'Rainbow Rapids Drop Down': 'rainbow-rapids-drop-down',
}

const int = (min: number, max: number) => z.number().int().min(min).max(max)
const CoordSchema = z.tuple([int(0, 8), int(0, 10)])
const ReferenceObjectiveInputSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ORDER'), item: int(1, 43), amount: int(0, 500) }),
  z.strictObject({ type: z.literal('JELLY'), amount: int(0, 500).optional() }),
  z.strictObject({ type: z.literal('INGREDIENTS'), amount: int(1, 500) }),
  z.strictObject({ type: z.literal('RAINBOW_RAPIDS'), amount: int(1, 500) }),
])
const TileGroupInputSchema = z.object({
  type: z.enum(['gummyRope', 'heavyLayered', 'colorCluster', 'nest']),
  tiles: z.array(CoordSchema).min(1).max(9),
  params: z.record(z.string(), z.unknown()).optional(),
}).catchall(z.unknown())
const OrlockTupleSchema = z.tuple([int(0, 8), int(0, 10), int(1, 11), int(1, 24), int(1, 43), int(1, 500)])
const OrlockEntrySchema = z.union([
  OrlockTupleSchema,
  z.object({ data: OrlockTupleSchema }).catchall(z.unknown()),
])
const PortalEndpointSchema = z.tuple([int(0, 8), int(0, 10), int(0, 16)])
const GateSchema = z.tuple([
  z.tuple([int(0, 8), int(0, 10)]),
  z.tuple([int(0, 8), int(0, 10)]),
  z.tuple([int(0, 3)]),
  z.tuple([int(0, 3)]),
])
const WrapperTupleSchema = z.tuple([
  int(0, 8), int(0, 10), int(1, 2),
  int(-1, 5), int(-1, 5), int(-1, 5), int(-1, 5), int(-1, 5),
  int(44, 49), int(44, 49),
  int(-1, 5), int(-1, 5),
])

/** Validated subset of the retained reference row schema consumed by the adapter. */
export const ReferenceLevelInputSchema = z.object({
  gameModeName: z.enum(REFERENCE_GAME_MODES),
  tileMap: z.array(z.array(z.string()).length(9)).refine(rows => rows.length === 9 || rows.length === 11, 'tileMap must have 9 or 11 rows'),
  numberOfColours: int(1, 6).optional(),
  randomSeed: int(0, 4294967295).optional(),
  moveLimit: int(0, 1000),
  scoreTargets: z.tuple([int(0, 20_000_000), int(0, 20_000_000), int(0, 20_000_000)]).refine(targets => targets[0] <= targets[1] && targets[1] <= targets[2], 'scoreTargets must be nondecreasing'),
  boardRows: int(1, 24).optional(),
  boardColumns: int(1, 24).optional(),
  objectives: z.array(ReferenceObjectiveInputSchema).min(1).max(6).optional(),
  _itemsToOrder: z.array(z.strictObject({ item: int(1, 43), quantity: int(0, 500) })).min(1).max(6).optional(),
  orlocks: z.array(OrlockEntrySchema).max(56).optional(),
  portals: z.array(z.tuple([PortalEndpointSchema, PortalEndpointSchema])).max(60).optional(),
  gates: z.array(GateSchema).max(160).optional(),
  skulls: z.array(z.tuple([int(0, 8), int(0, 10), int(0, 13), z.boolean(), z.boolean()])).max(46).optional(),
  candyCobras: z.array(z.tuple([int(0, 8), int(0, 10), int(1, 5), int(0, 8), int(0, 10)])).max(18).optional(),
  wonderfulWrappers: z.array(WrapperTupleSchema).max(50).optional(),
  cannons: z.array(z.array(int(0, 65_535)).min(1).max(24)).max(80).optional(),
  ammoCannons: z.array(z.array(int(0, 65_535)).min(1).max(24)).max(80).optional(),
  tileGroups: z.array(TileGroupInputSchema).max(50).optional(),
  evilSpawnerCount: int(0, 80).optional(),
  evilSpawnerInterval: int(1, 20).optional(),
  evilSpawnerAmount: int(1, 8).optional(),
  evilSpawnerElements: z.array(int(0, 255)).max(8).optional(),
  ingredients: z.tuple([int(0, 8), int(1, 60)]).optional(),
  ingredientCollectors: z.array(int(0, 575)).optional(),
  rainbowRapidsTargets: int(1, 500).optional(),
  fallingIcingLevel: int(0, 5).optional(),
  initialMovesUntilMoonStruck: int(0, 50).optional(),
  initialMovesDuringMoonStruck: int(0, 20).optional(),
  leftWeightToTriggerMoonStruck: int(0, 100).optional(),
  rightWeightToTriggerMoonStruck: int(0, 100).optional(),
  totalWeightToTriggerMoonStruck: int(0, 100).optional(),
  useTotalWeightConditionToTriggerMoonStruck: z.boolean().optional(),
  useSplitWeightConditionToTriggerMoonStruck: z.boolean().optional(),
  maxAllowedScaleDiff: int(0, 100).optional(),
  isOwlModeEnabled: z.boolean().optional(),
  frogStomachSize: int(0, 30).optional(),
  pepperCandyExplosionTurns: int(0, 99).optional(),
}).catchall(z.unknown())

export type ReferenceLevelInput = z.infer<typeof ReferenceLevelInputSchema>

export type ReferenceAdaptationMeta = Readonly<{
  id?: string
  title?: string
  description?: string
}>

export type ReferenceAdaptationReport = Readonly<{
  supportedFields: readonly string[]
  approximateFields: readonly string[]
  unsupportedFields: readonly string[]
  excludedFields: readonly string[]
  neutralFields: readonly string[]
  unsupportedTokens: readonly string[]
  approximateTokens: readonly string[]
  unsupportedOrderItems: readonly number[]
  unsupportedCannonAmmo: readonly number[]
  unsupportedMixerElements: readonly number[]
  warnings: readonly string[]
  supported: boolean
  approximate: boolean
}>

export type AdaptedReferenceLevel = Readonly<{ level: Level; report: ReferenceAdaptationReport }>

const SUPPORTED_FIELDS: Readonly<Record<string, true>> = {
  gameModeName: true, tileMap: true, numberOfColours: true, randomSeed: true, moveLimit: true, scoreTargets: true,
  boardRows: true, boardColumns: true, objectives: true, _itemsToOrder: true, orlocks: true, portals: true,
  gates: true, skulls: true, candyCobras: true, wonderfulWrappers: true, cannons: true, ammoCannons: true,
  tileGroups: true, evilSpawnerCount: true, evilSpawnerInterval: true, evilSpawnerAmount: true, evilSpawnerElements: true,
  ingredients: true, ingredientCollectors: true, rainbowRapidsTargets: true, fallingIcingLevel: true,
  initialMovesUntilMoonStruck: true, initialMovesDuringMoonStruck: true, leftWeightToTriggerMoonStruck: true,
  rightWeightToTriggerMoonStruck: true, totalWeightToTriggerMoonStruck: true, useTotalWeightConditionToTriggerMoonStruck: true,
  useSplitWeightConditionToTriggerMoonStruck: true, maxAllowedScaleDiff: true, isOwlModeEnabled: true,
  frogStomachSize: true, pepperCandyExplosionTurns: true,
}
const APPROXIMATE_FIELDS: Readonly<Record<string, true>> = {
  skulls: true,
  candyCobras: true,
  rainbowRapidsTargets: true,
  isOwlModeEnabled: true,
  leftWeightToTriggerMoonStruck: true,
  rightWeightToTriggerMoonStruck: true,
  totalWeightToTriggerMoonStruck: true,
  useTotalWeightConditionToTriggerMoonStruck: true,
  useSplitWeightConditionToTriggerMoonStruck: true,
  maxAllowedScaleDiff: true,
}
const EXCLUDED_FIELDS: Readonly<Record<string, true>> = {
  levelType: true, randomConfig: true, preferredColors: true, qa: true, name: true,
  candyBars: true, butterscotchBashers: true,
}
const IGNORED_METADATA_FIELDS: Readonly<Record<string, true>> = {
  protocolVersion: true, version_meta: true, levelDefinitionId_meta: true, id_meta: true,
  episodeId: true, levelId: true, disablePreLevelBoosters: true,
}
const COLOR_TOKEN: Readonly<Record<number, Color>> = { 55: 'red', 56: 'yellow', 57: 'blue', 58: 'green', 59: 'orange', 60: 'purple' }
const COLOR_PALETTE: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']
const WRAPPER_REVEAL: Readonly<Record<number, 'bomb' | 'horizontal' | 'vertical' | 'wrapped' | 'fish'>> = {
  44: 'bomb', 45: 'horizontal', 46: 'vertical', 47: 'wrapped', 49: 'fish',
}
const WRAPPER_COLORS: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']
const CLUSTER_COLORS: readonly Color[] = ['red', 'blue', 'green', 'yellow']
const MIXER_ELEMENT_TOKENS: Readonly<Record<number, MagicMixerElement>> = {
  7: 'frosting', 9: 'chocolate', 17: 'licorice-square', 19: 'frosting', 20: 'frosting',
  21: 'frosting', 22: 'frosting', 23: 'frosting', 24: 'chocolate',
}

function isExcludedField(key: string): boolean {
  return EXCLUDED_FIELDS[key] === true || key.startsWith('shield')
}

function isNeutralValue(value: unknown): boolean {
  if (value === undefined || value === null || value === false || value === 0) return true
  if (Array.isArray(value)) return value.length === 0 || value.every(item => item === 0 || item === false || item === null)
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

function isApproximateFieldUsed(key: string, value: unknown, mode: ReferenceGameModeName): boolean {
  if (key === 'skulls' || key === 'candyCobras') return Array.isArray(value) && value.length > 0
  if (key === 'rainbowRapidsTargets') return mode.startsWith('Rainbow Rapids')
  if (key === 'isOwlModeEnabled') return value === true
  if (key.startsWith('use')) return value === true
  if (key === 'maxAllowedScaleDiff' || key.endsWith('WeightToTriggerMoonStruck')) return typeof value === 'number' && value !== 0
  return !isNeutralValue(value)
}

function cellAt(x: number, y: number, columns: number): number {
  return y * columns + x
}

function hasToken(cell: string, token: string): boolean {
  for (let offset = 0; offset + 3 <= cell.length; offset += 3) if (cell.slice(offset, offset + 3) === token) return true
  return false
}

function tokensOfCell(cell: string): string[] {
  const tokens: string[] = []
  for (let offset = 0; offset + 3 <= cell.length; offset += 3) tokens.push(cell.slice(offset, offset + 3))
  return tokens
}

function linePath(from: number, to: number, columns: number): number[] {
  const fromRow = Math.floor(from / columns), fromColumn = from % columns
  const toRow = Math.floor(to / columns), toColumn = to % columns
  const path: number[] = []
  if (fromRow === toRow) {
    const step = fromColumn <= toColumn ? 1 : -1
    for (let column = fromColumn; column !== toColumn + step; column += step) path.push(fromRow * columns + column)
  } else if (fromColumn === toColumn) {
    const step = fromRow <= toRow ? 1 : -1
    for (let row = fromRow; row !== toRow + step; row += step) path.push(row * columns + fromColumn)
  } else {
    path.push(from, to)
  }
  return path
}

function buildTopology(
  decoded: ReturnType<typeof decodeReferenceTileMap>,
  features: LevelFeatures,
  rows: number,
  columns: number,
): Topology {
  const playable = [...decoded.playable]
  const blocked = [...blockCellsForSpecs(features, rows * columns)]
  for (let index = 0; index < blocked.length; index++) {
    if ((decoded.frosting[index] ?? 0) > 0 || decoded.chocolate[index]) blocked[index] = true
  }
  const dispensers: number[] = []
  const edges: Topology['edges'][number][] = []
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const index = row * columns + column
      if (!playable[index]) continue
      if (row > 0) {
        const above = index - columns
        if (playable[above]) edges.push({ source: above, destination: index, kind: 'vertical' })
        if (!playable[above] || blocked[above]) dispensers.push(index)
      } else {
        dispensers.push(index)
      }
    }
  }
  return TopologySchema.parse({ rows, columns, playable, dispensers, edges })
}

function deriveObjectives(
  input: ReferenceLevelInput,
  decoded: ReturnType<typeof decodeReferenceTileMap>,
  warnings: string[],
): ReferenceObjective[] {
  if (input.objectives?.length) {
    return input.objectives.map(objective => {
      if (objective.type === 'ORDER') return { type: 'ORDER' as const, item: objective.item, amount: objective.amount }
      if (objective.type === 'JELLY') return { type: 'JELLY' as const, ...(objective.amount !== undefined ? { amount: objective.amount } : {}) }
      if (objective.type === 'INGREDIENTS') return { type: 'INGREDIENTS' as const, amount: objective.amount }
      return { type: 'RAINBOW_RAPIDS' as const, amount: objective.amount }
    })
  }
  const objectives: ReferenceObjective[] = []
  const mode = input.gameModeName
  const hasOrder = mode === 'Order' || mode === 'Jelly Order' || mode === 'Order Drop Down' || mode === 'Rainbow Rapids Order'
  const hasDrop = mode === 'Drop down' || mode === 'Order Drop Down' || mode === 'Jelly Drop down' || mode === 'Rainbow Rapids Drop Down'
  const hasJelly = mode === 'Light up' || mode === 'Jelly Order' || mode === 'Jelly Drop down' || mode === 'Rainbow Rapids Jelly'
  const hasRainbow = mode.startsWith('Rainbow Rapids')
  if (hasJelly) {
    const jellyTotal = decoded.jelly.reduce((total, layers) => total + layers, 0)
    if (jellyTotal > 0) objectives.push({ type: 'JELLY', amount: jellyTotal })
    else warnings.push('Jelly mode has no decoded jelly layers; omitted JELLY objective')
  }
  if (hasOrder) {
    for (const entry of input._itemsToOrder ?? []) {
      if (entry.quantity > 0) objectives.push({ type: 'ORDER', item: entry.item, amount: entry.quantity })
    }
    if (!input._itemsToOrder?.length) warnings.push('Order mode has no _itemsToOrder entries')
  }
  if (hasDrop) objectives.push({ type: 'INGREDIENTS', amount: input.ingredients?.[1] ?? 1 })
  if (hasRainbow) objectives.push({ type: 'RAINBOW_RAPIDS', amount: input.rainbowRapidsTargets ?? 1 })
  if (objectives.length === 0) {
    warnings.push('No objectives could be derived; using a placeholder target count')
  }
  return objectives
}

/** Adapt a validated reference-shaped level object into the real canonical Level model plus support report. */
export function adaptReferenceLevel(raw: unknown, meta: ReferenceAdaptationMeta = {}): AdaptedReferenceLevel {
  const parsed = ReferenceLevelInputSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(issue => `${issue.path.join('.') || '<root>'}: ${issue.message}`).join('; ')
    throw new Error(`Invalid reference level: ${issues}`)
  }
  const input = parsed.data
  const rawRecord = raw as Record<string, unknown>
  const rows = input.tileMap.length
  const columns = input.tileMap[0]?.length ?? 0
  if (rows !== 9 && rows !== 11) throw new Error(`Reference boards must be 9x9 or 11x9; got ${rows}x${columns}`)
  if (columns !== 9) throw new Error(`Reference boards must have 9 columns; got ${columns}`)
  if (input.boardRows !== undefined && input.boardRows !== rows) throw new Error(`boardRows ${input.boardRows} does not match tileMap rows ${rows}`)
  if (input.boardColumns !== undefined && input.boardColumns !== columns) throw new Error(`boardColumns ${input.boardColumns} does not match tileMap columns ${columns}`)

  const warnings: string[] = []
  const unsupportedFields = new Set<string>()
  const approximateFields = new Set<string>()
  const supportedFields: string[] = []
  const excludedFields: string[] = []
  const neutralFields: string[] = []
  for (const [key, value] of Object.entries(rawRecord)) {
    if (value === undefined) continue
    if (isExcludedField(key) || IGNORED_METADATA_FIELDS[key]) {
      excludedFields.push(key)
      continue
    }
    if (SUPPORTED_FIELDS[key]) {
      supportedFields.push(key)
      if (APPROXIMATE_FIELDS[key] && isApproximateFieldUsed(key, value, input.gameModeName)) approximateFields.add(key)
      continue
    }
    if (isNeutralValue(value)) {
      neutralFields.push(key)
      continue
    }
    unsupportedFields.add(key)
  }

  const decoded = decodeReferenceTileMap(input.tileMap, rows, columns)
  const unsupportedOrderItems = new Set<number>()
  const unsupportedCannonAmmo = new Set<number>()
  const unsupportedMixerElements = new Set<number>()
  const cells = rows * columns
  const objectives = deriveObjectives(input, decoded, warnings)
  for (const objective of objectives) if (objective.type === 'ORDER' && objective.item > 21) unsupportedOrderItems.add(objective.item)
  for (const entry of input._itemsToOrder ?? []) if (entry.item > 21) unsupportedOrderItems.add(entry.item)

  const features: LevelFeatures = {}
  const orderLocks = (input.orlocks ?? []).flatMap(entry => {
    const data = 'data' in entry ? entry.data : entry
    const [x, y, width, height, item, quantity] = data
    if (x + width > columns || y + height > rows) throw new Error(`orlock ${x},${y} ${width}x${height} exceeds ${rows}x${columns}`)
    if (item > 21) unsupportedOrderItems.add(item)
    return [{ x, y, width, height, item, quantity }]
  })
  if (orderLocks.length) features.orderLocks = orderLocks

  if (decoded.sugarChests.length) features.sugarChests = decoded.sugarChests.map(chest => ({ cell: chest.cell, layers: chest.layers }))

  if (decoded.magicMixerCells.length) {
    const elements: MagicMixerElement[] = []
    for (const value of input.evilSpawnerElements ?? []) {
      const mapped = MIXER_ELEMENT_TOKENS[value]
      if (mapped) elements.push(mapped)
      else {
        unsupportedMixerElements.add(value)
        elements.push('chocolate')
      }
    }
    if (unsupportedMixerElements.size) unsupportedFields.add('evilSpawnerElements')
    if (input.evilSpawnerCount !== undefined && input.evilSpawnerCount !== decoded.magicMixerCells.length) {
      unsupportedFields.add('evilSpawnerCount')
      warnings.push(`evilSpawnerCount ${input.evilSpawnerCount} does not match tile token 062 cells ${decoded.magicMixerCells.length}`)
    }
    features.magicMixers = decoded.magicMixerCells.map(cell => ({
      cell,
      hits: 5,
      interval: Math.min(20, Math.max(1, input.evilSpawnerInterval ?? 3)),
      elements: elements.length ? [...new Set(elements)] : ['chocolate'],
      amount: Math.min(8, Math.max(1, input.evilSpawnerAmount ?? 1)),
      turnsSinceSpawn: 0,
    }))
  } else if ((input.evilSpawnerCount ?? 0) > 0) {
    unsupportedFields.add('evilSpawnerCount')
    warnings.push(`evilSpawnerCount ${input.evilSpawnerCount} has no tile token 062 cells`)
  }

  const ammoEntries = input.ammoCannons ?? input.cannons
  if (ammoEntries && decoded.candyCannons.length !== ammoEntries.length) {
    unsupportedFields.add('cannons')
    warnings.push(`cannon field entries ${ammoEntries.length} do not match tile token 005 cells ${decoded.candyCannons.length}`)
  }
  const cannons = decoded.candyCannons.map((cannon, index) => {
    const entry = ammoEntries?.[index]
    const tokenValues: number[] = entry ?? cannon.ammoTokens.map(token => Number(token))
    const ammo: Color[] = []
    for (const [ammoIndex, value] of tokenValues.entries()) {
      const directColor = COLOR_TOKEN[value]
      if (directColor) {
        ammo.push(directColor)
        continue
      }
      const isDefaultCandyAmmo = value === 26
      const isSpecialAmmo = value === 71 || value === 72
      if (!isDefaultCandyAmmo) {
        if (value >= 0 && Number.isInteger(value)) unsupportedCannonAmmo.add(value)
        if (!isSpecialAmmo) {
          // Unknown high-bit ammo tokens are reported, never guessed.
        }
      }
      const fallback = cannon.color ?? COLOR_PALETTE[(cannon.cell + ammoIndex) % COLOR_PALETTE.length]!
      ammo.push(fallback)
    }
    if (entry && unsupportedCannonAmmo.size > 0) unsupportedFields.add(input.ammoCannons ? 'ammoCannons' : 'cannons')
    return { cell: cannon.cell, ammo: (ammo.length ? ammo : [cannon.color ?? 'red']).slice(0, 32) }
  })
  if (cannons.length) features.cannons = cannons

  if (input.gates?.length) {
    features.gates = input.gates.map(gate => {
      const from = cellAt(gate[0][0], gate[0][1], columns)
      const to = cellAt(gate[1][0], gate[1][1], columns)
      if (from >= cells || to >= cells) throw new Error('gate coordinate is outside the board')
      return { from, to, direction: gate[2][0] as 0 | 1 | 2 | 3, portal: gate[3][0] as 0 | 1 | 2 | 3 }
    })
  }

  const portals: { a: number; b: number }[] = []
  const portalKeys = new Set<string>()
  const addPortal = (a: number, b: number): void => {
    if (a === b || a < 0 || b < 0 || a >= cells || b >= cells) return
    const key = a < b ? `${a}:${b}` : `${b}:${a}`
    if (portalKeys.has(key)) return
    portalKeys.add(key)
    portals.push({ a, b })
  }
  for (const portal of input.portals ?? []) {
    addPortal(cellAt(portal[0][0], portal[0][1], columns), cellAt(portal[1][0], portal[1][1], columns))
  }
  if (decoded.portalPoints.length) {
    const enters = decoded.portalPoints.filter(point => point.kind === 'enter').map(point => point.cell)
    const exits = decoded.portalPoints.filter(point => point.kind === 'exit').map(point => point.cell)
    for (let index = 0; index < Math.min(enters.length, exits.length); index++) addPortal(enters[index]!, exits[index]!)
    const generic = decoded.portalPoints.filter(point => point.kind === 'generic').map(point => point.cell)
    for (let index = 0; index + 1 < generic.length; index += 2) addPortal(generic[index]!, generic[index + 1]!)
    if (enters.length !== exits.length) warnings.push('Portal enter/exit tile counts differ; unpaired endpoints ignored')
  }
  if (portals.length) features.portals = portals

  if (input.skulls?.length) {
    approximateFields.add('skulls')
    features.skulls = input.skulls.map(skull => {
      const cell = cellAt(skull[0], skull[1], columns)
      if (cell >= cells) throw new Error('skull coordinate is outside the board')
      return { cell, pedestals: [cell], hits: 5 }
    })
  }
  if (input.candyCobras?.length) {
    approximateFields.add('candyCobras')
    features.cobras = input.candyCobras.map(cobra => {
      const cell = cellAt(cobra[0], cobra[1], columns)
      const basket = cellAt(cobra[3], cobra[4], columns)
      if (cell >= cells || basket >= cells) throw new Error('cobra coordinate is outside the board')
      return { cell, charge: Math.max(0, cobra[2] - 1), maxCharge: 5, basket, path: linePath(cell, basket, columns) }
    })
  }
  if (input.wonderfulWrappers?.length) {
    features.wrappers = input.wonderfulWrappers.map(wrapper => {
      const [x, y, width] = wrapper
      const ribbons = wrapper.slice(3, 8).filter(value => value >= 0 && value <= 5).map(value => WRAPPER_COLORS[value] ?? 'red')
      const revealId = wrapper.slice(8, 10).find(value => value in WRAPPER_REVEAL)
      const revealSpecial = revealId === undefined ? undefined : WRAPPER_REVEAL[revealId]
      const safeWidth = width >= 2 ? 2 : 1
      const wrapperCells = Array.from({ length: safeWidth }, (_, offset) => cellAt(x + offset, y, columns))
      if (wrapperCells.some(cell => cell >= cells)) throw new Error('wrapper coordinate is outside the board')
      return {
        cells: wrapperCells,
        ribbons: ribbons.length ? ribbons : ['red'],
        ...(revealSpecial ? { revealSpecial, revealColor: ribbons[0] ?? 'red' } : {}),
      }
    })
  }

  if (input.tileGroups?.length) {
    const groups: TileGroupSpec[] = []
    for (const group of input.tileGroups) {
      const groupCells = group.tiles.map(([x, y]) => cellAt(x, y, columns))
      if (groupCells.some(cell => cell >= cells)) throw new Error('tileGroup coordinate is outside the board')
      if (group.type === 'gummyRope') groups.push({ type: 'gummyRope', cells: groupCells, layers: 3 })
      else if (group.type === 'heavyLayered') groups.push({ type: 'heavyLayered', cells: groupCells, layers: 2 })
      else if (group.type === 'colorCluster') {
        const code = typeof group.params?.colors === 'string' ? group.params.colors : '0000'
        const digits = [...code].map(char => Number(char))
        const colors = groupCells.map((_, index) => CLUSTER_COLORS[(Number.isInteger(digits[index]) ? digits[index]! : index) % CLUSTER_COLORS.length] ?? 'red')
        groups.push({ type: 'colorCluster', cells: groupCells, colors })
      } else {
        const strengthValue = group.params?.strength
        const strength = typeof strengthValue === 'number' && Number.isInteger(strengthValue) ? Math.min(5, Math.max(1, strengthValue)) : 1
        groups.push({ type: 'nest', cells: groupCells, strength })
      }
    }
    if (groups.length) features.tileGroups = groups
  }

  if (decoded.cakeBombCells.length) features.cakeBombs = decoded.cakeBombCells.map(cell => ({ cells: [cell], layers: 1 }))
  if ((input.fallingIcingLevel ?? 0) > 0) {
    const layers = Math.min(5, Math.max(1, input.fallingIcingLevel!))
    let cell = -1
    for (let index = cells - 1; index >= 0; index--) {
      if (decoded.playable[index] && !decoded.licoriceSquares[index] && !decoded.frosting[index] && !decoded.chocolate[index]) {
        cell = index
        break
      }
    }
    if (cell >= 0) features.fallingIcing = [{ cell, layers }]
    else warnings.push('fallingIcingLevel present but no playable cell available')
  }
  if (decoded.pepperCandyCells.length) {
    const countdown = Math.min(99, Math.max(1, input.pepperCandyExplosionTurns ?? 5))
    features.candyBombs = decoded.pepperCandyCells.map(cell => ({ cell, countdown }))
  }
  if (decoded.frogCells.length) {
    if (decoded.frogCells.length > 1) warnings.push('Multiple frog tiles decoded; using the first cell')
    const stomachSize = Math.max(1, input.frogStomachSize ?? 5)
    features.frog = { cell: decoded.frogCells[0]!, stomachSize, fed: 0, active: true }
  }
  if (decoded.ingredientCells.length) {
    features.ingredients = decoded.ingredientCells.map(cell => ({ cell, kind: 'gummi' as const }))
  }
  const declaredCollectors = (input.ingredientCollectors ?? [])
    .filter(cell => Number.isInteger(cell) && cell >= 0 && cell < cells && decoded.playable[cell])
  const collectors = [...new Set([...decoded.ingredientCollectors, ...declaredCollectors])]
  if (collectors.length) features.ingredientCollectors = collectors

  const moonstruckFieldsPresent = input.initialMovesUntilMoonStruck !== undefined
    || input.initialMovesDuringMoonStruck !== undefined
    || input.leftWeightToTriggerMoonStruck !== undefined
    || input.rightWeightToTriggerMoonStruck !== undefined
    || input.totalWeightToTriggerMoonStruck !== undefined
  if (moonstruckFieldsPresent) {
    if (input.leftWeightToTriggerMoonStruck !== undefined || input.rightWeightToTriggerMoonStruck !== undefined || input.totalWeightToTriggerMoonStruck !== undefined) approximateFields.add('moonstruckWeights')
    features.moonstruck = {
      initialMovesUntil: Math.min(50, Math.max(0, input.initialMovesUntilMoonStruck ?? 0)),
      duration: Math.min(20, Math.max(0, input.initialMovesDuringMoonStruck ?? 5)),
      ...(input.totalWeightToTriggerMoonStruck !== undefined ? { totalWeight: input.totalWeightToTriggerMoonStruck } : {}),
      ...(input.leftWeightToTriggerMoonStruck !== undefined ? { leftWeight: input.leftWeightToTriggerMoonStruck } : {}),
      ...(input.rightWeightToTriggerMoonStruck !== undefined ? { rightWeight: input.rightWeightToTriggerMoonStruck } : {}),
      ...(input.useTotalWeightConditionToTriggerMoonStruck !== undefined ? { useTotalWeightCondition: input.useTotalWeightConditionToTriggerMoonStruck } : {}),
      ...(input.useSplitWeightConditionToTriggerMoonStruck !== undefined ? { useSplitWeightCondition: input.useSplitWeightConditionToTriggerMoonStruck } : {}),
      ...(input.maxAllowedScaleDiff !== undefined ? { maxAllowedScaleDiff: input.maxAllowedScaleDiff } : {}),
    }
  }
  if (input.isOwlModeEnabled) {
    features.owlMode = true
    approximateFields.add('isOwlModeEnabled')
  }

  if (input.rainbowRapidsTargets !== undefined && input.gameModeName.startsWith('Rainbow Rapids')) {
    approximateFields.add('rainbowRapidsTargets')
    const path = decoded.playable.flatMap((playable, index) => playable && decoded.jelly[index]! > 0 ? [index] : [])
    const fallbackPath = path.length ? path : decoded.playable.flatMap((playable, index) => playable ? [index] : [])
    if (fallbackPath.length) {
      features.rainbowRapids = {
        path: fallbackPath,
        faucet: fallbackPath[0]!,
        mold: fallbackPath[fallbackPath.length - 1]!,
        target: Math.min(500, Math.max(1, input.rainbowRapidsTargets)),
      }
    } else {
      warnings.push('Rainbow Rapids mode has no playable path cells')
    }
  }

  const hasFeatures = Object.keys(features).length > 0
  if (hasFeatures) {
    for (const field of ['cannons', 'ammoCannons'] as const) {
      if ((input[field]?.length ?? 0) > 0 && unsupportedCannonAmmo.size > 0) unsupportedFields.add(field)
    }
  }

  const initialPieces: InitialPieceSpec[] = decoded.candyOverrides.map(override => ({
    cell: override.cell,
    ...(override.color ? { color: override.color } : {}),
    ...(override.special ? { special: override.special } : {}),
    ...(override.modifier ? { modifier: override.modifier } : {}),
  }))

  const mode = REFERENCE_GAME_MODE_CANONICAL[input.gameModeName]
  const activeColors = Math.min(6, Math.max(2, input.numberOfColours ?? 6))
  const weights = Array.from({ length: 6 }, (_, index) => index < activeColors ? 1 : 0) as Level['weights']
  const topology = buildTopology(decoded, features, rows, columns)
  const topologyPlayable = topology.playable as readonly boolean[]
  for (const piece of initialPieces) {
    if (topologyPlayable[piece.cell] === false) unsupportedFields.add('tileMap')
  }
  const rawId = typeof input.levelId === 'string' || typeof input.levelId === 'number'
    ? String(input.levelId)
    : typeof rawRecord.id_meta === 'string' || typeof rawRecord.id_meta === 'number'
      ? String(rawRecord.id_meta)
      : 'level'
  const id = meta.id ?? `reference-${rawId}`
  const level = LevelSchema.parse({
    id,
    version: 1,
    topology,
    title: meta.title ?? `Reference ${id}`,
    mode,
    moves: Math.min(100, Math.max(1, input.moveLimit)),
    targetColor: COLOR_PALETTE[0],
    targetCount: 1,
    starThresholds: [input.scoreTargets[0], input.scoreTargets[1], input.scoreTargets[2]],
    weights,
    seed: input.randomSeed ?? 1,
    jelly: [...decoded.jelly],
    frosting: [...decoded.frosting],
    chocolate: [...decoded.chocolate],
    ...(objectives.length ? { objectives } : {}),
    ...(initialPieces.length ? { initialPieces } : {}),
    ...(hasFeatures ? { features } : {}),
  })

  const report: ReferenceAdaptationReport = {
    supportedFields: [...supportedFields].sort(),
    approximateFields: [...approximateFields].sort(),
    unsupportedFields: [...unsupportedFields].sort(),
    excludedFields: [...excludedFields].sort(),
    neutralFields: [...neutralFields].sort(),
    unsupportedTokens: decoded.unsupportedTokens,
    approximateTokens: decoded.approximateTokens,
    unsupportedOrderItems: [...unsupportedOrderItems].sort((a, b) => a - b),
    unsupportedCannonAmmo: [...unsupportedCannonAmmo].sort((a, b) => a - b),
    unsupportedMixerElements: [...unsupportedMixerElements].sort((a, b) => a - b),
    warnings,
    supported: unsupportedFields.size === 0
      && decoded.unsupportedTokens.length === 0
      && unsupportedOrderItems.size === 0
      && unsupportedCannonAmmo.size === 0
      && unsupportedMixerElements.size === 0,
    approximate: approximateFields.size > 0 || decoded.approximateTokens.length > 0,
  }
  return { level, report }
}

export function decodeReferenceLevelCells(tileMap: readonly (readonly string[])[]): {
  readonly rows: number
  readonly columns: number
  readonly playable: readonly boolean[]
  readonly tokensByCell: readonly (readonly string[])[]
} {
  const rows = tileMap.length
  const columns = tileMap[0]?.length ?? 0
  const playable: boolean[] = []
  const tokensByCell: string[][] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const cell = tileMap[row]?.[column] ?? ''
      const tokens = tokensOfCell(cell)
      tokensByCell.push(tokens)
      playable.push(!tokens.includes('000'))
    }
  }
  return { rows, columns, playable, tokensByCell }
}

export function referenceCellHasToken(cell: string, token: string): boolean {
  return hasToken(cell, token)
}
