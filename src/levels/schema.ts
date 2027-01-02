import { z } from 'zod'

import { rectangularTopology, TopologySchema } from '../domain/topology'
import { InitialPieceSpecSchema, LevelFeaturesSchema, ReferenceObjectiveSchema, validateFeatureSpecs } from './features'

export const ColorSchema = z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange'])

const LegacyStarThresholdsSchema = z.tuple([
  z.number().int().positive(),
  z.number().int().positive(),
]).refine(thresholds => thresholds[0] < thresholds[1], { message: 'Star thresholds must increase' })
const ReferenceStarThresholdsSchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
]).refine(thresholds => thresholds[0] <= thresholds[1] && thresholds[1] <= thresholds[2], { message: 'Star thresholds must be nondecreasing' })
export const StarThresholdsSchema = z.union([LegacyStarThresholdsSchema, ReferenceStarThresholdsSchema])
export type StarThresholds = readonly [number, number] | readonly [number, number, number]

export const LevelModes = [
  'order',
  'light-up',
  'jelly-order',
  'drop-down',
  'order-drop-down',
  'jelly-drop-down',
  'rainbow-rapids',
  'rainbow-rapids-order',
  'rainbow-rapids-jelly',
  'rainbow-rapids-drop-down',
] as const
export const LevelModeSchema = z.enum(LevelModes)
export type LevelMode = z.infer<typeof LevelModeSchema>

const LevelRawSchema = z.object({
  id: z.string().min(1),
  version: z.literal(1),
  topology: TopologySchema.default(rectangularTopology),
  title: z.string().min(1),
  mode: LevelModeSchema.default('order'),
  moves: z.number().int().positive().max(100),
  targetColor: ColorSchema,
  targetCount: z.number().int().nonnegative().max(500),
  starThresholds: StarThresholdsSchema.default([1500, 2500]),
  licorice: z.array(z.boolean()).optional(),
  chocolate: z.array(z.boolean()).optional(),
  frosting: z.array(z.number().int().min(0).max(5)).optional(),
  turtles: z.array(z.boolean()).optional(),
  overlay: z.array(z.number().int().min(0).max(2)).optional(),
  jelly: z.array(z.number().int().min(0).max(2)).optional(),
  weights: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative()]),
  seed: z.number().int().min(0).max(4294967295),
  objectives: z.array(ReferenceObjectiveSchema).max(6).optional(),
  initialPieces: z.array(InitialPieceSpecSchema).max(576).optional(),
  features: LevelFeaturesSchema.optional(),
}).strict().superRefine((level, context) => {
  const rows = level.topology.rows
  const columns = level.topology.columns
  const cells = rows * columns
  const arrays = {
    licorice: level.licorice,
    chocolate: level.chocolate,
    frosting: level.frosting,
    turtles: level.turtles,
    overlay: level.overlay,
    jelly: level.jelly,
  } as const
  for (const [name, values] of Object.entries(arrays)) {
    if (values && values.length !== cells) context.addIssue({ code: 'custom', path: [name], message: `${name} must have ${cells} cells` })
  }
  const playable = (index: number): boolean => level.topology.playable[index] === true
  const licorice = level.licorice ?? []
  const chocolate = level.chocolate ?? []
  const frosting = level.frosting ?? []
  const turtles = level.turtles ?? []
  const overlay = level.overlay ?? []
  const jelly = level.jelly ?? []
  if (chocolate.some((present, index) => present && (!playable(index) || frosting[index] || overlay[index]))) context.addIssue({ code: 'custom', path: ['chocolate'], message: 'Chocolate requires unobstructed playable terrain' })
  if (licorice.some((present, index) => present && (!playable(index) || frosting[index] || chocolate[index] || overlay[index]))) context.addIssue({ code: 'custom', path: ['licorice'], message: 'Licorice requires unobstructed playable terrain' })
  if (!level.targetCount && !level.objectives?.length && !jelly.some(Boolean) && !frosting.some(Boolean)) context.addIssue({ code: 'custom', path: ['targetCount'], message: 'Level requires an objective' })
  if (jelly.some((layers, index) => layers > 0 && !playable(index))) context.addIssue({ code: 'custom', path: ['jelly'], message: 'Jelly requires playable terrain' })
  if (frosting.some((layers, index) => layers > 0 && !playable(index))) context.addIssue({ code: 'custom', path: ['frosting'], message: 'Frosting requires playable terrain' })
  if (turtles.some((present, index) => present && (!playable(index) || (frosting[index] ?? 0) < 1 || (frosting[index] ?? 0) > 2))) context.addIssue({ code: 'custom', path: ['turtles'], message: 'Turtle blocker requires playable terrain with 1-2 frosting layers' })
  if (overlay.some((layers, index) => layers > 0 && !playable(index))) context.addIssue({ code: 'custom', path: ['overlay'], message: 'Overlay requires playable terrain' })
  if (level.weights.filter(weight => weight > 0).length < 2) context.addIssue({ code: 'custom', path: ['weights'], message: 'At least two colors require positive weights' })
   for (const message of validateFeatureSpecs(level.features, rows, columns)) context.addIssue({ code: 'custom', path: ['features'], message })
  if (level.features?.orderLocks?.some(lock => lock.item > 43 || !Number.isInteger(lock.item))) context.addIssue({ code: 'custom', path: ['features', 'orderLocks'], message: 'Order lock item must be an integer from 1 to 43' })
  if (level.initialPieces) {
    const seen = new Set<number>()
    for (const [index, piece] of level.initialPieces.entries()) {
      if (piece.cell < 0 || piece.cell >= cells) context.addIssue({ code: 'custom', path: ['initialPieces', index, 'cell'], message: `initialPieces cell ${piece.cell} is outside ${rows}x${columns}` })
      if (seen.has(piece.cell)) context.addIssue({ code: 'custom', path: ['initialPieces', index, 'cell'], message: `initialPieces cell ${piece.cell} is duplicated` })
      seen.add(piece.cell)
      if (!playable(piece.cell)) context.addIssue({ code: 'custom', path: ['initialPieces', index, 'cell'], message: 'initialPieces cell must be playable' })
    }
  }
})
export const LevelSchema = LevelRawSchema.transform(level => {
  const cells = level.topology.rows * level.topology.columns
  return {
    ...level,
    licorice: level.licorice ?? Array<boolean>(cells).fill(false),
    chocolate: level.chocolate ?? Array<boolean>(cells).fill(false),
    frosting: level.frosting ?? Array<number>(cells).fill(0),
    turtles: level.turtles ?? Array<boolean>(cells).fill(false),
    overlay: level.overlay ?? Array<number>(cells).fill(0),
    jelly: level.jelly ?? Array<number>(cells).fill(0),
  }
})
export type Level = z.infer<typeof LevelSchema>
