/**
 * Wall-clock presentation pacing, calibrated to visible reference clips.
 * Flash ordering, tick-derived milestones and stripe propagation rates come
 * from `action-script-timing.ts`; calibrated fields keep their visible-clip
 * values and still do not imply timing parity or delay logical resolution.
 */
import { ACTION_SCRIPT_TIMING, ticksToSeconds } from './action-script-timing'

export type PresentationTiming = Readonly<{
  domainTickMilliseconds: number
  sugarCrushIntroSeconds: number
  sugarCrushMoveSeconds: number
  sugarCrushPostSeconds: number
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
  bombFirstActivationSeconds: number
  convertedActivationStaggerSeconds: number
  bombTailSeconds: number
  hammerAnticipationSeconds: number
  hammerRemovalDelaySeconds: number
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
  sugarCrushIntroSeconds: ticksToSeconds(40),
  sugarCrushMoveSeconds: 0.23,
  sugarCrushPostSeconds: ticksToSeconds(30),
  moveSeconds: 0.12,
  swapSeconds: 0.14,
  invalidSwapNudgeSeconds: 0.08,
  invalidSwapReturnSeconds: 0.18,
  hintIdleSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.hint.checkIntervalTicks),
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
  stripeRowCellSeconds: ticksToSeconds(1 / ACTION_SCRIPT_TIMING.striped.lineCellsPerTick),
  stripeColumnCellSeconds: ticksToSeconds(1 / ACTION_SCRIPT_TIMING.striped.columnCellsPerTick),
  stripeTailSeconds: 0.28,
  wrappedFirstBlastSeconds: 0.26,
  wrappedFirstBlastImpactSeconds: 0.10,
  wrappedInterBlastAnticipationSeconds: 0.3,
  wrappedSecondBlastSeconds: 0.32,
  wrappedSecondBlastImpactSeconds: 0.11,
  wrappedStripeMergeSeconds: 0.45,
  wrappedStripePhaseStaggerSeconds: 0.6,
  bombConversionHoldSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.colorBomb.sourceRotateTicks),
  bombAnticipationSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.colorBomb.lightningOffsetTicks - ACTION_SCRIPT_TIMING.colorBomb.sourceRotateTicks),
  bombBeamSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.effects.mixLineDoneTicks - ACTION_SCRIPT_TIMING.colorBomb.lightningOffsetTicks),
  bombConversionFeedbackDelaySeconds: 0,
  bombConversionSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.effects.mixLineDoneTicks - ACTION_SCRIPT_TIMING.colorBomb.lightningOffsetTicks),
  bombFirstActivationSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.colorBomb.firstActivationTicks),
  convertedActivationStaggerSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.colorBomb.activationStaggerTicks),
  bombTailSeconds: 0.4,
  hammerAnticipationSeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.hammer.impactTicks),
  hammerRemovalDelaySeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.hammer.removalTicks - ACTION_SCRIPT_TIMING.hammer.impactTicks),
  hammerRecoverySeconds: ticksToSeconds(ACTION_SCRIPT_TIMING.hammer.markerFadeTicks),
  fishTravelSeconds: 0.5,
  fishHitSeconds: 0.45,
  fishMissSeconds: 0.05,
  reshuffleSeconds: 0.42,
  shuffleActivateSeconds: 0.22,
  shuffleCompleteSeconds: 0.24,
  extraMovesBaseSeconds: 0.48,
  extraMovesPerMoveSeconds: 0.055,
})

/**
 * Distance along a stripe line for any board shape. `columns` is the row stride
 * (both horizontal wrap and vertical row grouping); `rows` is accepted so
 * callers can pass full geometry and defaults to `columns` for legacy scalar calls.
 */
export function stripePropagationSeconds(
  anchor: number,
  target: number,
  special: 'horizontal' | 'vertical',
  columns: number,
  timing: PresentationTiming = PRESENTATION_TIMING,
  rows: number = columns,
): number {
  if (!Number.isFinite(columns) || columns <= 0 || !Number.isFinite(rows) || rows <= 0) return 0
  return special === 'horizontal'
    ? Math.abs(anchor % columns - target % columns) * timing.stripeRowCellSeconds
    : Math.abs(Math.floor(anchor / columns) - Math.floor(target / columns)) * timing.stripeColumnCellSeconds
}

export function stripeImpactSeconds(
  anchor: number,
  target: number,
  special: 'horizontal' | 'vertical',
  columns: number,
  timing: PresentationTiming = PRESENTATION_TIMING,
  rows: number = columns,
): number {
  return timing.stripeAnticipationSeconds + stripePropagationSeconds(anchor, target, special, columns, timing, rows)
}
