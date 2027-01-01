/** Experimental match-gate configuration. Baseline behavior remains the default. */
export type MatchEligibilityMode = 'baseline' | 'shadow' | 'age-gate'

export type MatchEligibilityConfig = Readonly<{
  mode: MatchEligibilityMode
  /** Minimum consecutive idle samples required outside the swap-coordinate exemption. */
  threshold: number
}>

export type MatchObservationReason = 'projection-change' | 'insufficient-samples'

/** Read-only diagnostic emitted in shadow and age-gate modes. */
export type MatchObservation = Readonly<{
  tick: number
  cells: readonly number[]
  memberIds: readonly number[]
  projectionChanged: boolean
  ageEligible: boolean
  swapExempt: boolean
  reasons: readonly MatchObservationReason[]
}>

export const baselineMatchEligibility: MatchEligibilityConfig = Object.freeze({
  mode: 'baseline',
  threshold: 1,
})

export function normalizeMatchEligibility(
  config: MatchEligibilityConfig | undefined,
): MatchEligibilityConfig {
  if (!config) return baselineMatchEligibility
  if (!Number.isSafeInteger(config.threshold) || config.threshold < 1) {
    throw new Error('Match eligibility threshold must be a positive safe integer')
  }
  const mode: string = config.mode
  if (mode !== 'baseline' && mode !== 'shadow' && mode !== 'age-gate') {
    throw new Error(`Unknown match eligibility mode: ${mode}`)
  }
  return { mode: config.mode, threshold: config.threshold }
}
