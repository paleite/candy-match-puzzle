import type { Board, BoardOccupant, Candy, Color, Game, IngredientKind, IngredientOccupant } from './core'
import { areaCells, type DamageEffect } from './effects'
import {
  bumpMetric,
  type CakeBombState,
  type CannonState,
  type CobraState,
  type FallingIcingState,
  type FeatureState,
  type FrogState,
  type GateState,
  isFeatureHardBlocked,
  isFeatureHeld,
  isFeatureMarmaladeBlocked,
  type MagicMixerState,
  type MoonstruckState,
  type OrderLockState,
  type OrderState,
  type PortalState,
  type RainbowRapidsState,
  type SkullState,
  type SugarChestState,
  type TileGroupState,
  type WrapperState,
} from './feature-state'
import { columnOf, geometryOfTopology, orthogonalNeighbors, rowOf } from './geometry'
import { orderItemMatchesCandy } from './order-items'

export type FeatureDamageSource = 'match' | 'special' | 'booster'

export type FeatureHit = Readonly<{
  cell: number
  direct: boolean
  matchColor?: Color
  source: FeatureDamageSource
}>

export type FeatureDamageContext = Readonly<{
  hits: readonly FeatureHit[]
  beforeGame: Game
  removedIds: ReadonlySet<number>
}>

export type FeatureDamageResult = Readonly<{
  game: Game
  extraCells: readonly number[]
}>

export type FeatureTurnResult = Readonly<{
  game: Game
  effects: readonly DamageEffect[]
  needsSettlement: boolean
}>

type ColorClusterGroup = Extract<TileGroupState, { type: 'colorCluster' }>
type NestGroup = Extract<TileGroupState, { type: 'nest' }>
type LayeredGroup = Extract<TileGroupState, { type: 'gummyRope' | 'heavyLayered' }>

type FeatureDraft = {
  orderLocks: OrderLockState[]
  sugarChests: SugarChestState[]
  magicMixers: MagicMixerState[]
  cannons: CannonState[]
  gates: GateState[]
  portals: PortalState[]
  skulls: SkullState[]
  cobras: CobraState[]
  wrappers: WrapperState[]
  tileGroups: TileGroupState[]
  cakeBombs: CakeBombState[]
  fallingIcing: FallingIcingState[]
  licoriceSquares: boolean[]
  licoriceLocks: boolean[]
  marmalade: number[]
  frog?: FrogState
  moonstruck?: MoonstruckState
  rainbowRapids?: RainbowRapidsState
  orders: OrderState[]
  owlMode: boolean
  ingredientCollectors: readonly number[]
  ingredientsCollected: number
  ingredientsTarget: number
  ingredientsSpawned: number
  metrics: Record<string, number>
}

type MetricDraft = { metrics: Record<string, number> }
type OrderDraft = MetricDraft & Readonly<{ orders: OrderState[]; orderLocks: OrderLockState[] }>

type AggregatedHit = {
  cell: number
  direct: boolean
  matchColor?: Color
  source: FeatureDamageSource
}

type RemovedCandy = Readonly<{ cell: number; candy: Candy }>
type GatePlan = { from: number; to: number; occupant: BoardOccupant }

const STANDARD_CANDY_ORDER_ITEMS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 21]

function isCandyOccupant(occupant: BoardOccupant | null | undefined): occupant is Candy {
  return !!occupant && !('kind' in occupant)
}

function isIngredientOccupant(occupant: BoardOccupant | null | undefined): occupant is IngredientOccupant {
  return !!occupant && 'kind' in occupant
}

function sourceRank(source: FeatureDamageSource): number {
  if (source === 'booster') return 2
  if (source === 'special') return 1
  return 0
}

function bumpDraft(draft: MetricDraft, key: string, amount = 1): void {
  if (amount <= 0) return
  draft.metrics = bumpMetric(draft.metrics, key, amount)
}

function collectOrderItem(draft: OrderDraft, item: number, amount = 1): void {
  if (amount <= 0) return
  for (let index = 0; index < draft.orders.length; index++) {
    const order = draft.orders[index]
    if (!order || order.item !== item || order.remaining <= 0) continue
    draft.orders[index] = { ...order, remaining: Math.max(0, order.remaining - amount) }
  }
  for (let index = 0; index < draft.orderLocks.length; index++) {
    const lock = draft.orderLocks[index]
    if (!lock || lock.unlocked || lock.item !== item) continue
    if (lock.remaining <= 0) {
      draft.orderLocks[index] = { ...lock, remaining: 0, unlocked: true }
      bumpDraft(draft, 'orderLocksUnlocked')
      continue
    }
    const next = Math.max(0, lock.remaining - amount)
    const collected = lock.remaining - next
    draft.orderLocks[index] = next === 0
      ? { ...lock, remaining: 0, unlocked: true }
      : { ...lock, remaining: next }
    bumpDraft(draft, 'orderLockItems', collected)
    if (next === 0) bumpDraft(draft, 'orderLocksUnlocked')
  }
}

