/** Experimental match-gate configuration. Baseline behavior remains the default. */
export type MatchEligibilityMode = 'baseline' | 'shadow' | 'age-gate'

export type MatchEligibilityConfig = Readonly<{
  mode: MatchEligibilityMode
  /** Minimum consecutive idle samples required outside the swap-coordinate exemption. */
  threshold: number
}>

export type MatchObservationReason =
  | 'projection-change'
  | 'insufficient-samples'
  | 'missing-gate-member'

/** Read-only diagnostic emitted in shadow and age-gate modes. */
export type MatchObservation = Readonly<{
  tick: number
  cells: readonly number[]
  /** Native record +0x40 geometry span used for age checks and swap exemption. */
  gateCells: readonly number[]
  memberIds: readonly number[]
  projectionChanged: boolean
  ageEligible: boolean
  swapExempt: boolean
  /** Cached CBoard+0x48 all-idle flag read at the start of this pass. */
  boardAllIdle: boolean
  /** True when the age gate was active (cached board active, experimental mode). */
  gateActive: boolean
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
