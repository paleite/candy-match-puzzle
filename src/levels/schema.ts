import { TopologySchema, rectangularTopology } from '../domain/topology'
import { z } from 'zod'
export const ColorSchema = z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange'])
export const LevelSchema = z.object({
  id: z.string().min(1),
  version: z.literal(1),
  topology: TopologySchema.default(rectangularTopology),
  title: z.string().min(1),
  moves: z.number().int().positive().max(100),
  targetColor: ColorSchema,
  targetCount: z.number().int().positive().max(500),
  weights: z.tuple([z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive()]),
  seed: z.number().int().min(0).max(4294967295),
}).strict()
export type Level = z.infer<typeof LevelSchema>
export const levels: readonly Level[] = Array.from({ length: 10 }, (_, index) => LevelSchema.parse({
  id: 'level-' + (index + 1), version: 1, title: 'Level ' + (index + 1),
  moves: 30 - index, targetColor: ColorSchema.options[index % 6], targetCount: 20 + index * 3,
  weights: [1, 1, 1, 1, 1, 1], seed: index + 1,
}))
