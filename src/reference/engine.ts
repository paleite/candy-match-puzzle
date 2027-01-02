import { orderItemLabel, orderItemMatchesCandy } from './order-items'
import { type DecodedTileMap, decodeReferenceTileMap, emptyDecodedTileMap } from './tilemap'
import {
  type MagicMixerSpec,
  REFERENCE_COLORS,
  REFERENCE_SPECIALS,
  type ReferenceCandyModifier,
  type ReferenceColor,
  type ReferenceFeatureState,
  type ReferenceGameState,
  type ReferenceIngredientKind,
  type ReferenceInitialPiece,
  type ReferenceLevelDefinition,
  type ReferenceObjective,
  type ReferenceObjectiveProgress,
  type ReferencePiece,
  type ReferenceSpecial,
  type ReferenceTurnResult,
  type SugarChestSpec,
} from './types'

const EVENT_LIMIT = 40
const CASCADE_LIMIT = 64
const WORK_LIMIT = 4096

const METRIC_KEYS = [
  'orderItemsCollected',
  'orderLocksUnlocked',
  'sugarKeysCollected',
  'sugarChestsRemoved',
  'mixerHits',
  'mixerSpawned',
  'mixersRemoved',
  'cannonsSpawned',
  'conveyorMoves',
  'portalsUsed',
  'skullHits',
  'skullMoved',
  'skullsDestroyed',
  'cobraCharged',
  'cobrasActivated',
  'wrapperHits',
  'wrappersRevealed',
  'tileGroupHits',
  'tileGroupsRemoved',
  'colorClusterPieces',
  'nestHits',
  'nestsHatched',
  'cakeBombHits',
  'cakeBombsExploded',
  'candyBombsCleared',
  'candyBombExplosions',
  'fallingIcingHits',
  'fallingIcingMoved',
  'licoriceLocksRemoved',
  'licoriceSquaresRemoved',
  'marmaladeRemoved',
  'frostingRemoved',
  'luckyCollected',
  'chameleonChanged',
  'mysteryGood',
  'mysteryBad',
  'timeCandyCollected',
  'extraMovesCollected',
  'frogFed',
  'frogActivated',
  'moonstruckTriggered',
  'moonstruckCleared',
  'ingredientsCollected',
  'ingredientsSpawned',
  'rainbowRapidsProgress',
  'specialsCreated',
  'specialsActivated',
  'jellyCleared',
  'candiesCleared',
] as const

type MetricKey = typeof METRIC_KEYS[number]

const SCORE = {
  candyRemoval: 20,
  specialRemoval: 60,
  specialCreation: {
    horizontal: 40,
    vertical: 40,
    wrapped: 60,
    bomb: 80,
    fish: 40,
  },
  specialActivation: {
    horizontal: 30,
    vertical: 30,
    wrapped: 50,
    bomb: 80,
    fish: 30,
  },
  jellyLayer: 40,
  frostingLayer: 60,
  marmaladeLayer: 30,
  chocolate: 50,
  licoriceSquare: 30,
  licoriceLock: 20,
  sugarChest: 50,
  sugarKey: 20,
  magicMixer: 40,
  skullHit: 10,
  skullDestroyed: 50,
  cobraCharged: 10,
  cobraActivated: 80,
  wrapperHit: 10,
  wrapperRevealed: 40,
  tileGroupHit: 10,
  tileGroupRemoved: 40,
  nestHatched: 80,
  cakeBombHit: 20,
  cakeBombExploded: 80,
  fallingIcingHit: 10,
  ingredientCollected: 100,
  candyBombCleared: 20,
  lucky: 20,
  mysteryGood: 500,
  timeCandy: 20,
  extraMoves: 20,
  frogFed: 10,
  frogActivated: 80,
} as const

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T

type DraftCandy = {
  kind: 'candy'
  id: number
  color: ReferenceColor
  special?: ReferenceSpecial
  modifier?: ReferenceCandyModifier
  locked?: boolean
  bombCountdown?: number
}

type DraftIngredient = {
  kind: 'ingredient'
  id: number
  ingredient: ReferenceIngredientKind
}

type DraftPiece = DraftCandy | DraftIngredient
type DraftFeatures = DeepMutable<ReferenceFeatureState>
type DraftTileGroup = DraftFeatures['tileGroups'][number]

type DraftState = Omit<DeepMutable<ReferenceGameState>, 'level' | 'board'> & Readonly<{
  level: ReferenceLevelDefinition
  board: (DraftPiece | null)[]
}>

type IdAllocator = { next: number }

type ActivateWork = Readonly<{
  kind: 'activate'
  special: ReferenceSpecial
  cell: number
  color: ReferenceColor
  targetColor?: ReferenceColor
}>

type ClearWork = Readonly<{ kind: 'clear'; cells: readonly number[] }>
type WorkItem = ActivateWork | ClearWork

type TurnContext = {
  playable: readonly boolean[]
  ids: IdAllocator
  work: WorkItem[]
  protectedCells: Set<number>
  gravityAnchors: Set<number>
  cascadeCount: number
  swapCells: readonly [number, number]
}

type HitEvent = {
  readonly mode: 'match' | 'direct'
  readonly color?: ReferenceColor
  readonly hitKeys: Set<string>
}

type MatchRun = Readonly<{
  orientation: 'h' | 'v'
  color: ReferenceColor
  cells: readonly number[]
}>

type MatchGroup = Readonly<{
  cells: readonly number[]
  color: ReferenceColor
  createdSpecial?: ReferenceSpecial
  anchor?: number
}>

type OrderObjective = Extract<ReferenceObjective, { type: 'ORDER' }>
type IngredientsObjective = Extract<ReferenceObjective, { type: 'INGREDIENTS' }>
type RainbowObjective = Extract<ReferenceObjective, { type: 'RAINBOW_RAPIDS' }>
type ObjectiveView = Pick<ReferenceGameState, 'level' | 'jellyTotal' | 'jellyRemaining' | 'orders' | 'features'>
type BlockerView = Pick<ReferenceGameState, 'frosting' | 'chocolate' | 'features'>

type ColorOption = Readonly<{ color: ReferenceColor; weight: number }>

function isOrderObjective(objective: ReferenceObjective): objective is OrderObjective {
  return objective.type === 'ORDER'
}

function isIngredientsObjective(objective: ReferenceObjective): objective is IngredientsObjective {
  return objective.type === 'INGREDIENTS'
}

function isRainbowObjective(objective: ReferenceObjective): objective is RainbowObjective {
  return objective.type === 'RAINBOW_RAPIDS'
}

function isInBounds(rows: number, columns: number, cell: number): boolean {
  return Number.isInteger(cell) && cell >= 0 && cell < rows * columns
}

function orthogonalNeighbors(rows: number, columns: number, cell: number): number[] {
  if (!isInBounds(rows, columns, cell)) return []
  const row = Math.floor(cell / columns)
  const column = cell % columns
  const neighbors: number[] = []
  if (row > 0) neighbors.push(cell - columns)
  if (row + 1 < rows) neighbors.push(cell + columns)
  if (column > 0) neighbors.push(cell - 1)
  if (column + 1 < columns) neighbors.push(cell + 1)
  return neighbors
}

function hashInts(...values: readonly number[]): number {
  let hash = 2166136261
  for (const value of values) {
    hash = (hash ^ (Math.trunc(value) >>> 0)) >>> 0
    hash = Math.imul(hash, 16777619) >>> 0
    hash = (hash ^ (hash >>> 13)) >>> 0
    hash = Math.imul(hash, 0x5bd1e995) >>> 0
    hash = (hash ^ (hash >>> 15)) >>> 0
  }
  return hash >>> 0
}

function unitFromHash(hash: number): number {
  return (hash >>> 0) / 4294967296
}

function colorOptions(level: ReferenceLevelDefinition): readonly ColorOption[] {
  const rawLimit = level.numberOfColours
  const limit = rawLimit === undefined || !Number.isFinite(rawLimit)
    ? REFERENCE_COLORS.length
    : Math.max(1, Math.min(REFERENCE_COLORS.length, Math.trunc(rawLimit)))
  const options: ColorOption[] = []
  for (let index = 0; index < limit; index++) {
    const color = REFERENCE_COLORS[index]
    if (color === undefined) continue
    const weight = level.weights[index] ?? 0
    if (weight > 0) options.push({ color, weight })
  }
  if (options.length === 0) {
    for (let index = 0; index < limit; index++) {
      const color = REFERENCE_COLORS[index]
      if (color !== undefined) options.push({ color, weight: 1 })
    }
  }
  if (options.length === 0) options.push({ color: 'red', weight: 1 })
  return options
}

function pickWeightedColor(options: readonly ColorOption[], random: number): ReferenceColor {
  const total = options.reduce((sum, option) => sum + option.weight, 0)
  if (total <= 0) return options[0]?.color ?? 'red'
  let threshold = random * total
  for (const option of options) {
    threshold -= option.weight
    if (threshold < 0) return option.color
  }
  return options[options.length - 1]?.color ?? 'red'
}

function pickColor(level: ReferenceLevelDefinition, random: number, forbidden?: ReadonlySet<ReferenceColor>): ReferenceColor {
  const options = colorOptions(level)
  if (!forbidden || forbidden.size === 0) return pickWeightedColor(options, random)
  const allowed = options.filter(option => !forbidden.has(option.color))
  return pickWeightedColor(allowed.length > 0 ? allowed : options, random)
}

function emptyMetrics(): Record<string, number> {
  const metrics: Record<string, number> = {}
  for (const key of METRIC_KEYS) metrics[key] = 0
  return metrics
}

function bump(draft: DraftState, key: MetricKey, amount = 1): void {
  draft.metrics[key] = (draft.metrics[key] ?? 0) + amount
}

function addEvent(draft: DraftState, message: string): void {
  draft.events.push(message)
  if (draft.events.length > EVENT_LIMIT) draft.events.splice(0, draft.events.length - EVENT_LIMIT)
}

function nextIdFrom(allocator: IdAllocator): number {
  const id = allocator.next
  allocator.next = id + 1
  return id
}

function makeCandy(id: number, color: ReferenceColor, special?: ReferenceSpecial): DraftCandy {
  return {
    kind: 'candy',
    id,
    color,
    ...(special !== undefined ? { special } : {}),
  }
}

function specialLabel(special: ReferenceSpecial): string {
  if (special === 'horizontal') return 'Horizontal striped'
  if (special === 'vertical') return 'Vertical striped'
  if (special === 'wrapped') return 'Wrapped'
  if (special === 'bomb') return 'Color bomb'
  return 'Fish'
}

function resolvePlayable(level: ReferenceLevelDefinition, rows: number, columns: number): boolean[] {
  const cells = rows * columns
  if (level.tileMap === undefined) {
    return Array.from({ length: cells }, (_, index) => level.playable[index] ?? false)
  }
  const decoded = decodeReferenceTileMap(level.tileMap, rows, columns)
  return Array.from(
    { length: cells },
    (_, index) => (level.playable[index] ?? false) && (decoded.playable[index] ?? false),
  )
}

function configuredObjectives(level: ReferenceLevelDefinition): readonly ReferenceObjective[] {
  if (level.objectives !== undefined) return [...level.objectives]
  const mode = level.gameModeName
  const objectives: ReferenceObjective[] = []
  if (mode.includes('Order')) {
    for (const entry of level.itemsToOrder ?? []) {
      objectives.push({ type: 'ORDER', item: entry.item, amount: entry.quantity })
    }
  }
  if (mode.includes('Jelly') || mode === 'Light up') objectives.push({ type: 'JELLY' })
  if (mode.toLowerCase().includes('drop')) {
    const amount = Math.max(level.ingredients?.length ?? 1, 1)
    objectives.push({ type: 'INGREDIENTS', amount })
  }
  if (mode.startsWith('Rainbow Rapids')) {
    const amount = level.rainbowRapids?.target ?? level.rainbowRapids?.path.length ?? 1
    objectives.push({ type: 'RAINBOW_RAPIDS', amount })
  }
  return objectives
}

function buildOrders(level: ReferenceLevelDefinition, objectives: readonly ReferenceObjective[]): DraftState['orders'] {
  const orderObjectives = objectives.filter(isOrderObjective)
  const specs: readonly Readonly<{ item: number; quantity: number }>[] = orderObjectives.length > 0
    ? orderObjectives.map(objective => ({ item: objective.item, quantity: objective.amount }))
    : (level.itemsToOrder ?? [])
  return specs.map(spec => ({
    item: spec.item,
    label: orderItemLabel(spec.item),
    total: spec.quantity,
    remaining: spec.quantity,
  }))
}

function computeObjectives(state: ObjectiveView): ReferenceObjectiveProgress[] {
  return configuredObjectives(state.level).map((objective): ReferenceObjectiveProgress => {
    switch (objective.type) {
      case 'JELLY':
        return { type: 'JELLY', total: state.jellyTotal, remaining: state.jellyRemaining }
      case 'ORDER': {
        const progress = state.orders.find(order => order.item === objective.item)
        return {
          type: 'ORDER',
          item: objective.item,
          label: orderItemLabel(objective.item),
          total: objective.amount,
          remaining: progress ? progress.remaining : objective.amount,
        }
      }
      case 'INGREDIENTS':
        return {
          type: 'INGREDIENTS',
          total: objective.amount,
          remaining: Math.max(0, objective.amount - state.features.ingredientsCollected),
        }
      case 'RAINBOW_RAPIDS':
        return {
          type: 'RAINBOW_RAPIDS',
          total: objective.amount,
          remaining: Math.max(0, objective.amount - (state.features.rainbowRapids?.progress ?? 0)),
        }
    }
  })
}

