import type { LevelFeatures, MagicMixerElement } from '../levels/features'
import type { Level } from '../levels/schema'
import type { Color } from './core'
import { orderItemLabel } from './order-items'

export type OrderLockState = Readonly<{
  x: number
  y: number
  width: number
  height: number
  cells: readonly number[]
  item: number
  total: number
  remaining: number
  unlocked: boolean
}>

export type SugarChestState = Readonly<{ cell: number; layers: number; removed: boolean }>

export type MagicMixerState = Readonly<{
  cell: number
  hits: number
  maxHits: number
  interval: number
  elements: readonly MagicMixerElement[]
  amount: number
  turnsSinceSpawn: number
  removed: boolean
  spawned: number
}>

export type CannonState = Readonly<{ cell: number; ammo: readonly Color[]; cursor: number; spawned: number }>
export type GateState = Readonly<{ from: number; to: number; direction: 0 | 1 | 2 | 3; portal: 0 | 1 | 2 | 3 }>
export type PortalState = Readonly<{ a: number; b: number; uses: number }>

export type SkullState = Readonly<{
  cell: number
  pedestals: readonly number[]
  hits: number
  maxHits: number
  destroyed: boolean
}>

export type CobraState = Readonly<{
  cell: number
  charge: number
  maxCharge: number
  basket: number
  path: readonly number[]
  done: boolean
}>

export type WrapperState = Readonly<{
  cells: readonly number[]
  ribbons: readonly Color[]
  revealSpecial?: 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'
  revealColor?: Color
  removed: boolean
  revealedSpecial?: 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'
}>

export type TileGroupState =
  | Readonly<{ type: 'gummyRope'; cells: readonly number[]; layers: number; removed: boolean }>
  | Readonly<{ type: 'heavyLayered'; cells: readonly number[]; layers: number; removed: boolean }>
  | Readonly<{
    type: 'colorCluster'
    cells: readonly number[]
    pieces: readonly Readonly<{ cell: number; color: Color; removed: boolean }>[]
    removed: boolean
  }>
  | Readonly<{
    type: 'nest'
    cells: readonly number[]
    strength: number
    removed: boolean
    hatched: boolean
    ingredientCell?: number
  }>

export type CakeBombState = Readonly<{ cells: readonly number[]; layers: number; maxLayers: number; removed: boolean }>
export type FallingIcingState = Readonly<{ cell: number; layers: number; maxLayers: number; removed: boolean }>

export type FrogState = Readonly<{
  cell: number
  stomachSize: number
  fed: number
  active: boolean
  done: boolean
}>

export type MoonstruckState = Readonly<{
  active: boolean
  movesUntil: number
  activeMovesRemaining: number
  duration: number
  colorToRemove?: Color
  triggeredTurn?: number
  totalWeight?: number
  leftWeight?: number
  rightWeight?: number
  useTotalWeightCondition?: boolean
  useSplitWeightCondition?: boolean
  maxAllowedScaleDiff?: number
}>

export type RainbowRapidsState = Readonly<{
  path: readonly number[]
  faucet: number
  mold: number
  target: number
  progress: number
  cleared: readonly number[]
}>

export type OrderState = Readonly<{ item: number; label: string; total: number; remaining: number }>

export type FeatureState = Readonly<{
  orderLocks: readonly OrderLockState[]
  sugarChests: readonly SugarChestState[]
  magicMixers: readonly MagicMixerState[]
  cannons: readonly CannonState[]
  gates: readonly GateState[]
  portals: readonly PortalState[]
  skulls: readonly SkullState[]
  cobras: readonly CobraState[]
  wrappers: readonly WrapperState[]
  tileGroups: readonly TileGroupState[]
  cakeBombs: readonly CakeBombState[]
  fallingIcing: readonly FallingIcingState[]
  licoriceSquares: readonly boolean[]
  licoriceLocks: readonly boolean[]
  marmalade: readonly number[]
  frog?: FrogState
  moonstruck?: MoonstruckState
  owlMode: boolean
  rainbowRapids?: RainbowRapidsState
  orders: readonly OrderState[]
  ingredientCollectors: readonly number[]
  ingredientsCollected: number
  ingredientsTarget: number
  ingredientsSpawned: number
  metrics: Readonly<Record<string, number>>
}>

function emptyMetrics(): Record<string, number> {
  return {}
}

export function bumpMetric(metrics: Readonly<Record<string, number>>, key: string, amount = 1): Record<string, number> {
  return { ...metrics, [key]: (metrics[key] ?? 0) + amount }
}

export function hasFeatureTurnEnd(level: Level): boolean {
  return level.features !== undefined || (level.objectives?.length ?? 0) > 0
}