export function collectOrderProgress(features: FeatureState, item: number, amount = 1): FeatureState {
  const draft = {
    orders: [...features.orders],
    orderLocks: [...features.orderLocks],
    metrics: { ...features.metrics },
  }
  collectOrderItem(draft, item, amount)
  return { ...features, orders: draft.orders, orderLocks: draft.orderLocks, metrics: draft.metrics }
}

function collectOrderItemsForCandy(draft: FeatureDraft, candy: Candy): void {
  const items = new Set<number>(STANDARD_CANDY_ORDER_ITEMS)
  for (const order of draft.orders) items.add(order.item)
  for (const lock of draft.orderLocks) items.add(lock.item)
  for (const item of items) {
    if (orderItemMatchesCandy(item, candy)) collectOrderItem(draft, item)
  }
}

function collectLucky(draft: FeatureDraft): void {
  const orderIndex = draft.orders.findIndex(order => order.remaining > 0)
  if (orderIndex >= 0) {
    const order = draft.orders[orderIndex]
    if (order) draft.orders[orderIndex] = { ...order, remaining: Math.max(0, order.remaining - 1) }
  } else {
    const lockIndex = draft.orderLocks.findIndex(lock => !lock.unlocked && lock.remaining > 0)
    if (lockIndex >= 0) {
      const lock = draft.orderLocks[lockIndex]
      if (lock) {
        const next = Math.max(0, lock.remaining - 1)
        draft.orderLocks[lockIndex] = next === 0
          ? { ...lock, remaining: 0, unlocked: true }
          : { ...lock, remaining: next }
        bumpDraft(draft, 'orderLockItems', lock.remaining - next)
        if (next === 0) bumpDraft(draft, 'orderLocksUnlocked')
      }
    }
  }
  bumpDraft(draft, 'luckyCollected')
}

function collectChameleon(draft: FeatureDraft): void {
  const lockIndex = draft.orderLocks.findIndex(lock => !lock.unlocked && lock.remaining > 0)
  if (lockIndex >= 0) {
    const lock = draft.orderLocks[lockIndex]
    if (lock) collectOrderItem(draft, lock.item)
  } else {
    const orderIndex = draft.orders.findIndex(order => order.remaining > 0)
    if (orderIndex >= 0) {
      const order = draft.orders[orderIndex]
      if (order) draft.orders[orderIndex] = { ...order, remaining: Math.max(0, order.remaining - 1) }
    }
  }
  bumpDraft(draft, 'chameleonCollected')
}

function collectSugarKey(draft: FeatureDraft): void {
  const chestIndex = draft.sugarChests.findIndex(chest => !chest.removed)
  if (chestIndex >= 0) {
    const chest = draft.sugarChests[chestIndex]
    if (chest) {
      const next = Math.max(0, chest.layers - 1)
      if (next === 0) {
        draft.sugarChests[chestIndex] = { ...chest, layers: 0, removed: true }
        bumpDraft(draft, 'sugarChestsOpened')
      } else {
        draft.sugarChests[chestIndex] = { ...chest, layers: next }
      }
    }
  }
  bumpDraft(draft, 'sugarKeysCollected')
}

function cloneFeatureDraft(features: FeatureState): FeatureDraft {
  return {
    ...features,
    orderLocks: [...features.orderLocks],
    sugarChests: [...features.sugarChests],
    magicMixers: [...features.magicMixers],
    cannons: [...features.cannons],
    gates: [...features.gates],
    portals: [...features.portals],
    skulls: [...features.skulls],
    cobras: [...features.cobras],
    wrappers: [...features.wrappers],
    tileGroups: [...features.tileGroups],
    cakeBombs: [...features.cakeBombs],
    fallingIcing: [...features.fallingIcing],
    licoriceSquares: [...features.licoriceSquares],
    licoriceLocks: [...features.licoriceLocks],
    marmalade: [...features.marmalade],
    orders: [...features.orders],
    owlMode: features.owlMode,
    ingredientCollectors: features.ingredientCollectors,
    metrics: { ...features.metrics },
  }
}

function hasDamageFeatureWork(features: FeatureState): boolean {
  return features.orderLocks.length > 0
    || features.orders.length > 0
    || features.sugarChests.length > 0
    || features.magicMixers.length > 0
    || features.skulls.length > 0
    || features.cobras.length > 0
    || features.wrappers.length > 0
    || features.tileGroups.length > 0
    || features.cakeBombs.length > 0
    || features.fallingIcing.length > 0
    || features.licoriceSquares.some(value => value)
    || features.licoriceLocks.some(value => value)
    || features.marmalade.some(layers => layers > 0)
    || features.frog !== undefined
    || features.rainbowRapids !== undefined
}

function hasTurnEndWork(game: Game): boolean {
  const features = game.features
  if (features.magicMixers.some(mixer => !mixer.removed)) return true
  if (features.cannons.some(cannon => cannon.cursor < cannon.ammo.length)) return true
  if (features.gates.length > 0) return true
  if (features.portals.length > 0) return true
  if (features.fallingIcing.some(ice => !ice.removed && ice.layers > 0)) return true
  if (features.ingredientsSpawned < features.ingredientsTarget) return true
  if (features.moonstruck !== undefined) return true
  if (features.rainbowRapids !== undefined) return true
  return game.board.some(occupant =>
    isIngredientOccupant(occupant)
    || (isCandyOccupant(occupant) && occupant.bombCountdown !== undefined))
}

