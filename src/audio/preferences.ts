import { z } from 'zod'

const key = 'candy-match-puzzle:audio:v1'
const AudioPreferenceSchema = z.object({ version: z.literal(1), muted: z.boolean() }).strict()

export function loadMuted(): boolean {
  try {
    const parsed = AudioPreferenceSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    return parsed.success ? parsed.data.muted : false
  } catch {
    return false
  }
}

export function saveMuted(muted: boolean): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ version: 1, muted }))
    return true
  } catch {
    return false
  }
}