function objectivesAreComplete(state: ObjectiveView): boolean {
  return computeObjectives(state).every(objective => objective.remaining <= 0)
}

export function referenceObjectives(state: ReferenceGameState): readonly ReferenceObjectiveProgress[] {
  return computeObjectives(state)
}

export function referenceObjectivesComplete(state: ReferenceGameState): boolean {
  return objectivesAreComplete(state)
}

/** 0 below the one-star threshold; otherwise the highest reached threshold (3 >= targets[2], 2 >= targets[1], 1 >= targets[0]). */
export function referenceStarsForScore(score: number, scoreTargets: readonly [number, number, number]): 0 | 1 | 2 | 3 {
  if (score >= scoreTargets[2]) return 3
  if (score >= scoreTargets[1]) return 2
  if (score >= scoreTargets[0]) return 1
  return 0
}

function hasHardBlocker(
  features: ReferenceFeatureState,
  frosting: readonly number[],
  chocolate: readonly boolean[],
  cell: number,
): boolean {
  if ((frosting[cell] ?? 0) > 0) return true
  if (chocolate[cell] === true) return true
  if (features.licoriceSquares[cell] === true) return true
  if (features.sugarChests.some(chest => !chest.removed && chest.cell === cell)) return true
  if (features.magicMixers.some(mixer => !mixer.removed && mixer.cell === cell)) return true
  if (features.skulls.some(skull => !skull.destroyed && skull.cell === cell)) return true
  if (features.cobras.some(cobra => !cobra.done && cobra.cell === cell)) return true
  if (features.wrappers.some(wrapper => !wrapper.removed && wrapper.cells.includes(cell))) return true
  if (features.tileGroups.some(group => !group.removed && group.cells.includes(cell))) return true
  if (features.cakeBombs.some(bomb => !bomb.removed && bomb.cells.includes(cell))) return true
  if (features.fallingIcing.some(icing => !icing.removed && icing.cell === cell)) return true
  if (features.cannons.some(cannon => cannon.cell === cell)) return true
  const frog = features.frog
  if (frog && !frog.done && frog.cell === cell) return true
  return false
}

function isHardBlockerCell(state: BlockerView, cell: number): boolean {
  return hasHardBlocker(state.features, state.frosting, state.chocolate, cell)
}

function isActiveOrderLockCell(state: Pick<ReferenceGameState, 'features'>, cell: number): boolean {
  return state.features.orderLocks.some(lock => !lock.unlocked && lock.cells.includes(cell))
}

function isFreeCellForFeature(draft: DraftState, ctx: TurnContext, cell: number): boolean {
  if (!isInBounds(draft.rows, draft.columns, cell)) return false
  if (!ctx.playable[cell]) return false
  if (draft.board[cell]) return false
  if (isHardBlockerCell(draft, cell)) return false
  if (isActiveOrderLockCell(draft, cell)) return false
  if ((draft.marmalade[cell] ?? 0) > 0) return false
  return true
}

function initialPieceToDraft(piece: ReferenceInitialPiece, id: number): DraftPiece {
  if (piece.kind === 'ingredient') return { kind: 'ingredient', id, ingredient: piece.ingredient }
  return {
    kind: 'candy',
    id,
    color: piece.color,
    ...(piece.special !== undefined ? { special: piece.special } : {}),
    ...(piece.modifier !== undefined ? { modifier: piece.modifier } : {}),
    ...(piece.locked !== undefined ? { locked: piece.locked } : {}),
    ...(piece.bombCountdown !== undefined ? { bombCountdown: piece.bombCountdown } : {}),
  }
}

function ensureInitialCandy(
  board: (DraftPiece | null)[],
  ids: IdAllocator,
  level: ReferenceLevelDefinition,
  cell: number,
): DraftCandy {
  const existing = board[cell]
  if (existing && existing.kind === 'candy') return existing
  const id = nextIdFrom(ids)
  const color = pickColor(level, unitFromHash(hashInts(level.seed, cell, id, 0x77)))
  const candy = makeCandy(id, color)
  board[cell] = candy
  return candy
}

function buildLayer<T>(explicit: readonly T[] | undefined, decoded: readonly T[], cells: number, fallback: T): T[] {
  return Array.from(
    { length: cells },
    (_, index) => explicit !== undefined ? (explicit[index] ?? fallback) : (decoded[index] ?? fallback),
  )
}

function cakeBombComponents(
  decodedCells: ReadonlySet<number>,
  rows: number,
  columns: number,
): number[][] {
  const visited = new Set<number>()
  const components: number[][] = []
  for (const start of [...decodedCells].sort((a, b) => a - b)) {
    if (visited.has(start)) continue
    const component: number[] = []
    const queue: number[] = [start]
    visited.add(start)
    let head = 0
    while (head < queue.length) {
      const current = queue[head]
      head += 1
      if (current === undefined) continue
      component.push(current)
      const row = Math.floor(current / columns)
      const column = current % columns
      const neighbors: number[] = []
      if (row > 0) neighbors.push(current - columns)
      if (row + 1 < rows) neighbors.push(current + columns)
      if (column > 0) neighbors.push(current - 1)
      if (column + 1 < columns) neighbors.push(current + 1)
      for (const neighbor of neighbors) {
        if (!decodedCells.has(neighbor) || visited.has(neighbor)) continue
        visited.add(neighbor)
        queue.push(neighbor)
      }
    }
    component.sort((a, b) => a - b)
    components.push(component)
  }
  return components
}

function buildInitialFeatures(
  level: ReferenceLevelDefinition,
  rows: number,
  columns: number,
  objectives: readonly ReferenceObjective[],
  decoded: DecodedTileMap,
): DraftFeatures {
  const cells = rows * columns

  const orderLocks: DraftFeatures['orderLocks'] = (level.orderLocks ?? []).map(spec => {
    const lockCells: number[] = []
    for (let y = spec.y; y < spec.y + spec.height; y++) {
      for (let x = spec.x; x < spec.x + spec.width; x++) {
        if (y >= 0 && y < rows && x >= 0 && x < columns) lockCells.push(y * columns + x)
      }
    }
    return {
      x: spec.x,
      y: spec.y,
      width: spec.width,
      height: spec.height,
      cells: lockCells,
      item: spec.item,
      total: spec.quantity,
      remaining: spec.quantity,
      unlocked: false,
    }
  })

  const sugarChests: DraftFeatures['sugarChests'] = []
  const chestSlots = new Map<number, number>()
  const putChest = (spec: SugarChestSpec): void => {
    const existing = chestSlots.get(spec.cell)
    if (existing !== undefined) {
      sugarChests[existing] = { cell: spec.cell, layers: spec.layers, removed: false }
      return
    }
    chestSlots.set(spec.cell, sugarChests.length)
    sugarChests.push({ cell: spec.cell, layers: spec.layers, removed: false })
  }
  for (const spec of decoded.sugarChests) putChest(spec)
  for (const spec of level.sugarChests ?? []) putChest(spec)

  const magicMixers: DraftFeatures['magicMixers'] = []
  const mixerSlots = new Map<number, number>()
  const putMixer = (cell: number, spec?: MagicMixerSpec): void => {
    const hits = spec?.hits ?? 5
    const mixer: DraftFeatures['magicMixers'][number] = {
      cell,
      hits,
      maxHits: hits,
      interval: spec?.interval ?? 3,
      turnsSinceSpawn: spec?.turnsSinceSpawn ?? 0,
      elements: spec?.elements !== undefined ? [...spec.elements] : ['chocolate'],
      amount: spec?.amount ?? 1,
      removed: false,
      spawned: 0,
    }
    const existing = mixerSlots.get(cell)
    if (existing !== undefined) {
      magicMixers[existing] = mixer
      return
    }
    mixerSlots.set(cell, magicMixers.length)
    magicMixers.push(mixer)
  }
  for (let cell = 0; cell < decoded.magicMixerCells.length; cell++) {
    if (decoded.magicMixerCells[cell] === true) putMixer(cell)
  }
  for (const spec of level.magicMixers ?? []) putMixer(spec.cell, spec)

  const cannons: DraftFeatures['cannons'] = []
  const cannonSlots = new Map<number, number>()
  const putCannon = (cell: number, ammo: readonly ReferenceColor[]): void => {
    const cannon: DraftFeatures['cannons'][number] = {
      cell,
      ammo: ammo.length > 0 ? [...ammo] : ['red'],
      cursor: 0,
      spawned: 0,
    }
    const existing = cannonSlots.get(cell)
    if (existing !== undefined) {
      cannons[existing] = cannon
      return
    }
    cannonSlots.set(cell, cannons.length)
    cannons.push(cannon)
  }
  for (const cell of decoded.candyCannons) putCannon(cell, ['red'])
  for (const spec of level.cannons ?? []) putCannon(spec.cell, spec.ammo)

  const gates: DraftFeatures['gates'] = (level.gates ?? []).map(spec => ({
    from: spec.from,
    to: spec.to,
    direction: spec.direction,
    portal: spec.portal ?? 0,
  }))

  const portals: DraftFeatures['portals'] = (level.portals ?? []).map(spec => ({
    a: spec.a,
    b: spec.b,
    uses: 0,
  }))

  const skulls: DraftFeatures['skulls'] = (level.skulls ?? []).map(spec => {
    const hits = spec.hits ?? 5
    return {
      cell: spec.cell,
      pedestals: spec.pedestals.length > 0 ? [...spec.pedestals] : [spec.cell],
      hits,
      maxHits: hits,
      destroyed: false,
    }
  })

  const cobras: DraftFeatures['cobras'] = (level.cobras ?? []).map(spec => ({
    cell: spec.cell,
    charge: spec.charge ?? 0,
    maxCharge: spec.maxCharge ?? 5,
    basket: spec.basket,
    path: [...spec.path],
    done: false,
  }))

  const wrappers: DraftFeatures['wrappers'] = (level.wrappers ?? []).map(spec => ({
    cells: [...spec.cells],
    ribbons: [...spec.ribbons],
    ...(spec.revealSpecial !== undefined ? { revealSpecial: spec.revealSpecial } : {}),
    ...(spec.revealColor !== undefined ? { revealColor: spec.revealColor } : {}),
    removed: false,
  }))

  const tileGroups: DraftFeatures['tileGroups'] = (level.tileGroups ?? []).map((spec): DraftTileGroup => {
    if (spec.type === 'gummyRope') {
      return {
        type: 'gummyRope',
        cells: [...spec.cells],
        layers: spec.layers ?? 3,
        removed: false,
      }
    }
    if (spec.type === 'heavyLayered') {
      return {
        type: 'heavyLayered',
        cells: [...spec.cells],
        layers: spec.layers ?? 2,
        removed: false,
      }
    }
    if (spec.type === 'colorCluster') {
      const fallback = spec.colors[0] ?? 'red'
      return {
        type: 'colorCluster',
        cells: [...spec.cells],
        pieces: spec.cells.map((cell, index) => ({
          cell,
          color: spec.colors[index] ?? fallback,
          removed: false,
        })),
        removed: false,
      }
    }
    return {
      type: 'nest',
      cells: [...spec.cells],
      strength: spec.strength,
      removed: false,
      hatched: false,
    }
  })

  const cakeBombs: DraftFeatures['cakeBombs'] = []
  const explicitCakeBombs = level.cakeBombs ?? []
  const explicitCakeCells = new Set<number>()
  for (const spec of explicitCakeBombs) {
    for (const cell of spec.cells) explicitCakeCells.add(cell)
  }
  const decodedCakeCells = new Set<number>()
  for (let cell = 0; cell < cells; cell++) {
    if (decoded.cakeBombCells[cell] === true && !explicitCakeCells.has(cell)) decodedCakeCells.add(cell)
  }
  for (const component of cakeBombComponents(decodedCakeCells, rows, columns)) {
    const layers = 3
    cakeBombs.push({ cells: component, layers, maxLayers: layers, removed: false })
  }
  for (const spec of explicitCakeBombs) {
    const layers = spec.layers ?? 3
    cakeBombs.push({ cells: [...spec.cells], layers, maxLayers: layers, removed: false })
  }

  const fallingIcing: DraftFeatures['fallingIcing'] = (level.fallingIcing ?? []).map(spec => {
    const layers = spec.layers ?? 2
    return { cell: spec.cell, layers, maxLayers: layers, removed: false }
  })

  const licoriceSquares = Array.from({ length: cells }, (_, index) => decoded.licoriceSquares[index] === true)
  for (const cell of level.licoriceSquares ?? []) {
    if (isInBounds(rows, columns, cell)) licoriceSquares[cell] = true
  }

  let frog: DraftFeatures['frog']
  if (level.frog !== undefined) {
    const spec = level.frog
    frog = {
      cell: spec.cell,
      stomachSize: spec.stomachSize,
      fed: spec.fed ?? 0,
      active: spec.active ?? true,
      done: false,
    }
  } else if (decoded.frogCells.length > 0) {
    const cell = decoded.frogCells[0]
    if (cell !== undefined) {
      frog = { cell, stomachSize: 5, fed: 0, active: true, done: false }
    }
  }

  let moonstruck: DraftFeatures['moonstruck']
  if (level.moonstruck !== undefined || level.owlMode === true) {
    const spec = level.moonstruck
    moonstruck = {
      active: false,
      movesUntil: spec?.initialMovesUntil ?? 0,
      activeMovesRemaining: 0,
      duration: spec?.duration ?? 5,
      balance: 50,
      ...(spec?.colorToRemove !== undefined ? { colorToRemove: spec.colorToRemove } : {}),
    }
  }

  let rainbowRapids: DraftFeatures['rainbowRapids']
  const rainbowObjective = objectives.find(isRainbowObjective)
  if (
    level.rainbowRapids !== undefined
    || level.gameModeName.startsWith('Rainbow Rapids')
    || rainbowObjective !== undefined
  ) {
    const spec = level.rainbowRapids
    const path = spec !== undefined ? [...spec.path] : []
    const computedTarget = spec !== undefined ? (spec.target ?? spec.path.length) : 1
    const target = rainbowObjective !== undefined ? rainbowObjective.amount : computedTarget
    rainbowRapids = {
      path,
      faucet: spec?.faucet ?? 0,
      mold: spec?.mold ?? 0,
      target,
      progress: 0,
      cleared: [],
    }
  }

  let ingredientsTarget = 0
  for (const objective of objectives) {
    if (isIngredientsObjective(objective)) ingredientsTarget += objective.amount
  }

  const specialSpawners = level.specialSpawners !== undefined ? { ...level.specialSpawners } : undefined

  return {
    orderLocks,
    sugarChests,
    sugarKeysCollected: 0,
    magicMixers,
    cannons,
    gates,
    portals,
    skulls,
    cobras,
    wrappers,
    tileGroups,
    cakeBombs,
    fallingIcing,
    licoriceSquares,
    ...(frog !== undefined ? { frog } : {}),
    ...(moonstruck !== undefined ? { moonstruck } : {}),
    ingredientsTarget,
    ingredientsCollected: 0,
    ingredientsSpawned: 0,
    ...(rainbowRapids !== undefined ? { rainbowRapids } : {}),
    ...(specialSpawners !== undefined ? { specialSpawners } : {}),
  }
}

