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
  * burst, and Fish travel takes about half a second.
  * Flash Tick data (`Ticks.TicksPerSecond = 30`; `ItemFactory` Color Bomb +
  * line/column removal ticks start at 27 and advance by 8) motivates readable
  * stage holds. The 27 ticks are relative to swap completion: Flash swaps run
  * 8 ticks, then `updateSwapCheck` builds the temporary striped targets, and
  * `Fx_Mix_ColorLine` begins around +5 ticks with target flashes around
  * +10..24 ticks. The project keeps a shorter 0.1 s swap but places converted
  * target appearance at swap completion and the first converted activation
  * 0.9 s later, with subsequent converted activations ~0.27 s apart. Stages
  * overlap where Flash overlaps them; holds are not stacked on top.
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
  bombConversionHoldSeconds: number
  bombConversionFeedbackDelaySeconds: number
  bombConversionSeconds: number
  bombActivationHoldSeconds: number
  convertedActivationStaggerSeconds: number
  hammerAnticipationSeconds: number
  hammerRecoverySeconds: number
  fishTravelSeconds: number
  blockerDamageSeconds: number
  objectiveCollectionSeconds: number
  reshuffleSeconds: number
  completionSeconds: number
}>

export const PRESENTATION_TIMING: PresentationTiming = Object.freeze({
  domainTickMilliseconds: 100,
  moveSeconds: 0.1,
  swapSeconds: 0.1,
  invalidSwapNudgeSeconds: 0.08,
  invalidSwapReturnSeconds: 0.18,
  cascadeStaggerSeconds: 0.2,
  cascadeMaxDelaySeconds: 1.2,
  damageSeconds: 0.38,
  crushWindupSeconds: 0.1,
  crushCollapseSeconds: 0.08,
  crushDebrisSeconds: 0.48,
  specialCreationSeconds: 0.4,
  bombCreationSeconds: 0.5,
  stripeAnticipationSeconds: 0.04,
  stripeTravelSeconds: 0.34,
  wrappedFirstBlastSeconds: 0.26,
  wrappedInterBlastAnticipationSeconds: 0.3,
  wrappedSecondBlastSeconds: 0.32,
  wrappedStripeMergeSeconds: 0.5,
  wrappedStripePhaseStaggerSeconds: 0.42,
  // Flash tick mapping from swap completion: hold 5 ticks, bolt 2 ticks,
  // beam stage ~13 ticks, target flashes at +10 ticks, first removal at +27
  // ticks. Sum after swap completion: 27 ticks = 0.9 s.
  bombAnticipationSeconds: 0.0667,
  bombBeamSeconds: 0.44,
  bombConversionHoldSeconds: 0.1667,
  bombConversionFeedbackDelaySeconds: 0.1,
  bombConversionSeconds: 0.3,
  bombActivationHoldSeconds: 0.2266,
  convertedActivationStaggerSeconds: 0.27,
  hammerAnticipationSeconds: 0.26,
  hammerRecoverySeconds: 0.2,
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
