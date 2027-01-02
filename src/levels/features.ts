import { z } from 'zod'

const cellIndex = z.number().int().min(0)
const ColorSchema = z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange'])
export const SpecialSchema = z.enum(['horizontal', 'vertical', 'wrapped', 'bomb', 'fish'])

export const CandyModifierSchema = z.enum(['lucky', 'chameleon', 'mystery', 'time', 'extra-moves', 'sugar-key'])
export type CandyModifier = z.infer<typeof CandyModifierSchema>

export const InitialPieceSpecSchema = z.strictObject({
  cell: cellIndex,
  color: ColorSchema.optional(),
  special: SpecialSchema.optional(),
  modifier: CandyModifierSchema.optional(),
  bombCountdown: z.number().int().min(1).max(99).optional(),
}).refine(piece => piece.color !== undefined || piece.special !== undefined || piece.modifier !== undefined || piece.bombCountdown !== undefined, {
  message: 'Initial piece must override at least one candy property',
})
export type InitialPieceSpec = z.infer<typeof InitialPieceSpecSchema>

export const MagicMixerElementSchema = z.enum(['chocolate', 'frosting', 'licorice-square'])
export type MagicMixerElement = z.infer<typeof MagicMixerElementSchema>

export const ReferenceObjectiveSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ORDER'), item: z.number().int().min(1).max(43), amount: z.number().int().min(0).max(500) }),
  z.strictObject({ type: z.literal('JELLY'), amount: z.number().int().min(0).max(500).optional() }),
  z.strictObject({ type: z.literal('INGREDIENTS'), amount: z.number().int().min(1).max(500) }),
  z.strictObject({ type: z.literal('RAINBOW_RAPIDS'), amount: z.number().int().min(1).max(500) }),
])
export type ReferenceObjective = z.infer<typeof ReferenceObjectiveSchema>

export const OrderLockSpecSchema = z.strictObject({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  item: z.number().int().min(1).max(43),
  quantity: z.number().int().min(1).max(500),
})
export type OrderLockSpec = z.infer<typeof OrderLockSpecSchema>

export const SugarChestSpecSchema = z.strictObject({ cell: cellIndex, layers: z.number().int().min(1).max(5) })
export type SugarChestSpec = z.infer<typeof SugarChestSpecSchema>

export const MagicMixerSpecSchema = z.strictObject({
  cell: cellIndex,
  hits: z.number().int().min(1).max(20).default(5),
  interval: z.number().int().min(1).max(20).default(3),
  elements: z.array(MagicMixerElementSchema).min(1).max(4).default(['chocolate']),
  amount: z.number().int().min(1).max(8).default(1),
  turnsSinceSpawn: z.number().int().min(0).max(20).default(0),
})
export type MagicMixerSpec = z.infer<typeof MagicMixerSpecSchema>

export const CannonSpecSchema = z.strictObject({
  cell: cellIndex,
  ammo: z.array(ColorSchema).min(1).max(32),
})
export type CannonSpec = z.infer<typeof CannonSpecSchema>

export const GateSpecSchema = z.strictObject({
  from: cellIndex,
  to: cellIndex,
  direction: z.number().int().min(0).max(3),
  portal: z.number().int().min(0).max(3),
})
export type GateSpec = z.infer<typeof GateSpecSchema>

export const PortalSpecSchema = z.strictObject({ a: cellIndex, b: cellIndex })
export type PortalSpec = z.infer<typeof PortalSpecSchema>

export const SkullSpecSchema = z.strictObject({
  cell: cellIndex,
  pedestals: z.array(cellIndex).min(1),
  hits: z.number().int().min(1).max(20).default(5),
})
export type SkullSpec = z.infer<typeof SkullSpecSchema>

export const CobraSpecSchema = z.strictObject({
  cell: cellIndex,
  charge: z.number().int().min(0).max(20).default(0),
  maxCharge: z.number().int().min(1).max(20).default(5),
  basket: cellIndex,
  path: z.array(cellIndex).min(1),
})
export type CobraSpec = z.infer<typeof CobraSpecSchema>

export const WrapperSpecSchema = z.strictObject({
  cells: z.array(cellIndex).min(1).max(2),
  ribbons: z.array(ColorSchema).min(1).max(5),
  revealSpecial: SpecialSchema.optional(),
  revealColor: ColorSchema.optional(),
})
export type WrapperSpec = z.infer<typeof WrapperSpecSchema>