export function createReferenceGame(level: ReferenceLevelDefinition): ReferenceGameState {
  const rows = level.rows
  const columns = level.columns
  if (!Number.isInteger(rows) || rows <= 0) throw new Error('Reference level rows must be a positive integer')
  if (!Number.isInteger(columns) || columns <= 0) throw new Error('Reference level columns must be a positive integer')
  const cells = rows * columns
  if (!Array.isArray(level.playable) || level.playable.length !== cells) {
    throw new Error(`Reference level playable must contain ${cells} cells`)
  }

  const decoded = level.tileMap !== undefined
    ? decodeReferenceTileMap(level.tileMap, rows, columns)
    : emptyDecodedTileMap(rows, columns)
  const playable = Array.from(
    { length: cells },
    (_, index) => level.tileMap !== undefined
      ? ((level.playable[index] ?? false) && (decoded.playable[index] ?? false))
      : (level.playable[index] ?? false),
  )

  const jelly = buildLayer(level.jelly, decoded.jelly, cells, 0)
  const frosting = buildLayer(level.frosting, decoded.frosting, cells, 0)
  const chocolate = buildLayer(level.chocolate, decoded.chocolate, cells, false)
  const marmalade = buildLayer(level.marmalade, decoded.marmalade, cells, 0)
  const jellyTotal = jelly.reduce((sum, layers) => sum + layers, 0)

  const objectives = configuredObjectives(level)
  const orders = buildOrders(level, objectives)
  const features = buildInitialFeatures(level, rows, columns, objectives, decoded)

  const ids: IdAllocator = { next: 1 }
  const board: (DraftPiece | null)[] = Array.from({ length: cells }, () => null)
  const initialIngredientCells = new Set<number>()
  for (const override of decoded.candyOverrides) {
    if (override.ingredient !== undefined) initialIngredientCells.add(override.cell)
  }
  for (const spec of level.ingredients ?? []) initialIngredientCells.add(spec.cell)

  if (level.initialBoard !== undefined) {
    for (let cell = 0; cell < cells; cell++) {
      const source = level.initialBoard[cell]
      if (!source) continue
      board[cell] = initialPieceToDraft(source, nextIdFrom(ids))
    }
  } else {
    for (let cell = 0; cell < cells; cell++) {
      if (!playable[cell]) continue
      if (initialIngredientCells.has(cell)) continue
      if (hasHardBlocker(features, frosting, chocolate, cell)) continue
      const row = Math.floor(cell / columns)
      const column = cell % columns
      const forbidden = new Set<ReferenceColor>()
      if (column >= 2) {
        const first = board[cell - 1]
        const second = board[cell - 2]
        if (
          first && second
          && first.kind === 'candy' && second.kind === 'candy'
          && first.color === second.color
        ) {
          forbidden.add(first.color)
        }
      }
      if (row >= 2) {
        const first = board[cell - columns]
        const second = board[cell - 2 * columns]
        if (
          first && second
          && first.kind === 'candy' && second.kind === 'candy'
          && first.color === second.color
        ) {
          forbidden.add(first.color)
        }
      }
      const id = nextIdFrom(ids)
      const color = pickColor(level, unitFromHash(hashInts(level.seed, cell, id, 0x51ed)), forbidden)
      board[cell] = makeCandy(id, color)
    }
  }

  for (const override of decoded.candyOverrides) {
    const cell = override.cell
    if (!isInBounds(rows, columns, cell)) continue
    if (override.ingredient !== undefined) {
      if (!playable[cell]) continue
      board[cell] = { kind: 'ingredient', id: nextIdFrom(ids), ingredient: override.ingredient }
      continue
    }
    const piece = board[cell]
    if (!piece || piece.kind !== 'candy') continue
    if (override.color !== undefined) piece.color = override.color
    if (override.special !== undefined) piece.special = override.special
    if (override.modifier !== undefined) piece.modifier = override.modifier
    if (override.locked !== undefined) piece.locked = override.locked
    if (override.bombCountdown !== undefined) piece.bombCountdown = override.bombCountdown
  }

  const lockCells = new Set<number>()
  for (let cell = 0; cell < decoded.licoriceLocks.length; cell++) {
    if (decoded.licoriceLocks[cell] === true) lockCells.add(cell)
  }
  for (const cell of level.licoriceLocks ?? []) {
    if (isInBounds(rows, columns, cell)) lockCells.add(cell)
  }
  for (const cell of lockCells) {
    const piece = board[cell]
    if (piece && piece.kind === 'candy') piece.locked = true
  }

  for (const spec of level.candyModifiers ?? []) {
    if (!isInBounds(rows, columns, spec.cell)) continue
    const piece = ensureInitialCandy(board, ids, level, spec.cell)
    piece.modifier = spec.modifier
  }

  for (const spec of level.candyBombs ?? []) {
    if (!isInBounds(rows, columns, spec.cell)) continue
    const piece = ensureInitialCandy(board, ids, level, spec.cell)
    piece.bombCountdown = spec.countdown
  }

  for (const spec of level.ingredients ?? []) {
    if (!isInBounds(rows, columns, spec.cell)) continue
    board[spec.cell] = { kind: 'ingredient', id: nextIdFrom(ids), ingredient: spec.kind }
  }

  const state: DraftState = {
    level,
    rows,
    columns,
    board,
    jelly,
    frosting,
    chocolate,
    marmalade,
    jellyTotal,
    jellyRemaining: jellyTotal,
    moves: level.moveLimit,
    score: 0,
    stars: 0,
    status: 'playing',
    turn: 0,
    ...(level.timeLimit !== undefined ? { timeRemaining: level.timeLimit } : {}),
    orders,
    features,
    metrics: emptyMetrics(),
    events: [],
  }
  return state
}

function cloneTileGroup(group: ReferenceFeatureState['tileGroups'][number]): DraftTileGroup {
  if (group.type === 'colorCluster') {
    return {
      type: 'colorCluster',
      cells: [...group.cells],
      pieces: group.pieces.map(piece => ({ cell: piece.cell, color: piece.color, removed: piece.removed })),
      removed: group.removed,
    }
  }
  if (group.type === 'nest') {
    return {
      type: 'nest',
      cells: [...group.cells],
      strength: group.strength,
      removed: group.removed,
      hatched: group.hatched,
      ...(group.ingredientCell !== undefined ? { ingredientCell: group.ingredientCell } : {}),
    }
  }
  if (group.type === 'gummyRope') {
    return { type: 'gummyRope', cells: [...group.cells], layers: group.layers, removed: group.removed }
  }
  return { type: 'heavyLayered', cells: [...group.cells], layers: group.layers, removed: group.removed }
}

function cloneFeatures(features: ReferenceFeatureState): DraftFeatures {
  return {
    orderLocks: features.orderLocks.map(lock => ({
      x: lock.x,
      y: lock.y,
      width: lock.width,
      height: lock.height,
      cells: [...lock.cells],
      item: lock.item,
      total: lock.total,
      remaining: lock.remaining,
      unlocked: lock.unlocked,
    })),
    sugarChests: features.sugarChests.map(chest => ({
      cell: chest.cell,
      layers: chest.layers,
      removed: chest.removed,
    })),
    sugarKeysCollected: features.sugarKeysCollected,
    magicMixers: features.magicMixers.map(mixer => ({
      cell: mixer.cell,
      hits: mixer.hits,
      maxHits: mixer.maxHits,
      interval: mixer.interval,
      turnsSinceSpawn: mixer.turnsSinceSpawn,
      elements: [...mixer.elements],
      amount: mixer.amount,
      removed: mixer.removed,
      spawned: mixer.spawned,
    })),
    cannons: features.cannons.map(cannon => ({
      cell: cannon.cell,
      ammo: [...cannon.ammo],
      cursor: cannon.cursor,
      spawned: cannon.spawned,
    })),
    gates: features.gates.map(gate => ({
      from: gate.from,
      to: gate.to,
      direction: gate.direction,
      portal: gate.portal,
    })),
    portals: features.portals.map(portal => ({ a: portal.a, b: portal.b, uses: portal.uses })),
    skulls: features.skulls.map(skull => ({
      cell: skull.cell,
      pedestals: [...skull.pedestals],
      hits: skull.hits,
      maxHits: skull.maxHits,
      destroyed: skull.destroyed,
    })),
    cobras: features.cobras.map(cobra => ({
      cell: cobra.cell,
      charge: cobra.charge,
      maxCharge: cobra.maxCharge,
      basket: cobra.basket,
      path: [...cobra.path],
      done: cobra.done,
    })),
    wrappers: features.wrappers.map(wrapper => ({
      cells: [...wrapper.cells],
      ribbons: [...wrapper.ribbons],
      ...(wrapper.revealSpecial !== undefined ? { revealSpecial: wrapper.revealSpecial } : {}),
      ...(wrapper.revealColor !== undefined ? { revealColor: wrapper.revealColor } : {}),
      removed: wrapper.removed,
      ...(wrapper.revealedSpecial !== undefined ? { revealedSpecial: wrapper.revealedSpecial } : {}),
    })),
    tileGroups: features.tileGroups.map(cloneTileGroup),
    cakeBombs: features.cakeBombs.map(bomb => ({
      cells: [...bomb.cells],
      layers: bomb.layers,
      maxLayers: bomb.maxLayers,
      removed: bomb.removed,
    })),
    fallingIcing: features.fallingIcing.map(icing => ({
      cell: icing.cell,
      layers: icing.layers,
      maxLayers: icing.maxLayers,
      removed: icing.removed,
    })),
    licoriceSquares: [...features.licoriceSquares],
    ...(features.frog !== undefined
      ? {
          frog: {
            cell: features.frog.cell,
            stomachSize: features.frog.stomachSize,
            fed: features.frog.fed,
            active: features.frog.active,
            done: features.frog.done,
          },
        }
      : {}),
    ...(features.moonstruck !== undefined
      ? {
          moonstruck: {
            active: features.moonstruck.active,
            movesUntil: features.moonstruck.movesUntil,
            activeMovesRemaining: features.moonstruck.activeMovesRemaining,
            duration: features.moonstruck.duration,
            balance: features.moonstruck.balance,
            ...(features.moonstruck.colorToRemove !== undefined ? { colorToRemove: features.moonstruck.colorToRemove } : {}),
            ...(features.moonstruck.triggeredTurn !== undefined ? { triggeredTurn: features.moonstruck.triggeredTurn } : {}),
          },
        }
      : {}),
    ingredientsTarget: features.ingredientsTarget,
    ingredientsCollected: features.ingredientsCollected,
    ingredientsSpawned: features.ingredientsSpawned,
    ...(features.rainbowRapids !== undefined
      ? {
          rainbowRapids: {
            path: [...features.rainbowRapids.path],
            faucet: features.rainbowRapids.faucet,
            mold: features.rainbowRapids.mold,
            target: features.rainbowRapids.target,
            progress: features.rainbowRapids.progress,
            cleared: [...features.rainbowRapids.cleared],
          },
        }
      : {}),
    ...(features.specialSpawners !== undefined ? { specialSpawners: { ...features.specialSpawners } } : {}),
  }
}

function clonePiece(piece: ReferencePiece | null): DraftPiece | null {
  if (!piece) return null
  if (piece.kind === 'ingredient') {
    return { kind: 'ingredient', id: piece.id, ingredient: piece.ingredient }
  }
  return {
    kind: 'candy',
    id: piece.id,
    color: piece.color,
    ...(piece.special !== undefined ? { special: piece.special } : {}),
    ...(piece.modifier !== undefined ? { modifier: piece.modifier } : {}),
    ...(piece.locked !== undefined ? { locked: piece.locked } : {}),
    ...(piece.bombCountdown !== undefined ? { bombCountdown: piece.bombCountdown } : {}),
  }
}

