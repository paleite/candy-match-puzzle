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
  moves: z.number().int().positive().max(100),
  targetColor: ColorSchema,
  targetCount: z.number().int().nonnegative().max(500),
  starThresholds: StarThresholdsSchema.default([1500, 2500]),
  licorice: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  chocolate: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  frosting: z.array(z.number().int().min(0).max(5)).length(64).default(() => Array<number>(64).fill(0)),
  overlay: z.array(z.number().int().min(0).max(2)).length(64).default(() => Array<number>(64).fill(0)),
  jelly: z.array(z.number().int().min(0).max(2)).length(64).default(() => Array<number>(64).fill(0)),
  weights: z.tuple([z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive()]),
  seed: z.number().int().min(0).max(4294967295),
}).strict().superRefine((level, context) => {
  if (level.chocolate.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.overlay[index]))) context.addIssue({ code: 'custom', path: ['chocolate'], message: 'Chocolate requires unobstructed playable terrain' })
  if (level.licorice.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.chocolate[index] || level.overlay[index]))) context.addIssue({ code: 'custom', path: ['licorice'], message: 'Licorice requires unobstructed playable terrain' })
  if (!level.targetCount && !level.jelly.some(Boolean) && !level.frosting.some(Boolean)) context.addIssue({ code: 'custom', path: ['targetCount'], message: 'Level requires an objective' })
  if (level.jelly.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['jelly'], message: 'Jelly requires playable terrain' })
  if (level.frosting.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['frosting'], message: 'Frosting requires playable terrain' })
  if (level.overlay.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['overlay'], message: 'Overlay requires playable terrain' })
})
export type Level = z.infer<typeof LevelSchema>
export const levels: readonly Level[] = Array.from({ length: 10 }, (_, index) => {
  const targetCount = 20 + index * 3
  return LevelSchema.parse({
    id: 'level-' + (index + 1), version: 1, title: 'Level ' + (index + 1),
    moves: 30 - index, targetColor: ColorSchema.options[index % 6], targetCount,
    starThresholds: [targetCount * 40 + 300, targetCount * 65 + 500],
    weights: [1, 1, 1, 1, 1, 1], seed: index + 1,
  })
})