function removedCandiesFrom(board: Board, removedIds: ReadonlySet<number>): RemovedCandy[] {
  const removed: RemovedCandy[] = []
  for (const [cell, occupant] of board.entries()) {
    if (isCandyOccupant(occupant) && removedIds.has(occupant.id)) removed.push({ cell, candy: occupant })
  }
  return removed
}

export function applyFeatureDamage(game: Game, context: FeatureDamageContext): FeatureDamageResult {
  const geometry = geometryOfTopology(game.level.topology)
  const { rows, columns } = geometry
  const cells = rows * columns
  const playable = game.level.topology.playable
  const playableCell = (index: number): boolean =>
    Number.isInteger(index) && index >= 0 && index < cells && playable[index] === true

  const removedCandies = removedCandiesFrom(context.beforeGame.board, context.removedIds)
  const initialFeatures = game.features
  if (
    !hasDamageFeatureWork(initialFeatures)
    && !removedCandies.some(entry => entry.candy.modifier !== undefined || entry.candy.bombCountdown !== undefined)
  ) {
    return { game: { ...game }, extraCells: [] }
  }

  const draft = cloneFeatureDraft(initialFeatures)
  const bump = (key: string, amount = 1): void => {
    bumpDraft(draft, key, amount)
  }
  const board = [...game.board]
  let chocolate: readonly boolean[] = game.chocolate
  let moves = game.moves
  let timeRemaining = game.timeRemaining
  let nextId = game.nextId
  const extraCellSet = new Set<number>()

  // Order collection from base-damage removals and layer losses.
  for (const entry of removedCandies) {
    if (!entry.candy.licorice) collectOrderItemsForCandy(draft, entry.candy)
    if (entry.candy.bombCountdown !== undefined) collectOrderItem(draft, 20)
  }
  for (let cell = 0; cell < cells; cell++) {
    const beforeFrosting = context.beforeGame.frosting[cell] ?? 0
    const afterFrosting = game.frosting[cell] ?? 0
    if (beforeFrosting > afterFrosting) collectOrderItem(draft, 17, beforeFrosting - afterFrosting)
    if (context.beforeGame.chocolate[cell] === true && game.chocolate[cell] !== true) collectOrderItem(draft, 16)
    if (context.beforeGame.features.licoriceSquares[cell] === true && game.features.licoriceSquares[cell] !== true) {
      collectOrderItem(draft, 19)
    }
  }
  const beforeBombs = context.beforeGame.features.cakeBombs
  const afterBombs = game.features.cakeBombs
  const sharedBombs = Math.min(beforeBombs.length, afterBombs.length)
  for (let index = 0; index < sharedBombs; index++) {
    const before = beforeBombs[index]
    const after = afterBombs[index]
    if (before && after && !before.removed && after.removed) collectOrderItem(draft, 18)
  }

  // Candy modifiers on removed candies.
  for (const entry of removedCandies) {
    const modifier = entry.candy.modifier
    if (modifier === undefined) continue
    const cell = entry.cell
    switch (modifier) {
      case 'lucky':
        collectLucky(draft)
        break
      case 'chameleon':
        collectChameleon(draft)
        break
      case 'mystery': {
        const good = (game.seed + cell * 31 + entry.candy.id) % 2 === 0
        if (good) {
          moves += 1
          bump('mysteryCollected')
        } else {
          bump('mysteryBad')
          const openForChocolate = playableCell(cell)
            && board[cell] === null
            && !chocolate[cell]
            && !isFeatureHardBlocked(draft, cell)
            && !isFeatureHeld(draft, cell)
            && !isFeatureMarmaladeBlocked(draft, cell)
            && (game.frosting[cell] ?? 0) === 0
          if (openForChocolate) {
            const next = [...chocolate]
            next[cell] = true
            chocolate = next
          }
        }
        break
      }
      case 'time':
        timeRemaining = timeRemaining === undefined ? 15 : timeRemaining + 15
        bump('timeCollected')
        break
      case 'extra-moves':
        moves += 3
        bump('extraMovesCollected')
        break
      case 'sugar-key':
        collectSugarKey(draft)
        break
    }
  }

  // Aggregate hits per cell; repeated entries merge into the strongest source.
  const aggregated = new Map<number, AggregatedHit>()
  for (const hit of context.hits) {
    if (!Number.isInteger(hit.cell) || hit.cell < 0 || hit.cell >= cells) continue
    const current = aggregated.get(hit.cell)
    if (!current) {
      aggregated.set(hit.cell, {
        cell: hit.cell,
        direct: hit.direct,
        source: hit.source,
        ...(hit.matchColor !== undefined ? { matchColor: hit.matchColor } : {}),
      })
      continue
    }
    if (hit.direct) current.direct = true
    if (hit.matchColor !== undefined && (current.matchColor === undefined || hit.source === 'match')) {
      current.matchColor = hit.matchColor
    }
    if (sourceRank(hit.source) > sourceRank(current.source)) current.source = hit.source
  }
  const hits = [...aggregated.values()].sort((first, second) => first.cell - second.cell)

  const isFreeCell = (index: number): boolean =>
    playableCell(index)
    && board[index] === null
    && !isFeatureHardBlocked(draft, index)
    && !isFeatureHeld(draft, index)
    && !isFeatureMarmaladeBlocked(draft, index)
    && (game.frosting[index] ?? 0) === 0
    && !chocolate[index]

  const handledCakeBombs = new Set<number>()
  const handledMixers = new Set<number>()
  const handledSkulls = new Set<number>()
  const handledCobras = new Set<number>()
  const handledWrappers = new Set<number>()
  const handledTileGroups = new Set<number>()
  let frogHandled = false

  for (const hit of hits) {
    const cell = hit.cell
    if (draft.licoriceLocks[cell]) {
      draft.licoriceLocks[cell] = false
      bump('licoriceLocksCleared')
    }
    const marmaladeLayers = draft.marmalade[cell] ?? 0
    if (marmaladeLayers > 0) {
      const nextLayers = marmaladeLayers - 1
      draft.marmalade[cell] = nextLayers
      if (nextLayers === 0) bump('marmaladeCleared')
    }
    if (draft.licoriceSquares[cell]) {
      draft.licoriceSquares[cell] = false
      collectOrderItem(draft, 19)
      bump('licoriceSquaresCleared')
    }
    for (let index = 0; index < draft.fallingIcing.length; index++) {
      const icing = draft.fallingIcing[index]
      if (!icing || icing.removed || icing.cell !== cell) continue
      const nextLayers = Math.max(0, icing.layers - 1)
      bump('fallingIcingHits')
      if (nextLayers === 0) {
        draft.fallingIcing[index] = { ...icing, layers: 0, removed: true }
        bump('fallingIcingCleared')
      } else {
        draft.fallingIcing[index] = { ...icing, layers: nextLayers }
      }
    }
    for (let index = 0; index < draft.cakeBombs.length; index++) {
      if (handledCakeBombs.has(index)) continue
      const bomb = draft.cakeBombs[index]
      if (!bomb || bomb.removed || !bomb.cells.includes(cell)) continue
      handledCakeBombs.add(index)
      bump('cakeBombHits')
      const nextLayers = Math.max(0, bomb.layers - 1)
      if (nextLayers === 0) {
        draft.cakeBombs[index] = { ...bomb, layers: 0, removed: true }
        bump('cakeBombsCleared')
        collectOrderItem(draft, 18)
        const firstCell = bomb.cells[0]
        if (firstCell !== undefined) {
          for (const areaCell of areaCells(rows, columns, firstCell, 1)) extraCellSet.add(areaCell)
        }
      } else {
        draft.cakeBombs[index] = { ...bomb, layers: nextLayers }
      }
    }
    for (let index = 0; index < draft.magicMixers.length; index++) {
      if (handledMixers.has(index)) continue
      const mixer = draft.magicMixers[index]
      if (!mixer || mixer.removed || mixer.cell !== cell) continue
      handledMixers.add(index)
      const nextHits = mixer.hits + 1
      if (nextHits >= mixer.maxHits) {
        draft.magicMixers[index] = { ...mixer, hits: nextHits, removed: true }
        bump('magicMixersCleared')
      } else {
        draft.magicMixers[index] = { ...mixer, hits: nextHits }
        bump('magicMixerHits')
      }
    }
    for (let index = 0; index < draft.skulls.length; index++) {
      if (handledSkulls.has(index)) continue
      const skull = draft.skulls[index]
      if (!skull || skull.destroyed || skull.cell !== cell) continue
      handledSkulls.add(index)
      const nextHits = skull.hits + 1
      bump('skullHits')
      if (nextHits >= skull.maxHits) {
        draft.skulls[index] = { ...skull, hits: nextHits, destroyed: true }
        bump('skullsDestroyed')
      } else {
        const nextCell = skull.pedestals.find(pedestal => pedestal !== skull.cell)
        if (nextCell !== undefined) {
          draft.skulls[index] = { ...skull, hits: nextHits, cell: nextCell }
          bump('skullMoves')
        } else {
          draft.skulls[index] = { ...skull, hits: nextHits }
        }
      }
    }
    for (let index = 0; index < draft.cobras.length; index++) {
      if (handledCobras.has(index)) continue
      const cobra = draft.cobras[index]
      if (!cobra || cobra.done || cobra.cell !== cell) continue
      handledCobras.add(index)
      const nextCharge = cobra.charge + 1
      bump('cobraHits')
      if (nextCharge >= cobra.maxCharge) {
        draft.cobras[index] = { ...cobra, charge: nextCharge, done: true, cell: cobra.basket }
        bump('cobrasCompleted')
        for (const pathCell of cobra.path) extraCellSet.add(pathCell)
      } else {
        draft.cobras[index] = { ...cobra, charge: nextCharge }
      }
    }
    const frog = draft.frog
    if (!frogHandled && frog && frog.active && !frog.done && frog.cell === cell) {
      frogHandled = true
      const nextFed = frog.fed + 1
      bump('frogFed')
      if (nextFed >= frog.stomachSize) {
        draft.frog = { ...frog, fed: nextFed, done: true, active: false }
        bump('frogDone')
        for (const areaCell of areaCells(rows, columns, frog.cell, 1)) extraCellSet.add(areaCell)
      } else {
        draft.frog = { ...frog, fed: nextFed }
      }
    }
    for (let index = 0; index < draft.wrappers.length; index++) {
      if (handledWrappers.has(index)) continue
      const wrapper = draft.wrappers[index]
      if (!wrapper || wrapper.removed || !wrapper.cells.includes(cell)) continue
      const directBlast = hit.direct && (hit.source === 'special' || hit.source === 'booster')
      const firstRibbon = wrapper.ribbons[0]
      const matchingMatch = hit.source === 'match'
        && hit.matchColor !== undefined
        && firstRibbon !== undefined
        && hit.matchColor === firstRibbon
      if (!directBlast && !matchingMatch) continue
      handledWrappers.add(index)
      const remainingRibbons = wrapper.ribbons.slice(1)
      bump('wrapperRibbons')
      if (remainingRibbons.length === 0) {
        bump('wrappersRevealed')
        const revealed: WrapperState = { ...wrapper, ribbons: remainingRibbons, removed: true }
        draft.wrappers[index] = revealed
        const special = wrapper.revealSpecial
        if (special !== undefined) {
          let spawnCell: number | undefined
          for (const wrapperCell of wrapper.cells) {
            if (isFreeCell(wrapperCell)) {
              spawnCell = wrapperCell
              break
            }
          }
          if (spawnCell !== undefined) {
            board[spawnCell] = { id: nextId, color: wrapper.revealColor ?? 'red', special }
            nextId += 1
            draft.wrappers[index] = { ...revealed, revealedSpecial: special }
          }
        }
      } else {
        draft.wrappers[index] = { ...wrapper, ribbons: remainingRibbons }
      }
    }
    for (let index = 0; index < draft.tileGroups.length; index++) {
      const group = draft.tileGroups[index]
      if (!group || group.removed || !group.cells.includes(cell)) continue
      if (group.type === 'colorCluster') {
        const blast = hit.direct && (hit.source === 'special' || hit.source === 'booster')
        let removedPieces = 0
        const pieces = group.pieces.map(piece => {
          if (piece.removed) return piece
          const remove = blast
            || (hit.direct && piece.cell === cell)
            || (hit.matchColor !== undefined && piece.color === hit.matchColor)
          if (!remove) return piece
          removedPieces += 1
          return { ...piece, removed: true }
        })
        if (removedPieces === 0) continue
        bump('colorClusterPieces', removedPieces)
        const updated: ColorClusterGroup = { ...group, pieces }
        if (updated.pieces.length > 0 && updated.pieces.every(piece => piece.removed)) {
          draft.tileGroups[index] = { ...updated, removed: true }
          bump('tileGroupsCleared')
        } else {
          draft.tileGroups[index] = updated
        }
        continue
      }
      if (handledTileGroups.has(index)) continue
      handledTileGroups.add(index)
      bump('tileGroupHits')
      if (group.type === 'nest') {
        const nextStrength = Math.max(0, group.strength - 1)
        if (nextStrength === 0) {
          bump('nestsHatched')
          const hatched: NestGroup = { ...group, strength: 0, removed: true, hatched: true }
          draft.tileGroups[index] = hatched
          let spawnCell: number | undefined
          for (const groupCell of group.cells) {
            if (isFreeCell(groupCell)) {
              spawnCell = groupCell
              break
            }
          }
          if (spawnCell !== undefined) {
            board[spawnCell] = { id: nextId, kind: 'ingredient', ingredient: 'gummi', color: 'red' as const }
            nextId += 1
            draft.tileGroups[index] = { ...hatched, ingredientCell: spawnCell }
          }
        } else {
          draft.tileGroups[index] = { ...group, strength: nextStrength }
        }
      } else {
        const layered: LayeredGroup = group
        const nextLayers = Math.max(0, layered.layers - 1)
        if (nextLayers === 0) {
          draft.tileGroups[index] = { ...layered, layers: 0, removed: true }
          bump('tileGroupsCleared')
        } else {
          draft.tileGroups[index] = { ...layered, layers: nextLayers }
        }
      }
    }
  }

  const rapid = draft.rainbowRapids
  if (rapid) {
    const cleared = new Set(rapid.cleared)
    const nextCleared = [...rapid.cleared]
    let added = 0
    for (const hit of hits) {
      if (!rapid.path.includes(hit.cell) || cleared.has(hit.cell)) continue
      cleared.add(hit.cell)
      nextCleared.push(hit.cell)
      added += 1
    }
    if (added > 0) {
      draft.rainbowRapids = {
        ...rapid,
        cleared: nextCleared,
        progress: Math.min(rapid.target, Math.max(rapid.progress + added, nextCleared.length)),
      }
      bump('rainbowRapidsProgress', added)
    }
  }

  const extraCells: number[] = []
  for (const cell of extraCellSet) {
    if (playableCell(cell)) extraCells.push(cell)
  }
  const nextGame: Game = {
    ...game,
    board,
    features: draft,
    chocolate,
    moves,
    nextId,
    ...(timeRemaining !== undefined ? { timeRemaining } : {}),
  }
  return { game: nextGame, extraCells }
}