function cloneState(state: ReferenceGameState): DraftState {
  return {
    level: state.level,
    rows: state.rows,
    columns: state.columns,
    board: state.board.map(piece => clonePiece(piece)),
    jelly: [...state.jelly],
    frosting: [...state.frosting],
    chocolate: [...state.chocolate],
    marmalade: [...state.marmalade],
    jellyTotal: state.jellyTotal,
    jellyRemaining: state.jellyRemaining,
    moves: state.moves,
    score: state.score,
    stars: state.stars,
    status: state.status,
    turn: state.turn,
    ...(state.timeRemaining !== undefined ? { timeRemaining: state.timeRemaining } : {}),
    orders: state.orders.map(order => ({
      item: order.item,
      label: order.label,
      total: order.total,
      remaining: order.remaining,
    })),
    features: cloneFeatures(state.features),
    metrics: { ...state.metrics },
    events: [...state.events],
    ...(state.lastError !== undefined ? { lastError: state.lastError } : {}),
  }
}

function maxPieceId(board: readonly (DraftPiece | null)[]): number {
  let max = 0
  for (const piece of board) {
    if (piece && piece.id > max) max = piece.id
  }
  return max
}

function isMatchableInBoard(
  board: readonly (ReferencePiece | null)[],
  state: ReferenceGameState,
  playable: readonly boolean[],
  cell: number,
): boolean {
  if (!isInBounds(state.rows, state.columns, cell)) return false
  if (!playable[cell]) return false
  if (isHardBlockerCell(state, cell)) return false
  if (isActiveOrderLockCell(state, cell)) return false
  if ((state.marmalade[cell] ?? 0) > 0) return false
  const piece = board[cell]
  if (!piece || piece.kind !== 'candy') return false
  if (piece.special === 'bomb') return false
  if (piece.locked === true) return false
  return true
}

function hasMatchAtInBoard(
  board: readonly (ReferencePiece | null)[],
  state: ReferenceGameState,
  playable: readonly boolean[],
  cell: number,
): boolean {
  if (!isMatchableInBoard(board, state, playable, cell)) return false
  const piece = board[cell]
  if (!piece || piece.kind !== 'candy') return false
  const color = piece.color
  const columns = state.columns
  const row = Math.floor(cell / columns)
  const column = cell % columns
  const matchesColorAt = (index: number): boolean => {
    if (!isMatchableInBoard(board, state, playable, index)) return false
    const candidate = board[index]
    return candidate !== null && candidate !== undefined && candidate.kind === 'candy' && candidate.color === color
  }
  let horizontal = 1
  for (let c = column - 1; c >= 0; c--) {
    if (!matchesColorAt(row * columns + c)) break
    horizontal += 1
  }
  for (let c = column + 1; c < columns; c++) {
    if (!matchesColorAt(row * columns + c)) break
    horizontal += 1
  }
  if (horizontal >= 3) return true
  let vertical = 1
  for (let r = row - 1; r >= 0; r--) {
    if (!matchesColorAt(r * columns + column)) break
    vertical += 1
  }
  for (let r = row + 1; r < state.rows; r++) {
    if (!matchesColorAt(r * columns + column)) break
    vertical += 1
  }
  return vertical >= 3
}

function createsMatchAfterSwap(
  state: ReferenceGameState,
  playable: readonly boolean[],
  first: number,
  second: number,
): boolean {
  const firstPiece = state.board[first] ?? null
  const secondPiece = state.board[second] ?? null
  if (!firstPiece || !secondPiece) return false
  const board: (ReferencePiece | null)[] = [...state.board]
  board[first] = secondPiece
  board[second] = firstPiece
  return hasMatchAtInBoard(board, state, playable, first) || hasMatchAtInBoard(board, state, playable, second)
}

function swapCellBlockReason(
  state: ReferenceGameState,
  playable: readonly boolean[],
  cell: number,
): string | undefined {
  if (!playable[cell]) return 'Cell is not playable'
  const piece = state.board[cell]
  if (!piece) return 'Cell is empty'
  if (piece.kind === 'candy' && piece.locked === true) return 'Cell is locked'
  if (isActiveOrderLockCell(state, cell)) return 'Cell is covered by an order lock'
  if ((state.marmalade[cell] ?? 0) > 0) return 'Cell is covered by marmalade'
  if (isHardBlockerCell(state, cell)) return 'Cell is blocked'
  return undefined
}

function validateReferenceSwap(
  state: ReferenceGameState,
  playable: readonly boolean[],
  first: number,
  second: number,
): string | undefined {
  if (state.status !== 'playing') return 'Game is not playing'
  const cells = state.rows * state.columns
  if (
    !Number.isInteger(first) || !Number.isInteger(second)
    || first < 0 || first >= cells || second < 0 || second >= cells
  ) {
    return 'Cell index out of range'
  }
  if (first === second) return 'Cells must be distinct'
  const columns = state.columns
  const firstRow = Math.floor(first / columns)
  const firstColumn = first % columns
  const secondRow = Math.floor(second / columns)
  const secondColumn = second % columns
  const adjacent = (firstRow === secondRow && Math.abs(firstColumn - secondColumn) === 1)
    || (firstColumn === secondColumn && Math.abs(firstRow - secondRow) === 1)
  if (!adjacent) return 'Cells are not orthogonally adjacent'
  const firstReason = swapCellBlockReason(state, playable, first)
  if (firstReason !== undefined) return firstReason
  const secondReason = swapCellBlockReason(state, playable, second)
  if (secondReason !== undefined) return secondReason
  const firstPiece = state.board[first]
  const secondPiece = state.board[second]
  if (!firstPiece || !secondPiece) return 'Cell is empty'
  const firstSpecial = firstPiece.kind === 'candy' ? firstPiece.special : undefined
  const secondSpecial = secondPiece.kind === 'candy' ? secondPiece.special : undefined
  if (firstSpecial !== undefined && secondSpecial !== undefined) return undefined
  if (
    firstSpecial === 'bomb' || firstSpecial === 'fish'
    || secondSpecial === 'bomb' || secondSpecial === 'fish'
  ) {
    return undefined
  }
  if (createsMatchAfterSwap(state, playable, first, second)) return undefined
  return 'Swap does not create a match or activate a special'
}

function bombTargetColorFromPartner(partner: DraftPiece): ReferenceColor | undefined {
  if (partner.kind !== 'candy') return undefined
  if (partner.special === 'bomb') return undefined
  return partner.color
}

function notifyRainbowCell(draft: DraftState, cell: number): void {
  const rainbow = draft.features.rainbowRapids
  if (!rainbow) return
  if (!rainbow.path.includes(cell)) return
  if (rainbow.cleared.includes(cell)) return
  rainbow.cleared.push(cell)
  rainbow.progress = Math.min(rainbow.target, rainbow.cleared.length)
  bump(draft, 'rainbowRapidsProgress', 1)
  addEvent(draft, `Rainbow Rapids cleared cell ${cell} (${rainbow.progress}/${rainbow.target})`)
}

function collectOrderItems(draft: DraftState, item: number): void {
  for (const order of draft.orders) {
    if (order.item !== item) continue
    if (order.remaining <= 0) continue
    order.remaining = Math.max(0, order.remaining - 1)
    bump(draft, 'orderItemsCollected', 1)
  }
  for (const lock of draft.features.orderLocks) {
    if (lock.unlocked || lock.item !== item || lock.remaining <= 0) continue
    lock.remaining = Math.max(0, lock.remaining - 1)
    if (lock.remaining <= 0) {
      lock.remaining = 0
      lock.unlocked = true
      bump(draft, 'orderLocksUnlocked', 1)
      addEvent(draft, `Order lock unlocked (${orderItemLabel(lock.item)})`)
    }
    break
  }
}

function decrementJelly(draft: DraftState, cell: number): void {
  const current = draft.jelly[cell] ?? 0
  if (current <= 0) return
  draft.jelly[cell] = current - 1
  draft.jellyRemaining = Math.max(0, draft.jellyRemaining - 1)
  bump(draft, 'jellyCleared', 1)
  draft.score += SCORE.jellyLayer
  notifyRainbowCell(draft, cell)
}

function unlockLicoriceLock(draft: DraftState, ctx: TurnContext, cell: number): boolean {
  const piece = draft.board[cell]
  if (!piece || piece.kind !== 'candy' || piece.locked !== true) return false
  piece.locked = false
  ctx.gravityAnchors.add(cell)
  bump(draft, 'licoriceLocksRemoved', 1)
  draft.score += SCORE.licoriceLock
  notifyRainbowCell(draft, cell)
  addEvent(draft, `Licorice lock removed at ${cell}`)
  return true
}

function applyModifierOnClear(
  draft: DraftState,
  ctx: TurnContext,
  cell: number,
  modifier: ReferenceCandyModifier,
): void {
  switch (modifier) {
    case 'lucky': {
      bump(draft, 'luckyCollected', 1)
      draft.score += SCORE.lucky
      const order = draft.orders.find(entry => entry.remaining > 0)
      if (order) order.remaining = Math.max(0, order.remaining - 1)
      addEvent(draft, 'Lucky candy collected')
      break
    }
    case 'mystery': {
      const good = (draft.level.seed + draft.turn * 31 + cell * 17) % 2 === 0
      if (good) {
        bump(draft, 'mysteryGood', 1)
        draft.score += SCORE.mysteryGood
        addEvent(draft, 'Mystery candy turned out good')
      } else {
        bump(draft, 'mysteryBad', 1)
        const free = isInBounds(draft.rows, draft.columns, cell)
          && ctx.playable[cell] === true
          && !draft.board[cell]
          && !isHardBlockerCell(draft, cell)
          && (draft.marmalade[cell] ?? 0) === 0
          && !isActiveOrderLockCell(draft, cell)
        if (free) {
          draft.chocolate[cell] = true
          addEvent(draft, `Mystery candy spawned chocolate at ${cell}`)
        } else {
          addEvent(draft, 'Mystery candy turned out bad')
        }
      }
      break
    }
    case 'time': {
      if (draft.timeRemaining !== undefined) draft.timeRemaining += 15
      bump(draft, 'timeCandyCollected', 1)
      draft.score += SCORE.timeCandy
      addEvent(draft, 'Time candy collected (+15 seconds)')
      break
    }
    case 'extra-moves': {
      draft.moves += 3
      bump(draft, 'extraMovesCollected', 1)
      draft.score += SCORE.extraMoves
      addEvent(draft, 'Extra moves candy collected (+3 moves)')
      break
    }
    case 'sugar-key': {
      draft.features.sugarKeysCollected += 1
      bump(draft, 'sugarKeysCollected', 1)
      draft.score += SCORE.sugarKey
      const chest = draft.features.sugarChests.find(entry => !entry.removed)
      if (chest) {
        chest.layers = Math.max(0, chest.layers - 1)
        notifyRainbowCell(draft, chest.cell)
        if (chest.layers <= 0) {
          chest.layers = 0
          chest.removed = true
          bump(draft, 'sugarChestsRemoved', 1)
          draft.score += SCORE.sugarChest
          addEvent(draft, `Sugar chest removed at ${chest.cell}`)
        } else {
          addEvent(draft, `Sugar chest hit at ${chest.cell} (${chest.layers} left)`)
        }
      }
      addEvent(draft, 'Sugar key collected')
      break
    }
    case 'chameleon':
      break
  }
}

function removeCandyAt(
  draft: DraftState,
  ctx: TurnContext,
  cell: number,
  options?: Readonly<{ bombTargetColor?: ReferenceColor }>,
): boolean {
  const piece = draft.board[cell]
  if (!piece || piece.kind !== 'candy') return false
  if (piece.locked === true) {
    unlockLicoriceLock(draft, ctx, cell)
    return false
  }
  draft.board[cell] = null
  bump(draft, 'candiesCleared', 1)
  draft.score += piece.special !== undefined ? SCORE.specialRemoval : SCORE.candyRemoval

  const candidateItems = new Set<number>()
  for (const order of draft.orders) candidateItems.add(order.item)
  for (const lock of draft.features.orderLocks) candidateItems.add(lock.item)
  for (const item of candidateItems) {
    if (orderItemMatchesCandy(item, piece)) collectOrderItems(draft, item)
  }

  if (piece.bombCountdown !== undefined) {
    bump(draft, 'candyBombsCleared', 1)
    draft.score += SCORE.candyBombCleared
    collectOrderItems(draft, 20)
    addEvent(draft, `Candy bomb cleared at ${cell}`)
  }

  if (piece.special !== undefined) {
    bump(draft, 'specialsActivated', 1)
    draft.score += SCORE.specialActivation[piece.special]
    addEvent(draft, `${specialLabel(piece.special)} candy activated at ${cell}`)
    const activation: WorkItem = {
      kind: 'activate',
      special: piece.special,
      cell,
      color: piece.color,
      ...(piece.special === 'bomb' && options?.bombTargetColor !== undefined
        ? { targetColor: options.bombTargetColor }
        : {}),
    }
    ctx.work.push(activation)
  }

  decrementJelly(draft, cell)
  notifyRainbowCell(draft, cell)

  if (piece.modifier !== undefined) applyModifierOnClear(draft, ctx, cell, piece.modifier)
  return true
}