const TileGroupBase = { cells: z.array(cellIndex).min(1).max(9) }
export const TileGroupSpecSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('gummyRope'), ...TileGroupBase, layers: z.number().int().min(1).max(10).default(3) }),
  z.strictObject({ type: z.literal('heavyLayered'), ...TileGroupBase, layers: z.number().int().min(1).max(10).default(2) }),
  z.strictObject({
    type: z.literal('colorCluster'),
    ...TileGroupBase,
    colors: z.array(ColorSchema).min(1).max(9),
  }),
  z.strictObject({ type: z.literal('nest'), ...TileGroupBase, strength: z.number().int().min(1).max(5).default(1) }),
])
export type TileGroupSpec = z.infer<typeof TileGroupSpecSchema>

export const CakeBombSpecSchema = z.strictObject({ cells: z.array(cellIndex).min(1).max(4), layers: z.number().int().min(1).max(10).default(3) })
export type CakeBombSpec = z.infer<typeof CakeBombSpecSchema>

export const FallingIcingSpecSchema = z.strictObject({ cell: cellIndex, layers: z.number().int().min(1).max(5).default(2) })
export type FallingIcingSpec = z.infer<typeof FallingIcingSpecSchema>

export const CandyBombSpecSchema = z.strictObject({ cell: cellIndex, countdown: z.number().int().min(1).max(99) })
export type CandyBombSpec = z.infer<typeof CandyBombSpecSchema>

export const CandyModifierSpecSchema = z.strictObject({ cell: cellIndex, modifier: CandyModifierSchema })
export type CandyModifierSpec = z.infer<typeof CandyModifierSpecSchema>

export const FrogSpecSchema = z.strictObject({
  cell: cellIndex,
  stomachSize: z.number().int().min(1).max(30),
  fed: z.number().int().min(0).max(30).default(0),
  active: z.boolean().default(true),
})
export type FrogSpec = z.infer<typeof FrogSpecSchema>

export const MoonstruckSpecSchema = z.strictObject({
  initialMovesUntil: z.number().int().min(0).max(50).default(0),
  duration: z.number().int().min(0).max(20).default(5),
  colorToRemove: ColorSchema.optional(),
  totalWeight: z.number().int().min(0).max(100).optional(),
  leftWeight: z.number().int().min(0).max(100).optional(),
  rightWeight: z.number().int().min(0).max(100).optional(),
  useTotalWeightCondition: z.boolean().optional(),
  useSplitWeightCondition: z.boolean().optional(),
  maxAllowedScaleDiff: z.number().int().min(0).max(100).optional(),
})
export type MoonstruckSpec = z.infer<typeof MoonstruckSpecSchema>

export const IngredientSpecSchema = z.strictObject({
  cell: cellIndex,
  kind: z.enum(['gummi', 'sprinks']).default('gummi'),
})
export type IngredientSpec = z.infer<typeof IngredientSpecSchema>

export const RainbowRapidsSpecSchema = z.strictObject({
  path: z.array(cellIndex).min(1),
  faucet: cellIndex,
  mold: cellIndex,
  target: z.number().int().min(1).max(500),
})
export type RainbowRapidsSpec = z.infer<typeof RainbowRapidsSpecSchema>

export const LevelFeaturesSchema = z.strictObject({
  orderLocks: z.array(OrderLockSpecSchema).max(56).optional(),
  sugarChests: z.array(SugarChestSpecSchema).max(80).optional(),
  magicMixers: z.array(MagicMixerSpecSchema).max(40).optional(),
  cannons: z.array(CannonSpecSchema).max(80).optional(),
  gates: z.array(GateSpecSchema).max(160).optional(),
  portals: z.array(PortalSpecSchema).max(200).optional(),
  skulls: z.array(SkullSpecSchema).max(46).optional(),
  cobras: z.array(CobraSpecSchema).max(18).optional(),
  wrappers: z.array(WrapperSpecSchema).max(50).optional(),
  tileGroups: z.array(TileGroupSpecSchema).max(50).optional(),
  cakeBombs: z.array(CakeBombSpecSchema).max(121).optional(),
  fallingIcing: z.array(FallingIcingSpecSchema).max(100).optional(),
  candyBombs: z.array(CandyBombSpecSchema).max(100).optional(),
  candyModifiers: z.array(CandyModifierSpecSchema).max(200).optional(),
  frog: FrogSpecSchema.optional(),
  moonstruck: MoonstruckSpecSchema.optional(),
  owlMode: z.boolean().optional(),
  ingredients: z.array(IngredientSpecSchema).max(100).optional(),
  ingredientCollectors: z.array(cellIndex).max(100).optional(),
  rainbowRapids: RainbowRapidsSpecSchema.optional(),
  licoriceLocks: z.array(cellIndex).max(100).optional(),
  licoriceSquares: z.array(cellIndex).max(200).optional(),
  marmalade: z.array(z.strictObject({ cell: cellIndex, layers: z.number().int().min(1).max(5) })).max(200).optional(),
  timeLimit: z.number().int().min(1).max(9999).optional(),
})
export type LevelFeatures = z.infer<typeof LevelFeaturesSchema>

