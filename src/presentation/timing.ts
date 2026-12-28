/**
 * Central presentation timing in seconds.
 *
 * These are project calibration values, not exact measured Candy Crush
 * timings. Logical resolution never waits for these durations. Wrapped + Striped
 * pacing is calibrated from frame observations of the public King Community
 * striped + wrapped comparison video (video id 4ea9s8DbBqs, 2023 test) plus
 * older/newer clips: the specials merge into a giant candy, then three line
 * blasts clear three rows and three columns once. The current/reverted classic
 * behavior runs the two orientations sequentially; the 2023 test ran them
 * simultaneously and was later reverted after player feedback.
  * 60 fps reference creation frames (B-47Lh8ylvs) show the special appearing
  * ~0.17-0.20 s after swap motion with its burst overlapping the match clear;
  * chained bursts recur roughly every 0.17-0.30 s, so explicit causal delays
  * must not be stacked with the generic cascade stagger. Frame comparison also
  * shows cleared candies vanish in roughly 0.1 s while refill falls into the
  * burst, converted Color Bomb combinations activate shortly after the beam
  * rather than after a separate conversion pause, and Fish travel takes about
  * half a second.
 */
export type PresentationTiming = Readonly<{
  domainTickMilliseconds: number
  moveSeconds: number
  swapSeconds: number
  invalidSwapNudgeSeconds: number
  invalidSwapReturnSeconds: number
  cascadeStaggerSeconds: number
  cascadeMaxDelaySeconds: number
  damageSeconds: number
  crushWindupSeconds: number
  crushCollapseSeconds: number
  crushDebrisSeconds: number
  specialCreationSeconds: number
  bombCreationSeconds: number
  stripeAnticipationSeconds: number
  stripeTravelSeconds: number
  wrappedFirstBlastSeconds: number
  wrappedInterBlastAnticipationSeconds: number
  wrappedSecondBlastSeconds: number
  wrappedStripeMergeSeconds: number
  wrappedStripePhaseStaggerSeconds: number
  bombAnticipationSeconds: number
  bombBeamSeconds: number
  bombConversionSeconds: number
  convertedActivationStaggerSeconds: number
  fishTravelSeconds: number
  blockerDamageSeconds: number
  objectiveCollectionSeconds: number
  reshuffleSeconds: number
  completionSeconds: number
}>

export const PRESENTATION_TIMING: PresentationTiming = Object.freeze({
  domainTickMilliseconds: 100,
  moveSeconds: 0.12,
  swapSeconds: 0.15,
  invalidSwapNudgeSeconds: 0.08,
  invalidSwapReturnSeconds: 0.18,
  cascadeStaggerSeconds: 0.2,
  cascadeMaxDelaySeconds: 1.2,
  damageSeconds: 0.38,
  crushWindupSeconds: 0.04,
  crushCollapseSeconds: 0.09,
  crushDebrisSeconds: 0.42,
  specialCreationSeconds: 0.34,
  bombCreationSeconds: 0.5,
  stripeAnticipationSeconds: 0.04,
  stripeTravelSeconds: 0.34,
  wrappedFirstBlastSeconds: 0.26,
  wrappedInterBlastAnticipationSeconds: 0.3,
  wrappedSecondBlastSeconds: 0.32,
  wrappedStripeMergeSeconds: 0.5,
  wrappedStripePhaseStaggerSeconds: 0.42,
  bombAnticipationSeconds: 0.02,
  bombBeamSeconds: 0.18,
  bombConversionSeconds: 0.14,
  convertedActivationStaggerSeconds: 0.16,
  fishTravelSeconds: 0.5,
  blockerDamageSeconds: 0.28,
  objectiveCollectionSeconds: 0.32,
  reshuffleSeconds: 0.42,
  completionSeconds: 0.44,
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
