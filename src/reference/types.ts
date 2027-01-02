export const REFERENCE_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type ReferenceColor = typeof REFERENCE_COLORS[number]

export const REFERENCE_SPECIALS = ['horizontal', 'vertical', 'wrapped', 'bomb', 'fish'] as const
export type ReferenceSpecial = typeof REFERENCE_SPECIALS[number]

export const REFERENCE_CANDY_MODIFIERS = ['lucky', 'chameleon', 'mystery', 'time', 'extra-moves', 'sugar-key'] as const
export type ReferenceCandyModifier = typeof REFERENCE_CANDY_MODIFIERS[number]

export type ReferenceIngredientKind = 'gummi' | 'sprinks'

export const REFERENCE_GAME_MODES = [
  'Light up',
  'Order',
  'Jelly Order',
  'Drop down',
  'Order Drop Down',
  'Jelly Drop down',
  'Rainbow Rapids',
  'Rainbow Rapids Order',
  'Rainbow Rapids Jelly',
  'Rainbow Rapids Drop Down',
] as const
export type ReferenceGameModeName = typeof REFERENCE_GAME_MODES[number]

export type ReferenceObjective =
  | Readonly<{ type: 'JELLY'; amount?: number }>
  | Readonly<{ type: 'ORDER'; item: number; amount: number }>
  | Readonly<{ type: 'INGREDIENTS'; amount: number }>
  | Readonly<{ type: 'RAINBOW_RAPIDS'; amount: number }>

export type ReferenceInitialPiece =
  | Readonly<{
    kind?: 'candy'
    color: ReferenceColor
    special?: ReferenceSpecial
    modifier?: ReferenceCandyModifier
    locked?: boolean
    bombCountdown?: number
  }>
  | Readonly<{ kind: 'ingredient'; ingredient: ReferenceIngredientKind }>

export type ReferencePiece =
  | Readonly<{
    kind: 'candy'
    id: number
    color: ReferenceColor
    special?: ReferenceSpecial
    modifier?: ReferenceCandyModifier
    locked?: boolean
    bombCountdown?: number
  }>
  | Readonly<{ kind: 'ingredient'; id: number; ingredient: ReferenceIngredientKind }>

export type OrderLockSpec = Readonly<{
  x: number
  y: number
  width: number
  height: number
  item: number
  quantity: number
}>

export type SugarChestSpec = Readonly<{ cell: number; layers: number }>

export type MagicMixerElement = 'chocolate' | 'frosting' | 'licorice'

export type MagicMixerSpec = Readonly<{
  cell: number
  hits?: number
  interval?: number
  elements?: readonly MagicMixerElement[]
  amount?: number
  turnsSinceSpawn?: number
}>

export type CannonSpec = Readonly<{ cell: number; ammo: readonly ReferenceColor[] }>

/** Conveyor belt gate mirroring the reference tuple: position -> target plus direction and portal color. */
export type GateSpec = Readonly<{
  from: number
  to: number
  direction: 0 | 1 | 2 | 3
  portal?: 0 | 1 | 2 | 3
}>

export type PortalSpec = Readonly<{ a: number; b: number }>

export type SkullSpec = Readonly<{
  cell: number
  pedestals: readonly number[]
  hits?: number
}>

export type CobraSpec = Readonly<{
  cell: number
  charge?: number
  maxCharge?: number
  basket: number
  path: readonly number[]
}>

export type WrapperSpec = Readonly<{
  cells: readonly number[]
  ribbons: readonly ReferenceColor[]
  revealSpecial?: ReferenceSpecial
  revealColor?: ReferenceColor
}>

export type TileGroupSpec =
  | Readonly<{ type: 'gummyRope'; cells: readonly number[]; layers?: number }>
  | Readonly<{ type: 'heavyLayered'; cells: readonly number[]; layers?: number }>
  | Readonly<{ type: 'colorCluster'; cells: readonly number[]; colors: readonly ReferenceColor[] }>
  | Readonly<{ type: 'nest'; cells: readonly number[]; strength: number }>

export type CakeBombSpec = Readonly<{ cells: readonly number[]; layers?: number }>
export type FallingIcingSpec = Readonly<{ cell: number; layers?: number }>
export type CandyBombSpec = Readonly<{ cell: number; countdown: number }>
export type CandyModifierSpec = Readonly<{ cell: number; modifier: ReferenceCandyModifier }>
export type FrogSpec = Readonly<{ cell: number; stomachSize: number; fed?: number; active?: boolean }>

export type MoonstruckSpec = Readonly<{
  initialMovesUntil?: number
  duration?: number
  colorToRemove?: ReferenceColor
  totalWeight?: number
  leftWeight?: number
  rightWeight?: number
}>

export type IngredientSpec = Readonly<{ cell: number; kind: ReferenceIngredientKind }>

export type RainbowRapidsSpec = Readonly<{
  path: readonly number[]
  faucet: number
  mold: number
  target?: number
}>

export type SpecialSpawnerSpec = Readonly<Partial<Record<ReferenceSpecial, number>>>

