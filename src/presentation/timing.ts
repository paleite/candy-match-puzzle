/**
 * Central presentation timing in seconds.
 *
 * These are project calibration values for this game, not measured Candy Crush
 * timings. Logical resolution never waits for these durations.
 */
export type PresentationTiming = Readonly<{
  moveSeconds: number
  swapSeconds: number
  invalidSwapNudgeSeconds: number
  invalidSwapReturnSeconds: number
  cascadeStaggerSeconds: number
  cascadeMaxDelaySeconds: number
  damageSeconds: number
  specialCreationSeconds: number
  stripeAnticipationSeconds: number
  stripeTravelSeconds: number
  wrappedFirstBlastSeconds: number
  wrappedInterBlastAnticipationSeconds: number
  wrappedSecondBlastSeconds: number
  bombAnticipationSeconds: number
  bombBeamSeconds: number
  bombConversionSeconds: number
  fishTravelSeconds: number
  blockerDamageSeconds: number
  objectiveCollectionSeconds: number
  reshuffleSeconds: number
  completionSeconds: number
}>

export const PRESENTATION_TIMING: PresentationTiming = Object.freeze({
  moveSeconds: 0.14,
  swapSeconds: 0.14,
  invalidSwapNudgeSeconds: 0.08,
  invalidSwapReturnSeconds: 0.18,
  cascadeStaggerSeconds: 0.045,
  cascadeMaxDelaySeconds: 0.2,
  damageSeconds: 0.42,
  specialCreationSeconds: 0.205,
  stripeAnticipationSeconds: 0.04,
  stripeTravelSeconds: 0.22,
  wrappedFirstBlastSeconds: 0.18,
  wrappedInterBlastAnticipationSeconds: 0.18,
  wrappedSecondBlastSeconds: 0.22,
  bombAnticipationSeconds: 0.02,
  bombBeamSeconds: 0.16,
  bombConversionSeconds: 0.18,
  fishTravelSeconds: 0.48,
  blockerDamageSeconds: 0.2,
  objectiveCollectionSeconds: 0.25,
  reshuffleSeconds: 0.35,
  completionSeconds: 0.38,
})

export function moveDurationForSteps(steps: number, timing: PresentationTiming = PRESENTATION_TIMING): number {
  return Math.max(timing.moveSeconds, Math.min(timing.moveSeconds * 2, timing.moveSeconds * Math.max(1, Math.abs(steps))))
}

export function stripeDistanceFraction(
  anchor: number,
  target: number,
  special: 'horizontal' | 'vertical',
  gridSize: number,
): number {
  const anchorRow = Math.floor(anchor / gridSize)
  const anchorColumn = anchor % gridSize
  const targetRow = Math.floor(target / gridSize)
  const targetColumn = target % gridSize
  const distance = special === 'horizontal' ? Math.abs(targetColumn - anchorColumn) : Math.abs(targetRow - anchorRow)
  return Math.min(1, distance / Math.max(1, gridSize - 1))
}

export function stripeImpactSeconds(
  anchor: number,
  target: number,
  special: 'horizontal' | 'vertical',
  gridSize: number,
  timing: PresentationTiming = PRESENTATION_TIMING,
): number {
  return stripeDistanceFraction(anchor, target, special, gridSize) * timing.stripeTravelSeconds
}