export function applyTurnEndFeatures(game: Game): FeatureTurnResult {
  if (!hasTurnEndWork(game)) return { game, effects: [], needsSettlement: false }

  const geometry = geometryOfTopology(game.level.topology)
  const { rows, columns } = geometry
  const cells = rows * columns
  const playable = game.level.topology.playable
  const playableCell = (index: number): boolean =>
    Number.isInteger(index) && index >= 0 && index < cells && playable[index] === true

  const initialFeatures = game.features
  let features = initialFeatures
  let metrics = initialFeatures.metrics
  const board: (BoardOccupant | null)[] = [...game.board]
  let chocolate: readonly boolean[] = game.chocolate
  let frosting: readonly number[] = game.frosting
  let nextId = game.nextId
  let changed = false
  let needsSettlement = false
  const effects: DamageEffect[] = []

  const bump = (key: string, amount = 1): void => {
    if (amount <= 0) return
    metrics = bumpMetric(metrics, key, amount)
    changed = true
  }

  const isOpenSpawnCell = (index: number): boolean =>
    playableCell(index)
    && board[index] === null
    && !frosting[index]
    && !chocolate[index]
    && !isFeatureHardBlocked(features, index)
    && !isFeatureHeld(features, index)
    && !isFeatureMarmaladeBlocked(features, index)
  const isMixerTargetCell = (index: number): boolean =>
    isOpenSpawnCell(index)
    || (playableCell(index)
      && board[index] !== null
      && !frosting[index]
      && !chocolate[index]
      && !isFeatureHardBlocked(features, index)
      && !isFeatureHeld(features, index)
      && !isFeatureMarmaladeBlocked(features, index))

  // 1. Magic Mixers.
  const nextMixers = [...features.magicMixers]
  let mixersChanged = false
  for (let index = 0; index < nextMixers.length; index++) {
    const mixer = nextMixers[index]
    if (!mixer || mixer.removed) continue
    const turns = mixer.turnsSinceSpawn + 1
    if (turns < mixer.interval) {
      nextMixers[index] = { ...mixer, turnsSinceSpawn: turns }
      mixersChanged = true
      continue
    }
    let spawnedCount = 0
    if (mixer.elements.length > 0 && mixer.amount > 0) {
      const neighbors = orthogonalNeighbors(mixer.cell, geometry)
      for (let spawnIndex = 0; spawnIndex < mixer.amount; spawnIndex++) {
        const target = neighbors.find(neighbor => isOpenSpawnCell(neighbor) || isMixerTargetCell(neighbor))
        if (target === undefined) break
        const element = mixer.elements[(mixer.spawned + spawnedCount) % mixer.elements.length]
        if (element === undefined) break
        if (board[target] !== null) {
          board[target] = null
          needsSettlement = true
        }
        if (element === 'chocolate') {
          const next = [...chocolate]
          next[target] = true
          chocolate = next
        } else if (element === 'frosting') {
          const next = [...frosting]
          next[target] = Math.max(next[target] ?? 0, 1)
          frosting = next
        } else {
          const next = [...features.licoriceSquares]
          next[target] = true
          features = { ...features, licoriceSquares: next }
        }
        spawnedCount += 1
        changed = true
      }
    }
    if (spawnedCount > 0) {
      nextMixers[index] = { ...mixer, turnsSinceSpawn: 0, spawned: mixer.spawned + spawnedCount }
      mixersChanged = true
      bump('magicMixersSpawned')
    } else {
      nextMixers[index] = { ...mixer, turnsSinceSpawn: turns }
      mixersChanged = true
    }
  }
  if (mixersChanged) {
    features = { ...features, magicMixers: nextMixers }
    changed = true
  }

  // 2. Cannons.
  const nextCannons = [...features.cannons]
  let cannonsChanged = false
  for (let index = 0; index < nextCannons.length; index++) {
    const cannon = nextCannons[index]
    if (!cannon || cannon.cursor >= cannon.ammo.length) continue
    const color = cannon.ammo[cannon.cursor]
    if (color === undefined) continue
    if (!Number.isInteger(cannon.cell) || cannon.cell < 0 || cannon.cell >= cells) continue
    const cannonRow = rowOf(cannon.cell, columns)
    const cannonColumn = columnOf(cannon.cell, columns)
    let target: number | undefined
    for (let row = cannonRow; row < rows; row++) {
      const candidate = row * columns + cannonColumn
      if (!isOpenSpawnCell(candidate)) continue
      target = candidate
      break
    }
    if (target === undefined) continue
    board[target] = { id: nextId, color }
    nextId += 1
    nextCannons[index] = { ...cannon, cursor: cannon.cursor + 1, spawned: cannon.spawned + 1 }
    cannonsChanged = true
    changed = true
    bump('cannonShots')
  }
  if (cannonsChanged) features = { ...features, cannons: nextCannons }

  // 3. Gates: simultaneous conveyor rotation from a snapshot.
  const gateCandidates: GatePlan[] = []
  const gateSources = new Set<number>()
  const gateTargets = new Set<number>()
  for (const gate of features.gates) {
    const from = gate.from
    const to = gate.to
    if (from === to || gateSources.has(from) || gateTargets.has(to)) continue
    if (!playableCell(from) || !playableCell(to)) continue
    if (frosting[from] || chocolate[from] || frosting[to] || chocolate[to]) continue
    if (isFeatureHardBlocked(features, from) || isFeatureHardBlocked(features, to)) continue
    if (isFeatureHeld(features, from) || isFeatureHeld(features, to)) continue
    if (isFeatureMarmaladeBlocked(features, from) || isFeatureMarmaladeBlocked(features, to)) continue
    if ((game.overlay[from] ?? 0) > 0) continue
    const occupant = board[from]
    if (!occupant) continue
    gateSources.add(from)
    gateTargets.add(to)
    gateCandidates.push({ from, to, occupant })
  }
  const gatePlans: GatePlan[] = []
  const plannedGateSources = new Set<number>()
  let progressed = true
  while (progressed) {
    progressed = false
    for (const candidate of gateCandidates) {
      if (plannedGateSources.has(candidate.from)) continue
      if (board[candidate.to] !== null && !plannedGateSources.has(candidate.to)) continue
      gatePlans.push(candidate)
      plannedGateSources.add(candidate.from)
      progressed = true
    }
  }
  const remainingGates = new Map<number, GatePlan>()
  for (const candidate of gateCandidates) {
    if (!plannedGateSources.has(candidate.from)) remainingGates.set(candidate.from, candidate)
  }
  const visitedGateSources = new Set<number>()
  for (const start of remainingGates.keys()) {
    if (visitedGateSources.has(start)) continue
    const path: number[] = []
    const pathIndex = new Map<number, number>()
    let current = start
    for (;;) {
      if (visitedGateSources.has(current)) break
      const repeatedAt = pathIndex.get(current)
      if (repeatedAt !== undefined) {
        for (const source of path.slice(repeatedAt)) {
          const candidate = remainingGates.get(source)
          if (!candidate || plannedGateSources.has(candidate.from)) continue
          gatePlans.push(candidate)
          plannedGateSources.add(candidate.from)
        }
        break
      }
      pathIndex.set(current, path.length)
      path.push(current)
      const candidate = remainingGates.get(current)
      if (!candidate) break
      if (!remainingGates.has(candidate.to)) break
      current = candidate.to
    }
    for (const source of path) visitedGateSources.add(source)
  }
  if (gatePlans.length > 0) {
    for (const plan of gatePlans) board[plan.from] = null
    for (const plan of gatePlans) board[plan.to] = plan.occupant
    changed = true
    bump('gatesPassed', gatePlans.length)
    needsSettlement = gatePlans.some(plan => board[plan.from] === null)
  }

  // 4. Portals (one direction a -> b to avoid ping-pong).
  const nextPortals = [...features.portals]
  let portalsChanged = false
  for (let index = 0; index < nextPortals.length; index++) {
    const portal = nextPortals[index]
    if (!portal) continue
    const from = portal.a
    const to = portal.b
    if (from === to || !playableCell(from) || !playableCell(to)) continue
    if (frosting[from] || chocolate[from] || frosting[to] || chocolate[to]) continue
    if (isFeatureHardBlocked(features, from) || isFeatureHardBlocked(features, to)) continue
    if (isFeatureHeld(features, from) || isFeatureHeld(features, to)) continue
    if (isFeatureMarmaladeBlocked(features, from) || isFeatureMarmaladeBlocked(features, to)) continue
    if ((game.overlay[from] ?? 0) > 0) continue
    const occupant = board[from]
    if (!occupant) continue
    if (board[to] !== null) continue
    board[from] = null
    board[to] = occupant
    nextPortals[index] = { ...portal, uses: portal.uses + 1 }
    portalsChanged = true
    needsSettlement = true
    changed = true
    bump('portalsUsed')
  }
  if (portalsChanged) features = { ...features, portals: nextPortals }

  // 5. Falling Icing.
  const fallingIcing = [...features.fallingIcing]
  const icingView: FeatureState = { ...features, fallingIcing }
  let icingChanged = false
  for (let index = 0; index < fallingIcing.length; index++) {
    const ice = fallingIcing[index]
    if (!ice || ice.removed || ice.layers <= 0) continue
    if (!Number.isInteger(ice.cell) || ice.cell < 0 || ice.cell >= cells) continue
    const row = rowOf(ice.cell, columns)
    if (row + 1 >= rows) continue
    const below = ice.cell + columns
    if (!playableCell(below)) continue
    if (board[below] !== null) continue
    if (frosting[below] || chocolate[below]) continue
    if (isFeatureHardBlocked(icingView, below)) continue
    if (isFeatureHeld(icingView, below) || isFeatureMarmaladeBlocked(icingView, below)) continue
    fallingIcing[index] = { ...ice, cell: below }
    icingChanged = true
    changed = true
    bump('fallingIcingMoved')
  }
  if (icingChanged) features = icingView

  // 6. Ingredients: collect at the bottom, then respawn at most one per turn.
  let collectedCount = 0
  for (let cell = 0; cell < cells; cell++) {
    const occupant = board[cell]
    if (!isIngredientOccupant(occupant)) continue
    if (!playableCell(cell)) continue
    const row = rowOf(cell, columns)
    let collectible = features.ingredientCollectors.includes(cell) || row === rows - 1
    if (!collectible) {
      const below = cell + columns
      if (!playableCell(below)) collectible = true
      else if (frosting[below] || chocolate[below]) collectible = true
      else if (isFeatureHardBlocked(features, below)) collectible = true
    }
    if (!collectible) continue
    board[cell] = null
    collectedCount += 1
    needsSettlement = true
    changed = true
  }
  if (collectedCount > 0) {
    features = { ...features, ingredientsCollected: features.ingredientsCollected + collectedCount }
    bump('ingredientsCollected', collectedCount)
  }
  if (features.ingredientsSpawned < features.ingredientsTarget) {
    const firstSpec = game.level.features?.ingredients?.[0]
    const ingredientColumn = firstSpec && Number.isInteger(firstSpec.cell) && firstSpec.cell >= 0 && firstSpec.cell < cells
      ? columnOf(firstSpec.cell, columns)
      : 0
    const ingredientKind: IngredientKind = firstSpec?.kind ?? 'gummi'
    let spawnCell: number | undefined
    for (let row = 0; row < rows; row++) {
      const cell = row * columns + ingredientColumn
      if (!playableCell(cell)) continue
      if (board[cell] !== null) continue
      if (frosting[cell] || chocolate[cell]) continue
      if (isFeatureHardBlocked(features, cell)) continue
      if (isFeatureHeld(features, cell)) continue
      if (isFeatureMarmaladeBlocked(features, cell)) continue
      spawnCell = cell
      break
    }
    if (spawnCell !== undefined) {
      board[spawnCell] = { id: nextId, kind: 'ingredient', ingredient: ingredientKind, color: 'red' as const }
      nextId += 1
      features = { ...features, ingredientsSpawned: features.ingredientsSpawned + 1 }
      changed = true
      bump('ingredientsSpawned')
    }
  }

  // 7. Candy Bombs.
  for (let cell = 0; cell < cells; cell++) {
    const occupant = board[cell]
    if (!isCandyOccupant(occupant)) continue
    const countdown = occupant.bombCountdown
    if (countdown === undefined) continue
    const nextCountdown = Math.max(0, countdown - 1)
    if (nextCountdown !== countdown) {
      board[cell] = { ...occupant, bombCountdown: nextCountdown }
      changed = true
    }
    if (countdown > 0 && nextCountdown === 0) {
      const targets = areaCells(rows, columns, cell, 1).filter(target => playableCell(target))
      if (targets.length > 0) effects.push({ cells: targets, hitSource: 'special' })
      needsSettlement = true
      changed = true
      bump('candyBombsTriggered')
    }
  }

  // 8. Moonstruck.
  const moonstruck = features.moonstruck
  if (moonstruck) {
    if (moonstruck.active) {
      const remaining = Math.max(0, moonstruck.activeMovesRemaining - 1)
      const updated: MoonstruckState = remaining === 0
        ? { ...moonstruck, active: false, activeMovesRemaining: 0, movesUntil: 0 }
        : { ...moonstruck, activeMovesRemaining: remaining }
      features = { ...features, moonstruck: updated }
      changed = true
      bump('moonstruckTurns')
    } else if (moonstruck.triggeredTurn === undefined) {
      const movesUntil = Math.max(0, moonstruck.movesUntil - 1)
      if (movesUntil > 0) {
        features = { ...features, moonstruck: { ...moonstruck, movesUntil } }
        changed = true
      } else {
        features = {
          ...features,
          moonstruck: {
            ...moonstruck,
            active: true,
            movesUntil: 0,
            activeMovesRemaining: moonstruck.duration,
            triggeredTurn: game.moves,
          },
        }
        changed = true
        bump('moonstruckTriggered')
        const color = moonstruck.colorToRemove
        if (color !== undefined) {
          const targets: number[] = []
          for (let cell = 0; cell < cells; cell++) {
            const occupant = board[cell]
            if (!isCandyOccupant(occupant) || occupant.color !== color || occupant.special === 'bomb') continue
            targets.push(cell)
          }
          if (targets.length > 0) effects.push({ cells: targets, hitSource: 'special' })
        }
      }
    }
  }

  // 9. Rainbow Rapids completion metric.
  const rapid = features.rainbowRapids
  if (rapid && rapid.progress >= rapid.target && (metrics.rainbowRapidsCompleted ?? 0) === 0) {
    bump('rainbowRapidsCompleted')
  }

  const nextFeatures: FeatureState = metrics === initialFeatures.metrics ? features : { ...features, metrics }
  if (!changed && effects.length === 0 && !needsSettlement) return { game, effects: [], needsSettlement: false }
  const nextGame: Game = { ...game, board, chocolate, frosting, features: nextFeatures, nextId }
  return { game: nextGame, effects, needsSettlement }
}