export function validateFeatureSpecs(features: LevelFeatures | undefined, rows: number, columns: number): string[] {
  if (!features) return []
  const issues: string[] = []
  const valid = (cell: number): boolean => Number.isInteger(cell) && cell >= 0 && cell < rows * columns
  const check = (label: string, cell: number): void => { if (!valid(cell)) issues.push(`${label} cell ${cell} is outside ${rows}x${columns}`) }
  for (const [index, spec] of (features.orderLocks ?? []).entries()) {
    if (spec.x + spec.width > columns || spec.y + spec.height > rows) issues.push(`orderLocks.${index} rectangle exceeds board`)
  }
  for (const [index, spec] of (features.sugarChests ?? []).entries()) check(`sugarChests.${index}`, spec.cell)
  for (const [index, spec] of (features.magicMixers ?? []).entries()) check(`magicMixers.${index}`, spec.cell)
  for (const [index, spec] of (features.cannons ?? []).entries()) check(`cannons.${index}`, spec.cell)
  for (const [index, spec] of (features.gates ?? []).entries()) { check(`gates.${index}.from`, spec.from); check(`gates.${index}.to`, spec.to) }
  for (const [index, spec] of (features.portals ?? []).entries()) { check(`portals.${index}.a`, spec.a); check(`portals.${index}.b`, spec.b) }
  for (const [index, spec] of (features.skulls ?? []).entries()) { check(`skulls.${index}`, spec.cell); spec.pedestals.forEach((cell, pedestal) => check(`skulls.${index}.pedestals.${pedestal}`, cell)) }
  for (const [index, spec] of (features.cobras ?? []).entries()) { check(`cobras.${index}.cell`, spec.cell); check(`cobras.${index}.basket`, spec.basket); spec.path.forEach((cell, path) => check(`cobras.${index}.path.${path}`, cell)) }
  for (const [index, spec] of (features.wrappers ?? []).entries()) spec.cells.forEach((cell, position) => check(`wrappers.${index}.cells.${position}`, cell))
  for (const [index, spec] of (features.tileGroups ?? []).entries()) spec.cells.forEach((cell, position) => check(`tileGroups.${index}.cells.${position}`, cell))
  for (const [index, spec] of (features.cakeBombs ?? []).entries()) spec.cells.forEach((cell, position) => check(`cakeBombs.${index}.cells.${position}`, cell))
  for (const [index, spec] of (features.fallingIcing ?? []).entries()) check(`fallingIcing.${index}`, spec.cell)
  for (const [index, spec] of (features.candyBombs ?? []).entries()) check(`candyBombs.${index}`, spec.cell)
  for (const [index, spec] of (features.candyModifiers ?? []).entries()) check(`candyModifiers.${index}`, spec.cell)
  if (features.frog) check('frog', features.frog.cell)
  for (const [index, spec] of (features.ingredients ?? []).entries()) check(`ingredients.${index}`, spec.cell)
  for (const [index, cell] of (features.ingredientCollectors ?? []).entries()) check(`ingredientCollectors.${index}`, cell)
  if (features.rainbowRapids) {
    const rapids = features.rainbowRapids
    check('rainbowRapids.faucet', rapids.faucet)
    check('rainbowRapids.mold', rapids.mold)
    rapids.path.forEach((cell, index) => check(`rainbowRapids.path.${index}`, cell))
  }
  for (const [index, cell] of (features.licoriceLocks ?? []).entries()) check(`licoriceLocks.${index}`, cell)
  for (const [index, cell] of (features.licoriceSquares ?? []).entries()) check(`licoriceSquares.${index}`, cell)
  for (const [index, spec] of (features.marmalade ?? []).entries()) check(`marmalade.${index}`, spec.cell)
  return issues
}