function resolveSwapTriggeredSpecials(
  draft: DraftState,
  ctx: TurnContext,
  first: number,
  second: number,
): boolean {
  const pieceFirst = draft.board[first]
  const pieceSecond = draft.board[second]
  if (!pieceFirst || !pieceSecond) return false
  const firstSpecial = pieceFirst.kind === 'candy' ? pieceFirst.special : undefined
  const secondSpecial = pieceSecond.kind === 'candy' ? pieceSecond.special : undefined
  const bothSpecials = firstSpecial !== undefined && secondSpecial !== undefined
  const triggerFirst = firstSpecial !== undefined && (bothSpecials || firstSpecial === 'bomb' || firstSpecial === 'fish')
  const triggerSecond = secondSpecial !== undefined && (bothSpecials || secondSpecial === 'bomb' || secondSpecial === 'fish')
  if (!triggerFirst && !triggerSecond) return false
  if (triggerFirst) {
    const targetColor = firstSpecial === 'bomb' ? bombTargetColorFromPartner(pieceSecond) : undefined
    removeCandyAt(draft, ctx, first, targetColor !== undefined ? { bombTargetColor: targetColor } : undefined)
  }
  if (triggerSecond) {
    const targetColor = secondSpecial === 'bomb' ? bombTargetColorFromPartner(pieceFirst) : undefined
    removeCandyAt(draft, ctx, second, targetColor !== undefined ? { bombTargetColor: targetColor } : undefined)
  }
  return true
}

function areaCellsAround(draft: DraftState, ctx: TurnContext, center: number, radius: number): number[] {
  if (!isInBounds(draft.rows, draft.columns, center)) return []
  const centerRow = Math.floor(center / draft.columns)
  const centerColumn = center % draft.columns
  const cells: number[] = []
  for (let row = centerRow - radius; row <= centerRow + radius; row++) {
    if (row < 0 || row >= draft.rows) continue
    for (let column = centerColumn - radius; column <= centerColumn + radius; column++) {
      if (column < 0 || column >= draft.columns) continue
      const cell = row * draft.columns + column
      if (ctx.playable[cell]) cells.push(cell)
    }
  }
  return cells
}

function hitMarmalade(draft: DraftState, cell: number): void {
  const layers = draft.marmalade[cell] ?? 0
  if (layers <= 0) return
  const remaining = layers - 1
  draft.marmalade[cell] = remaining
  bump(draft, 'marmaladeRemoved', 1)
  draft.score += SCORE.marmaladeLayer
  notifyRainbowCell(draft, cell)
  addEvent(draft, remaining === 0 ? `Marmalade removed at ${cell}` : `Marmalade hit at ${cell} (${remaining} left)`)
}

function hitFrosting(draft: DraftState, cell: number): void {
  const layers = draft.frosting[cell] ?? 0
  if (layers <= 0) return
  const remaining = layers - 1
  draft.frosting[cell] = remaining
  bump(draft, 'frostingRemoved', 1)
  collectOrderItems(draft, 17)
  draft.score += SCORE.frostingLayer
  notifyRainbowCell(draft, cell)
  addEvent(draft, remaining === 0 ? `Frosting removed at ${cell}` : `Frosting hit at ${cell} (${remaining} left)`)
}

function hitChocolate(draft: DraftState, cell: number): void {
  if (draft.chocolate[cell] !== true) return
  draft.chocolate[cell] = false
  collectOrderItems(draft, 16)
  draft.score += SCORE.chocolate
  notifyRainbowCell(draft, cell)
  addEvent(draft, `Chocolate removed at ${cell}`)
}

function hitLicoriceSquare(draft: DraftState, cell: number): void {
  if (draft.features.licoriceSquares[cell] !== true) return
  draft.features.licoriceSquares[cell] = false
  bump(draft, 'licoriceSquaresRemoved', 1)
  collectOrderItems(draft, 19)
  draft.score += SCORE.licoriceSquare
  notifyRainbowCell(draft, cell)
  addEvent(draft, `Licorice square removed at ${cell}`)
}

function hitFallingIcing(draft: DraftState, index: number, event: HitEvent): void {
  const key = `icing:${index}`
  if (event.hitKeys.has(key)) return
  const icing = draft.features.fallingIcing[index]
  if (!icing || icing.removed) return
  event.hitKeys.add(key)
  bump(draft, 'fallingIcingHits', 1)
  icing.layers = Math.max(0, icing.layers - 1)
  draft.score += SCORE.fallingIcingHit
  notifyRainbowCell(draft, icing.cell)
  if (icing.layers <= 0) {
    icing.removed = true
    addEvent(draft, `Falling icing removed at ${icing.cell}`)
  }
}

function cakeBombCenter(draft: DraftState, cells: readonly number[]): number | undefined {
  let minRow = Infinity
  let maxRow = -Infinity
  let minColumn = Infinity
  let maxColumn = -Infinity
  for (const cell of cells) {
    if (!isInBounds(draft.rows, draft.columns, cell)) continue
    const row = Math.floor(cell / draft.columns)
    const column = cell % draft.columns
    if (row < minRow) minRow = row
    if (row > maxRow) maxRow = row
    if (column < minColumn) minColumn = column
    if (column > maxColumn) maxColumn = column
  }
  if (!Number.isFinite(minRow)) return undefined
  const row = Math.floor((minRow + maxRow) / 2)
  const column = Math.floor((minColumn + maxColumn) / 2)
  return row * draft.columns + column
}

function hitCakeBomb(draft: DraftState, ctx: TurnContext, index: number, event: HitEvent): void {
  const key = `cake:${index}`
  if (event.hitKeys.has(key)) return
  const bomb = draft.features.cakeBombs[index]
  if (!bomb || bomb.removed) return
  event.hitKeys.add(key)
  bump(draft, 'cakeBombHits', 1)
  bomb.layers = Math.max(0, bomb.layers - 1)
  collectOrderItems(draft, 18)
  draft.score += SCORE.cakeBombHit
  for (const cell of bomb.cells) notifyRainbowCell(draft, cell)
  if (bomb.layers <= 0) {
    bomb.removed = true
    bump(draft, 'cakeBombsExploded', 1)
    draft.score += SCORE.cakeBombExploded
    const center = cakeBombCenter(draft, bomb.cells)
    addEvent(draft, center !== undefined ? `Cake bomb exploded at ${center}` : 'Cake bomb exploded')
    if (center !== undefined) {
      const explosionCells = areaCellsAround(draft, ctx, center, 1)
      if (explosionCells.length > 0) ctx.work.push({ kind: 'clear', cells: explosionCells })
    }
  }
}

function hitMagicMixer(draft: DraftState, index: number, event: HitEvent): void {
  const key = `mixer:${index}`
  if (event.hitKeys.has(key)) return
  const mixer = draft.features.magicMixers[index]
  if (!mixer || mixer.removed) return
  event.hitKeys.add(key)
  bump(draft, 'mixerHits', 1)
  mixer.hits = Math.max(0, mixer.hits - 1)
  draft.score += SCORE.magicMixer
  notifyRainbowCell(draft, mixer.cell)
  if (mixer.hits <= 0) {
    mixer.removed = true
    bump(draft, 'mixersRemoved', 1)
    addEvent(draft, `Magic mixer removed at ${mixer.cell}`)
  }
}

function hitSkull(draft: DraftState, ctx: TurnContext, index: number, event: HitEvent): void {
  const key = `skull:${index}`
  if (event.hitKeys.has(key)) return
  const skull = draft.features.skulls[index]
  if (!skull || skull.destroyed) return
  event.hitKeys.add(key)
  bump(draft, 'skullHits', 1)
  skull.hits = Math.max(0, skull.hits - 1)
  draft.score += SCORE.skullHit
  notifyRainbowCell(draft, skull.cell)
  if (skull.hits <= 0) {
    skull.destroyed = true
    bump(draft, 'skullsDestroyed', 1)
    draft.score += SCORE.skullDestroyed
    addEvent(draft, `Sour skull destroyed at ${skull.cell}`)
    return
  }
  let destination: number | undefined
  for (const pedestal of skull.pedestals) {
    if (pedestal === skull.cell) continue
    if (!isInBounds(draft.rows, draft.columns, pedestal)) continue
    if (!ctx.playable[pedestal]) continue
    if (isHardBlockerCell(draft, pedestal)) continue
    if (isActiveOrderLockCell(draft, pedestal)) continue
    if ((draft.marmalade[pedestal] ?? 0) > 0) continue
    const pedestalPiece = draft.board[pedestal]
    if (pedestalPiece && pedestalPiece.kind === 'candy' && pedestalPiece.locked === true) continue
    destination = pedestal
    break
  }
  if (destination !== undefined) {
    const previous = skull.cell
    skull.cell = destination
    bump(draft, 'skullMoved', 1)
    addEvent(draft, `Sour skull moved from ${previous} to ${destination}`)
  }
}

function hitCobra(draft: DraftState, ctx: TurnContext, index: number, event: HitEvent): void {
  const key = `cobra:${index}`
  if (event.hitKeys.has(key)) return
  const cobra = draft.features.cobras[index]
  if (!cobra || cobra.done) return
  event.hitKeys.add(key)
  bump(draft, 'cobraCharged', 1)
  cobra.charge += 1
  draft.score += SCORE.cobraCharged
  notifyRainbowCell(draft, cobra.cell)
  if (cobra.charge >= cobra.maxCharge) {
    cobra.done = true
    cobra.cell = cobra.basket
    bump(draft, 'cobrasActivated', 1)
    draft.score += SCORE.cobraActivated
    addEvent(draft, 'Candy cobra activated and cleared its path')
    if (cobra.path.length > 0) ctx.work.push({ kind: 'clear', cells: [...cobra.path] })
  }
}

function hitFrog(draft: DraftState, ctx: TurnContext, event: HitEvent): void {
  const frog = draft.features.frog
  if (!frog || frog.done) return
  const key = 'frog'
  if (event.hitKeys.has(key)) return
  event.hitKeys.add(key)
  bump(draft, 'frogFed', 1)
  frog.fed += 1
  draft.score += SCORE.frogFed
  notifyRainbowCell(draft, frog.cell)
  if (frog.active && frog.fed >= frog.stomachSize) {
    frog.active = false
    frog.done = true
    bump(draft, 'frogActivated', 1)
    draft.score += SCORE.frogActivated
    addEvent(draft, `Candy frog activated at ${frog.cell}`)
    const clearCells = areaCellsAround(draft, ctx, frog.cell, 1)
    if (clearCells.length > 0) ctx.work.push({ kind: 'clear', cells: clearCells })
  } else {
    addEvent(draft, `Candy frog fed at ${frog.cell} (${frog.fed}/${frog.stomachSize})`)
  }
}

function hitWrapper(
  draft: DraftState,
  ctx: TurnContext,
  index: number,
  cell: number,
  event: HitEvent,
): void {
  const wrapper = draft.features.wrappers[index]
  if (!wrapper || wrapper.removed) return
  if (!wrapper.cells.includes(cell)) return
  const valid = event.mode === 'direct'
    || (event.color !== undefined && wrapper.ribbons[0] === event.color)
  if (!valid) return
  const key = `wrapper:${index}`
  if (event.hitKeys.has(key)) return
  event.hitKeys.add(key)
  bump(draft, 'wrapperHits', 1)
  draft.score += SCORE.wrapperHit
  wrapper.ribbons = wrapper.ribbons.slice(1)
  for (const wrapperCell of wrapper.cells) notifyRainbowCell(draft, wrapperCell)
  if (wrapper.ribbons.length === 0) {
    wrapper.removed = true
    const firstCell = wrapper.cells[0]
    if (firstCell !== undefined && isFreeCellForFeature(draft, ctx, firstCell)) {
      const color = wrapper.revealColor ?? 'red'
      const special = wrapper.revealSpecial
      draft.board[firstCell] = makeCandy(nextIdFrom(ctx.ids), color, special)
      if (special !== undefined) {
        wrapper.revealedSpecial = special
        bump(draft, 'specialsCreated', 1)
      }
      bump(draft, 'wrappersRevealed', 1)
      addEvent(draft, `Wonderful wrapper revealed ${special ?? 'candy'} at ${firstCell}`)
    } else {
      addEvent(draft, `Wonderful wrapper removed at ${cell}`)
    }
  } else {
    addEvent(draft, `Wonderful wrapper ribbon removed at ${cell}`)
  }
}

