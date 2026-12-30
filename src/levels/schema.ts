import { z } from 'zod'

import { rectangularTopology,TopologySchema } from '../domain/topology'
export const ColorSchema = z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange'])
export const StarThresholdsSchema = z.tuple([
  z.number().int().positive(),
  z.number().int().positive(),
]).refine(thresholds => thresholds[0] < thresholds[1], { message: 'Star thresholds must increase' })
export type StarThresholds = readonly [number, number]
export const LevelSchema = z.object({
  id: z.string().min(1),
  version: z.literal(1),
  topology: TopologySchema.default(rectangularTopology),
  title: z.string().min(1),
  mode: z.enum(['order', 'light-up', 'jelly-order']).default('order'),
  moves: z.number().int().positive().max(100),
  targetColor: ColorSchema,
  targetCount: z.number().int().nonnegative().max(500),
  starThresholds: StarThresholdsSchema.default([1500, 2500]),
  licorice: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  chocolate: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  frosting: z.array(z.number().int().min(0).max(5)).length(64).default(() => Array<number>(64).fill(0)),
  turtles: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  overlay: z.array(z.number().int().min(0).max(2)).length(64).default(() => Array<number>(64).fill(0)),
  jelly: z.array(z.number().int().min(0).max(2)).length(64).default(() => Array<number>(64).fill(0)),
  weights: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative()]),
  seed: z.number().int().min(0).max(4294967295),
}).strict().superRefine((level, context) => {
  if (level.chocolate.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.overlay[index]))) context.addIssue({ code: 'custom', path: ['chocolate'], message: 'Chocolate requires unobstructed playable terrain' })
  if (level.licorice.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.chocolate[index] || level.overlay[index]))) context.addIssue({ code: 'custom', path: ['licorice'], message: 'Licorice requires unobstructed playable terrain' })
  if (!level.targetCount && !level.jelly.some(Boolean) && !level.frosting.some(Boolean)) context.addIssue({ code: 'custom', path: ['targetCount'], message: 'Level requires an objective' })
  if (level.jelly.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['jelly'], message: 'Jelly requires playable terrain' })
  if (level.frosting.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['frosting'], message: 'Frosting requires playable terrain' })
  if (level.turtles.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index]! < 1 || level.frosting[index]! > 2))) context.addIssue({ code: 'custom', path: ['turtles'], message: 'Turtle blocker requires playable terrain with 1-2 frosting layers' })
  if (level.overlay.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['overlay'], message: 'Overlay requires playable terrain' })
  if (level.weights.filter(weight => weight > 0).length < 2) context.addIssue({ code: 'custom', path: ['weights'], message: 'At least two colors require positive weights' })
})
export type Level = z.infer<typeof LevelSchema>