export type ReferenceLevelDefinition = Readonly<{
  id: string
  title: string
  description: string
  gameModeName: ReferenceGameModeName
  rows: number
  columns: number
  playable: readonly boolean[]
  /** Optional reference-shaped tile map. Decoded before any explicit layer arrays. */
  tileMap?: readonly (readonly string[])[]
  moveLimit: number
  scoreTargets: readonly [number, number, number]
  numberOfColours?: number
  weights: readonly [number, number, number, number, number, number]
  seed: number
  /** Reference-shaped objectives and order item pairs. Derived from gameModeName when omitted. */
  objectives?: readonly ReferenceObjective[]
  itemsToOrder?: readonly Readonly<{ item: number; quantity: number }>[]
  /** When omitted, the engine auto-fills playable unblocked cells with a match-free seeded board. */
  initialBoard?: readonly (ReferenceInitialPiece | null)[]
  jelly?: readonly number[]
  frosting?: readonly number[]
  chocolate?: readonly boolean[]
  marmalade?: readonly number[]
  orderLocks?: readonly OrderLockSpec[]
  sugarChests?: readonly SugarChestSpec[]
  magicMixers?: readonly MagicMixerSpec[]
  cannons?: readonly CannonSpec[]
  gates?: readonly GateSpec[]
  portals?: readonly PortalSpec[]
  skulls?: readonly SkullSpec[]
  cobras?: readonly CobraSpec[]
  wrappers?: readonly WrapperSpec[]
  tileGroups?: readonly TileGroupSpec[]
  cakeBombs?: readonly CakeBombSpec[]
  fallingIcing?: readonly FallingIcingSpec[]
  licoriceLocks?: readonly number[]
  licoriceSquares?: readonly number[]
  candyBombs?: readonly CandyBombSpec[]
  candyModifiers?: readonly CandyModifierSpec[]
  frog?: FrogSpec
  moonstruck?: MoonstruckSpec
  owlMode?: boolean
  ingredients?: readonly IngredientSpec[]
  rainbowRapids?: RainbowRapidsSpec
  specialSpawners?: SpecialSpawnerSpec
  timeLimit?: number
  smoke: ReferenceSmokeSpec
}>

export type OrderProgress = Readonly<{
  item: number
  label: string
  total: number
  remaining: number
}>

export type ReferenceObjectiveProgress =
  | Readonly<{ type: 'JELLY'; total: number; remaining: number }>
  | Readonly<{ type: 'ORDER'; item: number; label: string; total: number; remaining: number }>
  | Readonly<{ type: 'INGREDIENTS'; total: number; remaining: number }>
  | Readonly<{ type: 'RAINBOW_RAPIDS'; total: number; remaining: number }>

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
  turnsSinceSpawn: number
  elements: readonly MagicMixerElement[]
  amount: number
  removed: boolean
  spawned: number
}>

export type CannonState = Readonly<{
  cell: number
  ammo: readonly ReferenceColor[]
  cursor: number
  spawned: number
}>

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
  ribbons: readonly ReferenceColor[]
  revealSpecial?: ReferenceSpecial
  revealColor?: ReferenceColor
  removed: boolean
  revealedSpecial?: ReferenceSpecial
}>

export type TileGroupState =
  | Readonly<{ type: 'gummyRope'; cells: readonly number[]; layers: number; removed: boolean }>
  | Readonly<{ type: 'heavyLayered'; cells: readonly number[]; layers: number; removed: boolean }>
  | Readonly<{
    type: 'colorCluster'
    cells: readonly number[]
    pieces: readonly Readonly<{ cell: number; color: ReferenceColor; removed: boolean }>[]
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
  balance: number
  colorToRemove?: ReferenceColor
  triggeredTurn?: number
}>

export type RainbowRapidsState = Readonly<{
  path: readonly number[]
  faucet: number
  mold: number
  target: number
  progress: number
  cleared: readonly number[]
}>

export type ReferenceFeatureState = Readonly<{
  orderLocks: readonly OrderLockState[]
  sugarChests: readonly SugarChestState[]
  sugarKeysCollected: number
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
  frog?: FrogState
  moonstruck?: MoonstruckState
  ingredientsTarget: number
  ingredientsCollected: number
  ingredientsSpawned: number
  rainbowRapids?: RainbowRapidsState
  specialSpawners?: SpecialSpawnerSpec
}>

export type ReferenceGameState = Readonly<{
  level: ReferenceLevelDefinition
  rows: number
  columns: number
  board: readonly (ReferencePiece | null)[]
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  marmalade: readonly number[]
  jellyTotal: number
  jellyRemaining: number
  moves: number
  score: number
  stars: 0 | 1 | 2 | 3
  status: 'playing' | 'won' | 'lost'
  turn: number
  timeRemaining?: number
  orders: readonly OrderProgress[]
  features: ReferenceFeatureState
  metrics: Readonly<Record<string, number>>
  events: readonly string[]
  lastError?: string
}>

export type ReferenceTurnResult = Readonly<{
  state: ReferenceGameState
  accepted: boolean
  message: string
}>

export type ReferenceSmokeSpec = Readonly<{
  description: string
  swaps: readonly (readonly [number, number])[]
  expect: (state: ReferenceGameState) => boolean
}>

export type ReferenceDebugLevel = ReferenceLevelDefinition & Readonly<{ smoke: ReferenceSmokeSpec }>
