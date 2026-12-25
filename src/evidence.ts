import { z } from 'zod'
export const ruleIds = ['M01','M02','M03','M04','S01','S02','S03','S04','S05','B01','B02','G01','G02','C01','C02','C03','R01','R02'] as const
export const EvidenceSchema = z.object({
  ruleId: z.enum(ruleIds),
  status: z.enum(['observed','documented','hypothesis','inconclusive']),
  variant: z.string().min(1),
  source: z.string().min(1),
  date: z.iso.date(),
  description: z.string().min(1),
  frames: z.string().optional(),
  approved: z.boolean().default(false),
}).strict()
export const EvidenceListSchema = z.array(EvidenceSchema)
export type Evidence = z.infer<typeof EvidenceSchema>
export function missingRules(evidence: readonly Evidence[], variant: string) {
  return ruleIds.filter(ruleId => !evidence.some(entry => entry.ruleId === ruleId && entry.variant === variant && entry.approved && (entry.status === 'observed' || entry.status === 'documented')))
}