function hitTileGroup(
  draft: DraftState,
  ctx: TurnContext,
  index: number,
  cell: number,
  event: HitEvent,
): void {
  const group = draft.features.tileGroups[index]
  if (!group || group.removed) return
  if (!group.cells.includes(cell)) return
  if (group.type === 'colorCluster') {
    const piece = group.pieces.find(candidate => candidate.cell === cell)
    if (!piece || piece.removed) return
    const valid = event.mode === 'direct'
      || (event.color !== undefined && piece.color === event.color)
    if (!valid) return
    const key = `tile:${index}:${cell}`
    if (event.hitKeys.has(key)) return
    event.hitKeys.add(key)
    piece.removed = true
    bump(draft, 'tileGroupHits', 1)
    bump(draft, 'colorClusterPieces', 1)
    draft.score += SCORE.tileGroupHit
    notifyRainbowCell(draft, piece.cell)
    addEvent(draft, `Color cluster piece removed at ${cell}`)
    if (group.pieces.every(candidate => candidate.removed)) {
      group.removed = true
      bump(draft, 'tileGroupsRemoved', 1)
      draft.score += SCORE.tileGroupRemoved
      notifyRainbowCell(draft, cell)
      addEvent(draft, 'Color cluster removed')
    }
    return
  }
  const key = `tile:${index}`
  if (event.hitKeys.has(key)) return
  event.hitKeys.add(key)
  bump(draft, 'tileGroupHits', 1)
  draft.score += SCORE.tileGroupHit
  for (const groupCell of group.cells) notifyRainbowCell(draft, groupCell)
  if (group.type === 'nest') {
    bump(draft, 'nestHits', 1)
    group.strength = Math.max(0, group.strength - 1)
    if (group.strength <= 0) {
      group.removed = true
      group.hatched = true
      bump(draft, 'tileGroupsRemoved', 1)
      bump(draft, 'nestsHatched', 1)
      draft.score += SCORE.nestHatched
      addEvent(draft, `Sprinks nest hatched at ${cell}`)
      let placed: number | undefined
      for (const groupCell of group.cells) {
        if (isFreeCellForFeature(draft, ctx, groupCell)) {
          placed = groupCell
          break
        }
      }
      if (placed !== undefined) {
        draft.board[placed] = { kind: 'ingredient', id: nextIdFrom(ctx.ids), ingredient: 'sprinks' }
        group.ingredientCell = placed
        addEvent(draft, `Sprinks ingredient placed at ${placed}`)
      }
    }
    return
  }
  group.layers = Math.max(0, group.layers - 1)
  if (group.layers <= 0) {
    group.removed = true
    bump(draft, 'tileGroupsRemoved', 1)
    draft.score += SCORE.tileGroupRemoved
    addEvent(
      draft,
      group.type === 'gummyRope' ? `Gummy rope removed at ${cell}` : `Heavy layered group removed at ${cell}`,
    )
  }
}

function hitCellFeatures(
  draft: DraftState,
  ctx: TurnContext,
  cell: number,
  event: HitEvent,
): void {
  if (!isInBounds(draft.rows, draft.columns, cell)) return
  if ((draft.marmalade[cell] ?? 0) > 0) hitMarmalade(draft, cell)
  if ((draft.frosting[cell] ?? 0) > 0) hitFrosting(draft, cell)
  if (draft.chocolate[cell] === true) hitChocolate(draft, cell)
  if (draft.features.licoriceSquares[cell] === true) hitLicoriceSquare(draft, cell)
  const features = draft.features
  for (let index = 0; index < features.fallingIcing.length; index++) {
    const icing = features.fallingIcing[index]
    if (icing && !icing.removed && icing.cell === cell) hitFallingIcing(draft, index, event)
  }
  for (let index = 0; index < features.cakeBombs.length; index++) {
    const bomb = features.cakeBombs[index]
    if (bomb && !bomb.removed && bomb.cells.includes(cell)) hitCakeBomb(draft, ctx, index, event)
  }
  for (let index = 0; index < features.magicMixers.length; index++) {
    const mixer = features.magicMixers[index]
    if (mixer && !mixer.removed && mixer.cell === cell) hitMagicMixer(draft, index, event)
  }
  for (let index = 0; index < features.skulls.length; index++) {
    const skull = features.skulls[index]
    if (skull && !skull.destroyed && skull.cell === cell) hitSkull(draft, ctx, index, event)
  }
  for (let index = 0; index < features.cobras.length; index++) {
    const cobra = features.cobras[index]
    if (cobra && !cobra.done && cobra.cell === cell) hitCobra(draft, ctx, index, event)
  }
  const frog = features.frog
  if (frog && !frog.done && frog.cell === cell) hitFrog(draft, ctx, event)
  for (let index = 0; index < features.wrappers.length; index++) {
    const wrapper = features.wrappers[index]
    if (wrapper && !wrapper.removed && wrapper.cells.includes(cell)) hitWrapper(draft, ctx, index, cell, event)
  }
  for (let index = 0; index < features.tileGroups.length; index++) {
    const group = features.tileGroups[index]
    if (group && !group.removed && group.cells.includes(cell)) hitTileGroup(draft, ctx, index, cell, event)
  }
}

function directClearEvent(draft: DraftState, ctx: TurnContext, cells: readonly number[]): number {
  const event: HitEvent = { mode: 'direct', hitKeys: new Set<string>() }
  const seen = new Set<number>()
  let removed = 0
  for (const cell of cells) {
    if (!isInBounds(draft.rows, draft.columns, cell)) continue
    if (seen.has(cell)) continue
    seen.add(cell)
    if (!ctx.playable[cell]) continue
    if (ctx.protectedCells.has(cell)) continue
    const original = draft.board[cell]
    if (original && original.kind === 'candy' && original.locked === true) {
      unlockLicoriceLock(draft, ctx, cell)
      continue
    }
    if ((draft.marmalade[cell] ?? 0) > 0) {
      hitMarmalade(draft, cell)
      continue
    }
    const hadBlockerBefore = isHardBlockerCell(draft, cell)
    hitCellFeatures(draft, ctx, cell, event)
    if (original && original.kind === 'candy') {
      const current = draft.board[cell]
      if (current && current.kind === 'candy' && current.id === original.id) {
        if (removeCandyAt(draft, ctx, cell)) removed += 1
      }
    } else if (original) {
      // Ingredients are immune to matches and specials.
    } else {
      const current = draft.board[cell]
      if (!hadBlockerBefore && !isHardBlockerCell(draft, cell) && !current && (draft.jelly[cell] ?? 0) > 0) {
        decrementJelly(draft, cell)
      }
    }
  }
  return removed
}

function adjacentMatchHits(
  draft: DraftState,
  ctx: TurnContext,
  matchedCells: readonly number[],
  color: ReferenceColor,
): void {
  const event: HitEvent = { mode: 'match', color, hitKeys: new Set<string>() }
  const adjacent = new Set<number>()
  for (const cell of matchedCells) {
    for (const neighbor of orthogonalNeighbors(draft.rows, draft.columns, cell)) adjacent.add(neighbor)
  }
  const ordered = [...adjacent].sort((a, b) => a - b)
  for (const cell of ordered) {
    if (!isInBounds(draft.rows, draft.columns, cell)) continue
    if (!ctx.playable[cell]) continue
    if (ctx.protectedCells.has(cell)) continue
    unlockLicoriceLock(draft, ctx, cell)
    hitCellFeatures(draft, ctx, cell, event)
  }
}

function hasDamageableBlockerAtCell(draft: DraftState, cell: number): boolean {
  if ((draft.frosting[cell] ?? 0) > 0) return true
  if (draft.chocolate[cell] === true) return true
  if ((draft.marmalade[cell] ?? 0) > 0) return true
  if (draft.features.licoriceSquares[cell] === true) return true
  if (draft.features.fallingIcing.some(icing => !icing.removed && icing.cell === cell)) return true
  if (draft.features.cakeBombs.some(bomb => !bomb.removed && bomb.cells.includes(cell))) return true
  if (draft.features.magicMixers.some(mixer => !mixer.removed && mixer.cell === cell)) return true
  if (draft.features.skulls.some(skull => !skull.destroyed && skull.cell === cell)) return true
  if (draft.features.cobras.some(cobra => !cobra.done && cobra.cell === cell)) return true
  if (draft.features.wrappers.some(wrapper => !wrapper.removed && wrapper.cells.includes(cell))) return true
  if (draft.features.tileGroups.some(group => !group.removed && group.cells.includes(cell))) return true
  const frog = draft.features.frog
  if (frog && !frog.done && frog.cell === cell) return true
  return false
}

function isObjectiveCandy(draft: DraftState, piece: DraftCandy): boolean {
  for (const order of draft.orders) {
    if (order.remaining > 0 && orderItemMatchesCandy(order.item, piece)) return true
  }
  for (const lock of draft.features.orderLocks) {
    if (!lock.unlocked && lock.remaining > 0 && orderItemMatchesCandy(lock.item, piece)) return true
  }
  return false
}

function findFishTarget(draft: DraftState, ctx: TurnContext): number | undefined {
  const cells = draft.rows * draft.columns
  for (let cell = 0; cell < cells; cell++) {
    if (!ctx.playable[cell]) continue
    if (ctx.protectedCells.has(cell)) continue
    if ((draft.jelly[cell] ?? 0) > 0) return cell
    if (hasDamageableBlockerAtCell(draft, cell)) return cell
    const piece = draft.board[cell]
    if (piece && piece.kind === 'candy' && isObjectiveCandy(draft, piece)) return cell
  }
  for (let cell = 0; cell < cells; cell++) {
    if (!ctx.playable[cell]) continue
    if (ctx.protectedCells.has(cell)) continue
    const piece = draft.board[cell]
    if (piece && piece.kind === 'candy') return cell
  }
  return undefined
}

function mostCommonCandyColor(draft: DraftState): ReferenceColor | undefined {
  const counts: Record<ReferenceColor, number> = {
    red: 0,
    blue: 0,
    green: 0,
    yellow: 0,
    purple: 0,
    orange: 0,
  }
  for (const piece of draft.board) {
    if (!piece || piece.kind !== 'candy' || piece.special === 'bomb') continue
    counts[piece.color] += 1
  }
  let best: ReferenceColor | undefined
  let bestCount = 0
  for (const color of REFERENCE_COLORS) {
    const count = counts[color]
    if (count > bestCount) {
      bestCount = count
      best = color
    }
  }
  return best
}

function applySpecialActivation(draft: DraftState, ctx: TurnContext, item: ActivateWork): void {
  if (!isInBounds(draft.rows, draft.columns, item.cell)) return
  const row = Math.floor(item.cell / draft.columns)
  const column = item.cell % draft.columns
  const cells: number[] = []
  switch (item.special) {
    case 'horizontal': {
      for (let c = 0; c < draft.columns; c++) {
        const cell = row * draft.columns + c
        if (ctx.playable[cell]) cells.push(cell)
      }
      break
    }
    case 'vertical': {
      for (let r = 0; r < draft.rows; r++) {
        const cell = r * draft.columns + column
        if (ctx.playable[cell]) cells.push(cell)
      }
      break
    }
    case 'wrapped': {
      for (const cell of areaCellsAround(draft, ctx, item.cell, 1)) cells.push(cell)
      break
    }
    case 'bomb': {
      const targetColor = item.targetColor ?? mostCommonCandyColor(draft)
      if (targetColor !== undefined) {
        for (let cell = 0; cell < draft.rows * draft.columns; cell++) {
          const piece = draft.board[cell]
          if (
            piece && piece.kind === 'candy'
            && piece.special !== 'bomb'
            && piece.color === targetColor
          ) {
            cells.push(cell)
          }
        }
      }
      break
    }
    case 'fish': {
      const target = findFishTarget(draft, ctx)
      if (target !== undefined) cells.push(target)
      break
    }
  }
  if (cells.length > 0) directClearEvent(draft, ctx, cells)
}

function flushWork(draft: DraftState, ctx: TurnContext): void {
  let guard = 0
  while (ctx.work.length > 0) {
    const item = ctx.work.shift()
    if (!item) continue
    guard += 1
    if (guard > WORK_LIMIT) {
      ctx.work.length = 0
      draft.status = 'lost'
      draft.lastError = 'Resolution limit reached'
      addEvent(draft, 'Resolution limit reached')
      break
    }
    if (item.kind === 'activate') {
      applySpecialActivation(draft, ctx, item)
    } else {
      directClearEvent(draft, ctx, item.cells)
    }
  }
}

function isMatchableCell(draft: DraftState, ctx: TurnContext, cell: number): boolean {
  if (!isInBounds(draft.rows, draft.columns, cell)) return false
  if (!ctx.playable[cell]) return false
  if (isHardBlockerCell(draft, cell)) return false
  if (isActiveOrderLockCell(draft, cell)) return false
  if ((draft.marmalade[cell] ?? 0) > 0) return false
  const piece = draft.board[cell]
  if (!piece || piece.kind !== 'candy') return false
  if (piece.special === 'bomb') return false
  if (piece.locked === true) return false
  return true
}

