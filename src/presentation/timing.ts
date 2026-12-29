/**
 * Wall-clock presentation pacing, calibrated to visible reference clips.
 * Flash ordering and stripe propagation rates inform individual milestones;
 * these values do not imply timing parity or delay logical resolution.
 */
export type PresentationTiming = Readonly<{
  domainTickMilliseconds: number
  moveSeconds: number
  swapSeconds: number
  invalidSwapNudgeSeconds: number
  invalidSwapReturnSeconds: number
  hintIdleSeconds: number
  cascadeStaggerSeconds: number
  cascadeMaxDelaySeconds: number
  damageSeconds: number
  crushWindupSeconds: number
  crushCollapseSeconds: number
  crushDebrisSeconds: number
  popRiseSeconds: number
  popSettleSeconds: number
  specialCreationSeconds: number
  bombCreationSeconds: number
  stripeAnticipationSeconds: number
  stripeRowCellSeconds: number
  stripeColumnCellSeconds: number
  stripeTailSeconds: number
  wrappedFirstBlastSeconds: number
  wrappedFirstBlastImpactSeconds: number
  wrappedInterBlastAnticipationSeconds: number
  wrappedSecondBlastSeconds: number
  wrappedSecondBlastImpactSeconds: number
  wrappedStripeMergeSeconds: number
  wrappedStripePhaseStaggerSeconds: number
  bombConversionHoldSeconds: number
  bombAnticipationSeconds: number
  bombBeamSeconds: number
  bombConversionFeedbackDelaySeconds: number
  bombConversionSeconds: number
  bombActivationHoldSeconds: number
  convertedActivationStaggerSeconds: number
  bombTailSeconds: number
  hammerAnticipationSeconds: number
  hammerRecoverySeconds: number
  fishTravelSeconds: number
  fishHitSeconds: number
  fishMissSeconds: number
  reshuffleSeconds: number
  shuffleActivateSeconds: number
  shuffleCompleteSeconds: number
  extraMovesBaseSeconds: number
  extraMovesPerMoveSeconds: number
}>

export const PRESENTATION_TIMING: PresentationTiming = Object.freeze({
  domainTickMilliseconds: 100,
  moveSeconds: 0.12,
  swapSeconds: 0.14,
  invalidSwapNudgeSeconds: 0.08,
  invalidSwapReturnSeconds: 0.18,
  hintIdleSeconds: 5,
  cascadeStaggerSeconds: 0.2,
  cascadeMaxDelaySeconds: 1.2,
  damageSeconds: 0.4,
  crushWindupSeconds: 0.045,
  crushCollapseSeconds: 0.075,
  crushDebrisSeconds: 0.48,
  popRiseSeconds: 0.1,
  popSettleSeconds: 0.12,
  specialCreationSeconds: 0.32,
  bombCreationSeconds: 0.42,
  stripeAnticipationSeconds: 0.04,
  stripeRowCellSeconds: 1 / (30 * 0.7), // Flash: 0.7 cells/tick at 30 ticks/s.
  stripeColumnCellSeconds: 1 / (30 * 0.5), // Flash: 0.5 cells/tick at 30 ticks/s.
  stripeTailSeconds: 0.28,
  wrappedFirstBlastSeconds: 0.26,
  wrappedFirstBlastImpactSeconds: 0.10,
  wrappedInterBlastAnticipationSeconds: 0.3,
  wrappedSecondBlastSeconds: 0.32,
  wrappedSecondBlastImpactSeconds: 0.11,
  wrappedStripeMergeSeconds: 0.45,
  wrappedStripePhaseStaggerSeconds: 0.6,
  bombConversionHoldSeconds: 0.0333,
  bombAnticipationSeconds: 0.0333,
  bombBeamSeconds: 0.14,
  bombConversionFeedbackDelaySeconds: 0,
  bombConversionSeconds: 0.22,
  bombActivationHoldSeconds: 0.0833,
  convertedActivationStaggerSeconds: 0.2667,
  bombTailSeconds: 0.4,
  hammerAnticipationSeconds: 0.32,
  hammerRecoverySeconds: 0.26,
  fishTravelSeconds: 0.5,
  fishHitSeconds: 0.45,
  fishMissSeconds: 0.05,
  reshuffleSeconds: 0.42,
  shuffleActivateSeconds: 0.22,
  shuffleCompleteSeconds: 0.24,
  extraMovesBaseSeconds: 0.48,
  extraMovesPerMoveSeconds: 0.055,
})

export function stripePropagationSeconds(
  anchor: number,
  target: number,
  special: 'horizontal' | 'vertical',
  gridSize: number,
  timing: PresentationTiming = PRESENTATION_TIMING,
): number {
  return special === 'horizontal'
    ? Math.abs(anchor % gridSize - target % gridSize) * timing.stripeRowCellSeconds
    : Math.abs(Math.floor(anchor / gridSize) - Math.floor(target / gridSize)) * timing.stripeColumnCellSeconds
}

export function stripeImpactSeconds(
  anchor: number,
  target: number,
  special: 'horizontal' | 'vertical',
  gridSize: number,
  timing: PresentationTiming = PRESENTATION_TIMING,
): number {
  return timing.stripeAnticipationSeconds + stripePropagationSeconds(anchor, target, special, gridSize, timing)
}