export function createFeatureState(level: Level): FeatureState {
  const specs: LevelFeatures = level.features ?? {}
  const rows = level.topology.rows
  const columns = level.topology.columns
  const cells = rows * columns
  const orderLocks: OrderLockState[] = (specs.orderLocks ?? []).map(spec => {
    const lockCells: number[] = []
    for (let y = spec.y; y < spec.y + spec.height; y++) {
      for (let x = spec.x; x < spec.x + spec.width; x++) if (x >= 0 && y >= 0 && x < columns && y < rows) lockCells.push(y * columns + x)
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
  const sugarChests: SugarChestState[] = (specs.sugarChests ?? []).map(spec => ({ cell: spec.cell, layers: spec.layers, removed: false }))
  const magicMixers: MagicMixerState[] = (specs.magicMixers ?? []).map(spec => ({
    cell: spec.cell,
    hits: 0,
    maxHits: spec.hits,
    interval: spec.interval,
    elements: [...spec.elements],
    amount: spec.amount,
    turnsSinceSpawn: spec.turnsSinceSpawn,
    removed: false,
    spawned: 0,
  }))
  const cannons: CannonState[] = (specs.cannons ?? []).map(spec => ({ cell: spec.cell, ammo: [...spec.ammo], cursor: 0, spawned: 0 }))
  const gates: GateState[] = (specs.gates ?? []).map(spec => ({ from: spec.from, to: spec.to, direction: spec.direction as 0 | 1 | 2 | 3, portal: spec.portal as 0 | 1 | 2 | 3 }))
  const portals: PortalState[] = (specs.portals ?? []).map(spec => ({ a: spec.a, b: spec.b, uses: 0 }))
  const skulls: SkullState[] = (specs.skulls ?? []).map(spec => ({
    cell: spec.cell,
    pedestals: [...spec.pedestals],
    hits: 0,
    maxHits: spec.hits,
    destroyed: false,
  }))
  const cobras: CobraState[] = (specs.cobras ?? []).map(spec => ({
    cell: spec.cell,
    charge: spec.charge,
    maxCharge: spec.maxCharge,
    basket: spec.basket,
    path: [...spec.path],
    done: false,
  }))
  const wrappers: WrapperState[] = (specs.wrappers ?? []).map(spec => ({
    cells: [...spec.cells],
    ribbons: [...spec.ribbons],
    ...(spec.revealSpecial ? { revealSpecial: spec.revealSpecial } : {}),
    ...(spec.revealColor ? { revealColor: spec.revealColor } : {}),
    removed: false,
  }))
  const tileGroups: TileGroupState[] = (specs.tileGroups ?? []).map(spec => {
    if (spec.type === 'gummyRope') return { type: 'gummyRope' as const, cells: [...spec.cells], layers: spec.layers, removed: false }
    if (spec.type === 'heavyLayered') return { type: 'heavyLayered' as const, cells: [...spec.cells], layers: spec.layers, removed: false }
    if (spec.type === 'colorCluster') {
      return {
        type: 'colorCluster' as const,
        cells: [...spec.cells],
        pieces: spec.cells.map((cell, index) => ({ cell, color: spec.colors[index] ?? spec.colors[0] ?? 'red', removed: false })),
        removed: false,
      }
    }
    return { type: 'nest' as const, cells: [...spec.cells], strength: spec.strength, removed: false, hatched: false }
  })
  const cakeBombs: CakeBombState[] = (specs.cakeBombs ?? []).map(spec => ({ cells: [...spec.cells], layers: spec.layers, maxLayers: spec.layers, removed: false }))
  const fallingIcing: FallingIcingState[] = (specs.fallingIcing ?? []).map(spec => ({ cell: spec.cell, layers: spec.layers, maxLayers: spec.layers, removed: false }))
  const licoriceSquares = Array<boolean>(cells).fill(false)
  for (const cell of specs.licoriceSquares ?? []) if (cell < cells) licoriceSquares[cell] = true
  const licoriceLocks = Array<boolean>(cells).fill(false)
  for (const cell of specs.licoriceLocks ?? []) if (cell < cells) licoriceLocks[cell] = true
  const marmalade = Array<number>(cells).fill(0)
  for (const spec of specs.marmalade ?? []) if (spec.cell < cells) marmalade[spec.cell] = spec.layers
  const orders: OrderState[] = (level.objectives ?? []).flatMap(objective => objective.type === 'ORDER'
    ? [{ item: objective.item, label: orderItemLabel(objective.item), total: objective.amount, remaining: objective.amount }]
    : [])
  const ingredientsTarget = (level.objectives ?? []).find(objective => objective.type === 'INGREDIENTS')?.amount
    ?? specs.ingredients?.length
    ?? 0
  const rainbowSpec = specs.rainbowRapids
  const rainbowTarget = (level.objectives ?? []).find(objective => objective.type === 'RAINBOW_RAPIDS')?.amount ?? rainbowSpec?.target
  return {
    orderLocks,
    sugarChests,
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
    licoriceLocks,
    marmalade,
    ...(specs.frog ? { frog: { cell: specs.frog.cell, stomachSize: specs.frog.stomachSize, fed: specs.frog.fed, active: specs.frog.active, done: false } } : {}),
    ...(specs.moonstruck ? {
      moonstruck: {
        active: false,
        movesUntil: specs.moonstruck.initialMovesUntil,
        activeMovesRemaining: 0,
        duration: specs.moonstruck.duration,
        ...(specs.moonstruck.colorToRemove ? { colorToRemove: specs.moonstruck.colorToRemove } : {}),
        ...(specs.moonstruck.totalWeight !== undefined ? { totalWeight: specs.moonstruck.totalWeight } : {}),
        ...(specs.moonstruck.leftWeight !== undefined ? { leftWeight: specs.moonstruck.leftWeight } : {}),
        ...(specs.moonstruck.rightWeight !== undefined ? { rightWeight: specs.moonstruck.rightWeight } : {}),
        ...(specs.moonstruck.useTotalWeightCondition !== undefined ? { useTotalWeightCondition: specs.moonstruck.useTotalWeightCondition } : {}),
        ...(specs.moonstruck.useSplitWeightCondition !== undefined ? { useSplitWeightCondition: specs.moonstruck.useSplitWeightCondition } : {}),
        ...(specs.moonstruck.maxAllowedScaleDiff !== undefined ? { maxAllowedScaleDiff: specs.moonstruck.maxAllowedScaleDiff } : {}),
      },
    } : {}),
    owlMode: specs.owlMode ?? false,
    ...(rainbowSpec && rainbowTarget !== undefined ? {
      rainbowRapids: {
        path: [...rainbowSpec.path],
        faucet: rainbowSpec.faucet,
        mold: rainbowSpec.mold,
        target: rainbowTarget,
        progress: 0,
        cleared: [],
      },
    } : {}),
    orders,
    ingredientCollectors: [...(specs.ingredientCollectors ?? [])],
    ingredientsCollected: 0,
    ingredientsTarget,
    ingredientsSpawned: specs.ingredients?.length ?? 0,
    metrics: emptyMetrics(),
  }
}

/** Cells occupied by a hard blocker that prevents candy arrival or transit. */
export function isFeatureHardBlocked(features: FeatureState, index: number): boolean {
  if (features.sugarChests.some(chest => !chest.removed && chest.cell === index)) return true
  if (features.magicMixers.some(mixer => !mixer.removed && mixer.cell === index)) return true
  if (features.skulls.some(skull => !skull.destroyed && skull.cell === index)) return true
  if (features.cobras.some(cobra => !cobra.done && cobra.cell === index)) return true
  if (features.wrappers.some(wrapper => !wrapper.removed && wrapper.cells.includes(index))) return true
  if (features.tileGroups.some(group => !group.removed && group.cells.includes(index))) return true
  if (features.cakeBombs.some(bomb => !bomb.removed && bomb.cells.includes(index))) return true
  if (features.fallingIcing.some(ice => !ice.removed && ice.cell === index)) return true
  if (features.licoriceSquares[index]) return true
  if (features.frog && features.frog.active && !features.frog.done && features.frog.cell === index) return true
  return false
}

export function isFeatureHeld(features: FeatureState, index: number): boolean {
  if (features.licoriceLocks[index]) return true
  return features.orderLocks.some(lock => !lock.unlocked && lock.cells.includes(index))
}

export function isFeatureMarmaladeBlocked(features: FeatureState, index: number): boolean {
  return (features.marmalade[index] ?? 0) > 0
}

export function blockCellsForSpecs(specs: LevelFeatures | undefined, cells: number): readonly boolean[] {
  const blocked = Array<boolean>(cells).fill(false)
  if (!specs) return blocked
  for (const spec of specs.sugarChests ?? []) blocked[spec.cell] = true
  for (const spec of specs.magicMixers ?? []) blocked[spec.cell] = true
  // Candy cannons sit on playable cells as emitters; they do not block candy placement.
  for (const spec of specs.skulls ?? []) blocked[spec.cell] = true
  for (const spec of specs.cobras ?? []) blocked[spec.cell] = true
  for (const spec of specs.wrappers ?? []) for (const cell of spec.cells) blocked[cell] = true
  for (const spec of specs.tileGroups ?? []) for (const cell of spec.cells) blocked[cell] = true
  for (const spec of specs.cakeBombs ?? []) for (const cell of spec.cells) blocked[cell] = true
  for (const spec of specs.fallingIcing ?? []) blocked[spec.cell] = true
  for (const cell of specs.licoriceSquares ?? []) blocked[cell] = true
  if (specs.frog?.active) blocked[specs.frog.cell] = true
  return blocked
}