function findMatchGroups(draft: DraftState, ctx: TurnContext): MatchGroup[] {
  const runs: MatchRun[] = []
  for (let row = 0; row < draft.rows; row++) {
    let column = 0
    while (column < draft.columns) {
      const cell = row * draft.columns + column
      if (!isMatchableCell(draft, ctx, cell)) {
        column += 1
        continue
      }
      const piece = draft.board[cell]
      if (!piece || piece.kind !== 'candy') {
        column += 1
        continue
      }
      const color = piece.color
      const cells = [cell]
      let next = column + 1
      while (next < draft.columns) {
        const nextCell = row * draft.columns + next
        const nextPiece = draft.board[nextCell]
        if (!nextPiece || nextPiece.kind !== 'candy' || nextPiece.color !== color) break
        if (!isMatchableCell(draft, ctx, nextCell)) break
        cells.push(nextCell)
        next += 1
      }
      if (cells.length >= 3) runs.push({ orientation: 'h', color, cells })
      column = next
    }
  }
  for (let column = 0; column < draft.columns; column++) {
    let row = 0
    while (row < draft.rows) {
      const cell = row * draft.columns + column
      if (!isMatchableCell(draft, ctx, cell)) {
        row += 1
        continue
      }
      const piece = draft.board[cell]
      if (!piece || piece.kind !== 'candy') {
        row += 1
        continue
      }
      const color = piece.color
      const cells = [cell]
      let next = row + 1
      while (next < draft.rows) {
        const nextCell = next * draft.columns + column
        const nextPiece = draft.board[nextCell]
        if (!nextPiece || nextPiece.kind !== 'candy' || nextPiece.color !== color) break
        if (!isMatchableCell(draft, ctx, nextCell)) break
        cells.push(nextCell)
        next += 1
      }
      if (cells.length >= 3) runs.push({ orientation: 'v', color, cells })
      row = next
    }
  }
  if (runs.length === 0) return []

  const parent = Array.from({ length: runs.length }, (_, index) => index)
  const find = (start: number): number => {
    let root = start
    for (;;) {
      const p = parent[root]
      if (p === undefined || p === root) break
      root = p
    }
    let current = start
    for (;;) {
      const p = parent[current]
      if (p === undefined || p === root) break
      parent[current] = root
      current = p
    }
    return root
  }
  const union = (a: number, b: number): void => {
    const rootA = find(a)
    const rootB = find(b)
    if (rootA !== rootB) parent[rootB] = rootA
  }
  const runsByCell = new Map<number, number[]>()
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index]
    if (!run) continue
    for (const cell of run.cells) {
      const existing = runsByCell.get(cell)
      if (existing) existing.push(index)
      else runsByCell.set(cell, [index])
    }
  }
  for (const indices of runsByCell.values()) {
    const first = indices[0]
    if (first === undefined) continue
    for (let index = 1; index < indices.length; index++) {
      const other = indices[index]
      if (other !== undefined) union(first, other)
    }
  }

  const components = new Map<number, MatchRun[]>()
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index]
    if (!run) continue
    const root = find(index)
    const existing = components.get(root)
    if (existing) existing.push(run)
    else components.set(root, [run])
  }

  const groups: MatchGroup[] = []
  for (const componentRuns of components.values()) {
    const firstRun = componentRuns[0]
    if (!firstRun) continue
    const cellSet = new Set<number>()
    for (const run of componentRuns) {
      for (const cell of run.cells) cellSet.add(cell)
    }
    const cells = [...cellSet].sort((a, b) => a - b)
    const horizontalRuns = componentRuns.filter(run => run.orientation === 'h')
    const verticalRuns = componentRuns.filter(run => run.orientation === 'v')
    const hasIntersection = horizontalRuns.length > 0 && verticalRuns.length > 0
    let createdSpecial: ReferenceSpecial | undefined
    if (hasIntersection) {
      createdSpecial = 'wrapped'
    } else if (firstRun.cells.length >= 5) {
      createdSpecial = 'bomb'
    } else if (firstRun.cells.length === 4) {
      createdSpecial = firstRun.orientation === 'h' ? 'horizontal' : 'vertical'
    }
    let anchor: number | undefined
    if (createdSpecial !== undefined) {
      const swappedFirst = ctx.swapCells[0]
      const swappedSecond = ctx.swapCells[1]
      if (cells.includes(swappedFirst)) {
        anchor = swappedFirst
      } else if (cells.includes(swappedSecond)) {
        anchor = swappedSecond
      } else if (hasIntersection) {
        const intersections = cells.filter(cell => (
          horizontalRuns.some(run => run.cells.includes(cell))
          && verticalRuns.some(run => run.cells.includes(cell))
        ))
        anchor = intersections[0] ?? cells[Math.floor(cells.length / 2)]
      } else {
        const run = horizontalRuns[0] ?? verticalRuns[0]
        anchor = run !== undefined
          ? run.cells[Math.floor(run.cells.length / 2)]
          : cells[Math.floor(cells.length / 2)]
      }
    }
    groups.push({
      cells,
      color: firstRun.color,
      ...(createdSpecial !== undefined ? { createdSpecial } : {}),
      ...(anchor !== undefined ? { anchor } : {}),
    })
  }
  groups.sort((a, b) => (a.cells[0] ?? 0) - (b.cells[0] ?? 0))
  return groups
}

function resolveMatchGroups(draft: DraftState, ctx: TurnContext, groups: readonly MatchGroup[]): void {
  const anchors: number[] = []
  for (const group of groups) {
    const newSpecial = group.createdSpecial
    const candidateAnchor = group.anchor
    const creation = newSpecial !== undefined
      && candidateAnchor !== undefined
      && isInBounds(draft.rows, draft.columns, candidateAnchor)
      && group.cells.includes(candidateAnchor)
      ? candidateAnchor
      : undefined
    for (const cell of group.cells) {
      if (cell === creation) continue
      removeCandyAt(draft, ctx, cell)
    }
    adjacentMatchHits(draft, ctx, group.cells, group.color)
    if (creation !== undefined && newSpecial !== undefined) {
      const piece = draft.board[creation]
      if (piece && piece.kind === 'candy') {
        const oldSpecial = piece.special
        if (oldSpecial !== undefined) {
          bump(draft, 'specialsActivated', 1)
          draft.score += SCORE.specialActivation[oldSpecial]
          addEvent(draft, `${specialLabel(oldSpecial)} candy activated at ${creation}`)
          ctx.work.push({ kind: 'activate', special: oldSpecial, cell: creation, color: piece.color })
        }
        piece.special = newSpecial
        bump(draft, 'specialsCreated', 1)
        draft.score += SCORE.specialCreation[newSpecial]
        addEvent(draft, `Created ${specialLabel(newSpecial)} candy at ${creation}`)
        ctx.protectedCells.add(creation)
        anchors.push(creation)
      }
    }
  }
  flushWork(draft, ctx)
  for (const cell of anchors) ctx.protectedCells.delete(cell)
}

function isPortalEndpoint(draft: DraftState, cell: number): boolean {
  return draft.features.portals.some(portal => portal.a === cell || portal.b === cell)
}

function isReservedGateTarget(draft: DraftState, cell: number): boolean {
  for (const gate of draft.features.gates) {
    if (gate.to === cell && draft.board[gate.from]) return true
  }
  return false
}

function isReservedRefillCell(draft: DraftState, cell: number): boolean {
  return isPortalEndpoint(draft, cell) || isReservedGateTarget(draft, cell)
}

function isMovableForGravity(draft: DraftState, ctx: TurnContext, cell: number): boolean {
  if (!ctx.playable[cell]) return false
  if (isHardBlockerCell(draft, cell)) return false
  if (isActiveOrderLockCell(draft, cell)) return false
  if ((draft.marmalade[cell] ?? 0) > 0) return false
  if (ctx.gravityAnchors.has(cell)) return false
  const piece = draft.board[cell]
  if (!piece && isPortalEndpoint(draft, cell)) return false
  if (!piece && isReservedGateTarget(draft, cell)) return false
  if (piece && piece.kind === 'candy' && piece.locked === true) return false
  return true
}

function gravityAndRefill(draft: DraftState, ctx: TurnContext): void {
  const { rows, columns } = draft
  for (let column = 0; column < columns; column++) {
    let row = 0
    while (row < rows) {
      while (row < rows && !isMovableForGravity(draft, ctx, row * columns + column)) row += 1
      const start = row
      while (row < rows && isMovableForGravity(draft, ctx, row * columns + column)) row += 1
      const end = row - 1
      if (start > end) continue
      const pieces: DraftPiece[] = []
      for (let current = end; current >= start; current--) {
        const piece = draft.board[current * columns + column]
        if (piece) pieces.push(piece)
      }
      let writeRow = end
      for (const piece of pieces) {
        draft.board[writeRow * columns + column] = piece
        writeRow -= 1
      }
      if (start !== 0) continue
      for (let fillRow = start; fillRow <= writeRow; fillRow++) {
        const cell = fillRow * columns + column
        if (isReservedRefillCell(draft, cell)) continue
        const id = nextIdFrom(ctx.ids)
        const color = pickColor(
          draft.level,
          unitFromHash(hashInts(draft.level.seed, draft.turn, cell, id, 0x9e37)),
        )
        draft.board[cell] = makeCandy(id, color)
      }
    }
  }
}

function resolveCascades(draft: DraftState, ctx: TurnContext): boolean {
  for (;;) {
    const groups = findMatchGroups(draft, ctx)
    if (groups.length === 0) return true
    if (ctx.cascadeCount >= CASCADE_LIMIT) {
      draft.status = 'lost'
      draft.lastError = 'Cascade limit reached'
      addEvent(draft, 'Cascade limit reached')
      return false
    }
    ctx.cascadeCount += 1
    resolveMatchGroups(draft, ctx, groups)
    if (draft.status !== 'playing') return false
    gravityAndRefill(draft, ctx)
  }
}

function advanceMoonstruck(draft: DraftState, ctx: TurnContext): void {
  const moonstruck = draft.features.moonstruck
  if (!moonstruck) return
  if (moonstruck.active) {
    moonstruck.activeMovesRemaining -= 1
    if (moonstruck.activeMovesRemaining <= 0) {
      moonstruck.activeMovesRemaining = 0
      moonstruck.active = false
      moonstruck.movesUntil = 0
      addEvent(draft, 'Moonstruck ended')
    }
    return
  }
  if (moonstruck.triggeredTurn !== undefined) return
  if (moonstruck.movesUntil > 0) moonstruck.movesUntil -= 1
  if (moonstruck.movesUntil > 0) return
  moonstruck.movesUntil = 0
  moonstruck.active = true
  moonstruck.activeMovesRemaining = moonstruck.duration
  moonstruck.triggeredTurn = draft.turn
  const color = moonstruck.colorToRemove ?? mostCommonCandyColor(draft)
  if (color !== undefined) moonstruck.colorToRemove = color
  bump(draft, 'moonstruckTriggered', 1)
  addEvent(draft, color !== undefined ? `Moonstruck triggered (${color})` : 'Moonstruck triggered')
  if (color !== undefined) {
    const targets: number[] = []
    for (let cell = 0; cell < draft.rows * draft.columns; cell++) {
      const piece = draft.board[cell]
      if (
        piece && piece.kind === 'candy'
        && piece.special !== 'bomb'
        && piece.color === color
      ) {
        targets.push(cell)
      }
    }
    const clearedCount = directClearEvent(draft, ctx, targets)
    bump(draft, 'moonstruckCleared', clearedCount)
    addEvent(draft, `Moonstruck cleared ${clearedCount} ${color} candies`)
    flushWork(draft, ctx)
    if (draft.status !== 'playing') return
    gravityAndRefill(draft, ctx)
    if (!resolveCascades(draft, ctx)) return
  } else {
    addEvent(draft, 'Moonstruck cleared 0 candies')
  }
}

function tickMagicMixers(draft: DraftState, ctx: TurnContext): void {
  for (const mixer of draft.features.magicMixers) {
    if (mixer.removed) continue
    mixer.turnsSinceSpawn += 1
    if (mixer.turnsSinceSpawn < mixer.interval) continue
    mixer.turnsSinceSpawn = 0
    if (mixer.elements.length === 0 || mixer.amount <= 0) continue
    let spawnedCount = 0
    for (let spawnIndex = 0; spawnIndex < mixer.amount; spawnIndex++) {
      const neighbors = orthogonalNeighbors(draft.rows, draft.columns, mixer.cell).sort((a, b) => a - b)
      const emptyCells: number[] = []
      const replaceableCells: number[] = []
      for (const cell of neighbors) {
        if (!isInBounds(draft.rows, draft.columns, cell)) continue
        if (!ctx.playable[cell]) continue
        if (isHardBlockerCell(draft, cell)) continue
        if (isActiveOrderLockCell(draft, cell)) continue
        if ((draft.marmalade[cell] ?? 0) > 0) continue
        const piece = draft.board[cell]
        if (!piece) {
          emptyCells.push(cell)
          continue
        }
        if (
          piece.kind === 'candy'
          && piece.special === undefined
          && piece.modifier === undefined
          && piece.locked !== true
        ) {
          replaceableCells.push(cell)
        }
      }
      const element = mixer.elements[mixer.spawned % mixer.elements.length]
      if (element === undefined) break
      const target = emptyCells[0] ?? replaceableCells[0]
      if (target === undefined) break
      if (draft.board[target]) draft.board[target] = null
      if (element === 'chocolate') draft.chocolate[target] = true
      else if (element === 'frosting') draft.frosting[target] = (draft.frosting[target] ?? 0) + 1
      else draft.features.licoriceSquares[target] = true
      mixer.spawned += 1
      spawnedCount += 1
      addEvent(draft, `Magic mixer spawned ${element} at ${target}`)
    }
    if (spawnedCount > 0) bump(draft, 'mixerSpawned', 1)
  }
}

function spawnFromCannons(draft: DraftState, ctx: TurnContext): void {
  for (const cannon of draft.features.cannons) {
    if (!isInBounds(draft.rows, draft.columns, cannon.cell)) continue
    const row = Math.floor(cannon.cell / draft.columns)
    const column = cannon.cell % draft.columns
    if (row + 1 >= draft.rows) continue
    const below = (row + 1) * draft.columns + column
    if (!ctx.playable[below]) continue
    if (draft.board[below]) continue
    if (isHardBlockerCell(draft, below)) continue
    const ammo: readonly ReferenceColor[] = cannon.ammo.length > 0 ? cannon.ammo : ['red']
    const color = ammo[cannon.cursor % ammo.length] ?? 'red'
    draft.board[below] = makeCandy(nextIdFrom(ctx.ids), color)
    cannon.cursor += 1
    cannon.spawned += 1
    bump(draft, 'cannonsSpawned', 1)
    addEvent(draft, `Cannon spawned ${color} candy at ${below}`)
  }
}

