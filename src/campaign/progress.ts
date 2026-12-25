import { z } from 'zod'
const key = 'candy-match-puzzle:progress:v1'
const ProgressSchema = z.object({ version: z.literal(1), completed: z.array(z.string()), rewardPoints: z.number().int().nonnegative() }).strict()
export type Progress = z.infer<typeof ProgressSchema>
export function loadProgress(): Progress {
  try {
    const parsed = ProgressSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    if (parsed.success) return parsed.data
  } catch { /* Storage is optional. */ }
  return { version: 1, completed: [], rewardPoints: 0 }
}
export function completeLevel(progress: Progress, id: string): Progress {
  if (progress.completed.includes(id)) return progress
  return { ...progress, completed: [...progress.completed, id], rewardPoints: progress.rewardPoints + 1 }
}
export function saveProgress(progress: Progress): boolean {
  try { localStorage.setItem(key, JSON.stringify(progress)); return true } catch { return false }
}