function moveGates(draft: DraftState, ctx: TurnContext): void {
  const planFor = (allowIngredients: boolean): { from: number; to: number; piece: DraftPiece }[] => {
    const outgoing = new Map<number, number>()
    const claimedTargets = new Set<number>()
    for (const gate of draft.features.gates) {
      const from = gate.from
      const to = gate.to
      if (from === to) continue
      if (!isInBounds(draft.rows, draft.columns, from) || !isInBounds(draft.rows, draft.columns, to)) continue
      if (!ctx.playable[from] || !ctx.playable[to]) continue
      if (outgoing.has(from) || claimedTargets.has(to)) continue
      if (isActiveOrderLockCell(draft, from) || isActiveOrderLockCell(draft, to)) continue
      if ((draft.marmalade[from] ?? 0) > 0 || (draft.marmalade[to] ?? 0) > 0) continue
      if (isHardBlockerCell(draft, from) || isHardBlockerCell(draft, to)) continue
      const sourcePiece = draft.board[from]
      if (!sourcePiece) continue
      if (sourcePiece.kind === 'candy') {
        if (sourcePiece.locked === true) continue
      } else if (!allowIngredients) {
        continue
      }
      const targetPiece = draft.board[to]
      if (targetPiece) {
        if (targetPiece.kind === 'candy') {
          if (targetPiece.locked === true) continue
        } else if (!allowIngredients) {
          continue
        }
      }
      outgoing.set(from, to)
      claimedTargets.add(to)
    }
    if (outgoing.size === 0) return []
    const outcomes = new Map<number, 'ok' | 'dead'>()
    for (const start of outgoing.keys()) {
      if (outcomes.has(start)) continue
      const path: number[] = []
      const local = new Map<number, number>()
      let current = start
      for (;;) {
        const resolved = outcomes.get(current)
        if (resolved !== undefined) {
          for (const node of path) outcomes.set(node, resolved)
          break
        }
        if (local.has(current)) {
          for (const node of path) outcomes.set(node, 'ok')
          break
        }
        local.set(current, path.length)
        path.push(current)
        const target = outgoing.get(current)
        if (target === undefined) {
          for (const node of path) outcomes.set(node, 'dead')
          break
        }
        if (!draft.board[target]) {
          for (const node of path) outcomes.set(node, 'ok')
          break
        }
        if (outgoing.has(target)) {
          current = target
          continue
        }
        for (const node of path) outcomes.set(node, 'dead')
        break
      }
    }
    const moves: { from: number; to: number; piece: DraftPiece }[] = []
    for (const source of [...outgoing.keys()].sort((a, b) => a - b)) {
      if (outcomes.get(source) !== 'ok') continue
      const target = outgoing.get(source)
      if (target === undefined) continue
      const piece = draft.board[source]
      if (!piece) continue
      moves.push({ from: source, to: target, piece })
    }
    return moves
  }
  let planned = planFor(false)
  if (planned.length === 0) planned = planFor(true)
  if (planned.length === 0) return
  for (const move of planned) draft.board[move.from] = null
  for (const move of planned) draft.board[move.to] = move.piece
  for (const move of planned) {
    bump(draft, 'conveyorMoves', 1)
    addEvent(draft, `Conveyor moved piece from ${move.from} to ${move.to}`)
  }
}

function canPortalTransfer(draft: DraftState, ctx: TurnContext, from: number, to: number): boolean {
  if (!isInBounds(draft.rows, draft.columns, from) || !isInBounds(draft.rows, draft.columns, to)) return false
  if (!ctx.playable[from] || !ctx.playable[to]) return false
  const piece = draft.board[from]
  if (!piece) return false
  if (piece.kind === 'candy' && piece.locked === true) return false
  if (isActiveOrderLockCell(draft, from) || isActiveOrderLockCell(draft, to)) return false
  if ((draft.marmalade[from] ?? 0) > 0 || (draft.marmalade[to] ?? 0) > 0) return false
  if (isHardBlockerCell(draft, from) || isHardBlockerCell(draft, to)) return false
  if (draft.board[to]) return false
  return true
}

function movePortals(draft: DraftState, ctx: TurnContext): void {
  for (const portal of draft.features.portals) {
    if (portal.a === portal.b) continue
    if (!isInBounds(draft.rows, draft.columns, portal.a)) continue
    if (!isInBounds(draft.rows, draft.columns, portal.b)) continue
    const pieceA = draft.board[portal.a]
    const pieceB = draft.board[portal.b]
    if (pieceA && !pieceB && canPortalTransfer(draft, ctx, portal.a, portal.b)) {
      draft.board[portal.a] = null
      draft.board[portal.b] = pieceA
      portal.uses += 1
      bump(draft, 'portalsUsed', 1)
      addEvent(draft, `Portal moved piece from ${portal.a} to ${portal.b}`)
    } else if (pieceB && !pieceA && canPortalTransfer(draft, ctx, portal.b, portal.a)) {
      draft.board[portal.b] = null
      draft.board[portal.a] = pieceB
      portal.uses += 1
      bump(draft, 'portalsUsed', 1)
      addEvent(draft, `Portal moved piece from ${portal.b} to ${portal.a}`)
    }
  }
}

function moveFallingIcing(draft: DraftState, ctx: TurnContext): void {
  for (const icing of draft.features.fallingIcing) {
    if (icing.removed || icing.layers <= 0) continue
    if (!isInBounds(draft.rows, draft.columns, icing.cell)) continue
    const row = Math.floor(icing.cell / draft.columns)
    const column = icing.cell % draft.columns
    if (row + 1 >= draft.rows) continue
    const below = (row + 1) * draft.columns + column
    if (!isFreeCellForFeature(draft, ctx, below)) continue
    icing.cell = below
    bump(draft, 'fallingIcingMoved', 1)
    addEvent(draft, `Falling icing moved to ${below}`)
  }
}

function collectIngredients(draft: DraftState, ctx: TurnContext): void {
  const { rows, columns } = draft
  for (let column = 0; column < columns; column++) {
    let bottomOpen = -1
    for (let row = rows - 1; row >= 0; row--) {
      const cell = row * columns + column
      if (!ctx.playable[cell]) continue
      if (isHardBlockerCell(draft, cell)) continue
      if (isActiveOrderLockCell(draft, cell)) continue
      if ((draft.marmalade[cell] ?? 0) > 0) continue
      bottomOpen = cell
      break
    }
    if (bottomOpen < 0) continue
    const piece = draft.board[bottomOpen]
    if (!piece || piece.kind !== 'ingredient') continue
    draft.board[bottomOpen] = null
    draft.features.ingredientsCollected += 1
    bump(draft, 'ingredientsCollected', 1)
    draft.score += SCORE.ingredientCollected
    notifyRainbowCell(draft, bottomOpen)
    addEvent(draft, `Collected ${piece.ingredient} ingredient at ${bottomOpen}`)
  }
}

function spawnDropIngredients(draft: DraftState, ctx: TurnContext): void {
  if (!draft.level.gameModeName.toLowerCase().includes('drop')) return
  const target = draft.features.ingredientsTarget
  if (draft.features.ingredientsCollected >= target) return
  let onBoard = 0
  for (const piece of draft.board) {
    if (piece && piece.kind === 'ingredient') onBoard += 1
  }
  if (onBoard + draft.features.ingredientsCollected >= target) return
  let spot: number | undefined
  for (let row = 0; row < draft.rows && spot === undefined; row++) {
    for (let column = 0; column < draft.columns; column++) {
      const cell = row * draft.columns + column
      if (isFreeCellForFeature(draft, ctx, cell)) {
        spot = cell
        break
      }
    }
  }
  if (spot === undefined) return
  const kind: ReferenceIngredientKind = (draft.level.ingredients ?? []).some(spec => spec.kind === 'sprinks')
    ? 'sprinks'
    : 'gummi'
  draft.board[spot] = { kind: 'ingredient', id: nextIdFrom(ctx.ids), ingredient: kind }
  draft.features.ingredientsSpawned += 1
  bump(draft, 'ingredientsSpawned', 1)
  addEvent(draft, `Spawned ${kind} ingredient at ${spot}`)
}

function cycleChameleonCandies(draft: DraftState): void {
  for (let cell = 0; cell < draft.board.length; cell++) {
    const piece = draft.board[cell]
    if (!piece || piece.kind !== 'candy' || piece.modifier !== 'chameleon') continue
    const index = REFERENCE_COLORS.indexOf(piece.color)
    const next = REFERENCE_COLORS[(index + 1) % REFERENCE_COLORS.length] ?? 'red'
    piece.color = next
    bump(draft, 'chameleonChanged', 1)
    addEvent(draft, `Chameleon candy at ${cell} changed to ${next}`)
  }
}

function tickCandyBombs(draft: DraftState): boolean {
  let exploded = false
  for (const piece of draft.board) {
    if (!piece || piece.kind !== 'candy') continue
    const current = piece.bombCountdown
    if (current === undefined) continue
    const next = current - 1
    piece.bombCountdown = Math.max(0, next)
    if (next <= 0) {
      exploded = true
      bump(draft, 'candyBombExplosions', 1)
      addEvent(draft, 'Candy bomb exploded')
    }
  }
  return exploded
}

function promoteSpawnerSpecials(draft: DraftState): void {
  const spawners = draft.features.specialSpawners
  if (!spawners) return
  for (let index = 0; index < REFERENCE_SPECIALS.length; index++) {
    const special = REFERENCE_SPECIALS[index]
    if (special === undefined) continue
    const weight = spawners[special]
    if (weight === undefined || weight <= 0) continue
    let alreadyPresent = false
    for (const piece of draft.board) {
      if (piece && piece.kind === 'candy' && piece.special === special) {
        alreadyPresent = true
        break
      }
    }
    if (alreadyPresent) continue
    const roll = unitFromHash(hashInts(draft.level.seed, draft.turn, index, 0x5eed))
    if (roll >= weight / 20) continue
    let targetCell: number | undefined
    for (let cell = 0; cell < draft.board.length; cell++) {
      const piece = draft.board[cell]
      if (piece && piece.kind === 'candy' && piece.special === undefined && piece.locked !== true) {
        targetCell = cell
        break
      }
    }
    if (targetCell === undefined) continue
    const piece = draft.board[targetCell]
    if (piece && piece.kind === 'candy') {
      piece.special = special
      bump(draft, 'specialsCreated', 1)
      addEvent(draft, `Special spawner created ${specialLabel(special)} candy at ${targetCell}`)
    }
  }
}

function syncJellyRemaining(draft: DraftState): void {
  draft.jellyRemaining = draft.jelly.reduce((sum, layers) => sum + layers, 0)
}

function finishTurn(draft: DraftState, bombExploded: boolean): void {
  syncJellyRemaining(draft)
  if (draft.status !== 'playing') return
  if (objectivesAreComplete(draft)) {
    draft.status = 'won'
    const stars = referenceStarsForScore(draft.score, draft.level.scoreTargets)
    draft.stars = stars === 0 ? 1 : stars
    addEvent(draft, 'Level won')
    return
  }
  if (bombExploded) {
    draft.status = 'lost'
    draft.lastError = 'Candy bomb exploded'
    return
  }
  if (draft.timeRemaining !== undefined && draft.timeRemaining <= 0) {
    draft.status = 'lost'
    addEvent(draft, 'Out of time')
    return
  }
  if (draft.moves <= 0) {
    draft.status = 'lost'
    addEvent(draft, 'Out of moves')
  }
}

function resolveEndOfTurn(draft: DraftState, ctx: TurnContext): void {
  advanceMoonstruck(draft, ctx)
  if (draft.status !== 'playing') {
    syncJellyRemaining(draft)
    return
  }
  tickMagicMixers(draft, ctx)
  spawnFromCannons(draft, ctx)
  moveGates(draft, ctx)
  movePortals(draft, ctx)
  moveFallingIcing(draft, ctx)
  collectIngredients(draft, ctx)
  spawnDropIngredients(draft, ctx)
  cycleChameleonCandies(draft)
  const bombExploded = tickCandyBombs(draft)
  promoteSpawnerSpecials(draft)
  finishTurn(draft, bombExploded)
}

export function swapReferenceCells(
  state: ReferenceGameState,
  first: number,
  second: number,
): ReferenceTurnResult {
  const playable = resolvePlayable(state.level, state.rows, state.columns)
  const rejection = validateReferenceSwap(state, playable, first, second)
  if (rejection !== undefined) return { state, accepted: false, message: rejection }

  const draft = cloneState(state)
  const ctx: TurnContext = {
    playable,
    ids: { next: maxPieceId(draft.board) + 1 },
    work: [],
    protectedCells: new Set<number>(),
    gravityAnchors: new Set<number>(),
    cascadeCount: 0,
    swapCells: [first, second],
  }
  draft.turn += 1
  draft.moves = Math.max(0, draft.moves - 1)
  if (draft.timeRemaining !== undefined) draft.timeRemaining = Math.max(0, draft.timeRemaining - 10)

  const movingFirst = draft.board[first] ?? null
  const movingSecond = draft.board[second] ?? null
  if (!movingFirst || !movingSecond) return { state, accepted: false, message: 'Cell is empty' }
  draft.board[first] = movingSecond
  draft.board[second] = movingFirst

  const message = `Swapped cells ${first} and ${second}`
  const triggered = resolveSwapTriggeredSpecials(draft, ctx, first, second)
  if (triggered) {
    flushWork(draft, ctx)
    if (draft.status === 'playing') gravityAndRefill(draft, ctx)
  }
  if (draft.status === 'playing') {
    const cascaded = resolveCascades(draft, ctx)
    if (cascaded) resolveEndOfTurn(draft, ctx)
  }
  syncJellyRemaining(draft)
  return { state: draft, accepted: true, message }
}
