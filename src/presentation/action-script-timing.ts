/**
 * TypeScript port of the decompiled Flash client's timing primitives and fixed
 * tick schedules (`cc-decomp/game/scripts/.../candycrush`).
 *
 * ActionScript runs at 30 ticks per second. `Ticks.sec2Ticks` truncates toward
 * zero, and frame animators (`TickedSprite`, `TickedMovieClip`, `BitmapSprite`)
 * advance on that same tick clock. Keep this module dependency-free: the
 * presentation planner imports tick-derived fields from it, and architecture
 * checks treat planner/timing imports as pure.
 *
 * Sources: Ticks.as, render/TickedSprite.as, render/TickedMovieClip.as,
 * render/BitmapSprite.as, board/Item.as, board/FallingColumn.as,
 * board/plans/DPlan_StripedCommon.as, board/plans/DPlan_3x3.as,
 * board/swaps/StripedColorBombSwap.as, board/swaps/StripedWrappedSwap.as,
 * render/Fx_Mix_ColorLine.as, render/Fx_Mix_LineWrap.as,
 * render/Fx_Mix_WrapWrap.as, render/Fx_Shuffle.as,
 * render/itemview/*.as, ingamePowerUp/IngameBoosterCandyHammer.as, and
 * board/items/swedishfish/*.as.
 */
export const TICKS_PER_SECOND = 30
export const SECONDS_PER_TICK = 1 / TICKS_PER_SECOND

/** Flash `int()` conversion: truncate toward zero, then wrap to signed 32-bit. */
export function asInt(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.trunc(value) | 0
}

/** `Ticks.sec2Ticks` — note the truncation, not rounding. */
export function secondsToTicks(seconds: number): number {
  return asInt(seconds * TICKS_PER_SECOND)
}

/** `Ticks.ticks2Sec`. */
export function ticksToSeconds(ticks: number): number {
  return ticks * SECONDS_PER_TICK
}

/** `TickedSprite.getLivedTicks`. */
export function livedTicks(firstTick: number, currentTime: number): number {
  return currentTime - firstTick
}

/** `TickedSprite.getWantedFrame(fps, offset, add)` with Flash integer truncation. */
export function wantedFrame(lived: number, fps: number, offsetTicks = 0, addFrame = 0): number {
  return asInt(addFrame + (lived - offsetTicks) * (fps / TICKS_PER_SECOND))
}

/** Frame loop state for `TickedSprite` (items, effects and timed FX). */
export class ActionScriptTickedSprite {
  private firstTick: number
  private currentTime: number

  constructor(firstTick = 0) {
    this.firstTick = firstTick
    this.currentTime = firstTick
  }

  /** `TickedSprite.render(tick, subTick)` updates `_curTime = renderTick + subTick`. */
  render(tick: number, subTick: number): void {
    this.currentTime = tick + subTick
  }

  get lived(): number {
    return livedTicks(this.firstTick, this.currentTime)
  }

  /** `TickedSprite.getLivedShare`. */
  livedShare(durationTicks: number): number {
    return this.lived / durationTicks
  }

  wantedFrame(fps: number, offsetTicks = 0, addFrame = 0): number {
    return wantedFrame(this.lived, fps, offsetTicks, addFrame)
  }
}

/** Port of `TickedMovieClip` sequential clip playback. */
export class ActionScriptTickedMovieClip {
  currentFrame = 1

  constructor(readonly totalFrames: number, readonly fps: number, readonly repeat = true) {}

  reset(): void {
    this.currentFrame = 1
  }

  tick(): void {
    this.currentFrame += SECONDS_PER_TICK * this.fps
    if (this.currentFrame > this.totalFrames) {
      this.currentFrame = this.repeat
        ? this.currentFrame % this.totalFrames
        : this.totalFrames
    }
  }

  isDone(): boolean {
    return !this.repeat && this.currentFrame === this.totalFrames
  }

  get frame(): number {
    return asInt(this.currentFrame)
  }
}

/** Port of `BitmapSprite` looping/clamped sprite-sheet playback (default 25 fps). */
export class ActionScriptBitmapSprite {
  private frameAnimator = 0
  private playing = false
  private repeat = false
  private toBeRemoved = false
  removeAtEnd = false

  constructor(readonly totalFrames: number, readonly fps = 25) {}

  get frame(): number {
    return asInt(this.frameAnimator)
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get isToBeRemoved(): boolean {
    return this.toBeRemoved
  }

  play(repeat = false): void {
    this.repeat = repeat
    this.playing = true
    this.toBeRemoved = false
    this.frameAnimator = this.frame
  }

  stop(): void {
    this.playing = false
  }

  tick(): void {
    if (this.toBeRemoved || !this.playing) return
    this.frameAnimator += this.fps * SECONDS_PER_TICK
    if (this.frameAnimator > this.totalFrames - 1) {
      if (this.repeat) {
        this.frameAnimator %= this.totalFrames
      } else {
        this.frameAnimator = this.totalFrames - 1
        this.stop()
        if (this.removeAtEnd) this.toBeRemoved = true
      }
    }
  }
}

/**
 * Fixed schedule constants from the ActionScript source. Presentation fields in
 * `timing.ts` may calibrate visible pacing to reference clips, but these are
 * the original tick counts and formulas used for comparison and derivation.
 */
export const ACTION_SCRIPT_TIMING = Object.freeze({
  swap: Object.freeze({
    moveTicks: 8,
    failedReturnTicks: 8,
    /** `Board.as` reverse `_doSwap(..., true)` after the forward 8-tick swap. */
    failedRoundTripTicks: 16,
  }),
  fall: Object.freeze({
    gravityPerTickSquared: 0.0185,
    maxVelocityPerTick: 0.4,
    emptyColumnSpawnOffset: -0.51,
    columnSpawnOffset: -1.01,
  }),
  item: Object.freeze({
    defaultDestroyTicks: 4,
    moveTicks: 10,
  }),
  hint: Object.freeze({
    checkIntervalTicks: 150,
    visibleTicks: 41,
  }),
  striped: Object.freeze({
    lineCellsPerTick: 0.7,
    columnCellsPerTick: 0.5,
    firstTick: 1,
    doneAfterTicks: 30,
  }),
  wrapped: Object.freeze({
    temporaryCountdownTicks: 5,
    secondDestroyTicks: 10,
    wrappedStripeBlankTicks: 40,
    wrappedStripeRemovalDelayTicks: 20,
    wrapWrapExplosionFPS: 24,
    wrapWrapExplosionFrames: 13,
    wrapWrapShockwaveFPS: 100,
    wrapWrapShockwaveFrames: 15 + 80,
  }),
  wrappedStripe: Object.freeze({
    mergeTicks: 12,
    rowFrameOffsetTicks: 16,
    columnRevealTicks: 20,
    columnGrowStartTicks: 36,
    columnGrowEndTicks: 46,
    columnFrameOffsetTicks: 48,
    frameFPS: 24,
    planColumnDelayTicks: 30,
    planDoneAfterTicks: 64,
  }),
  colorBomb: Object.freeze({
    firstActivationTicks: 27,
    activationStaggerTicks: 8,
    partnerBlankTicks: 48,
    partnerDestroyTicks: 5,
    sourceRotateTicks: 5,
    sourceConvergeEndTicks: 11,
    blackHoleFPS: 20,
    blackHoleOffsetTicks: 5,
    lightningFPS: 24,
    lightningOffsetTicks: 10,
    lightningFlashFrames: [1, 2, 3, 4, 4, 4, 5, 6, 7, 8, 9] as const,
    colorColorDoneAfterTicks: 90,
    defaultBlastDelayTicks: 7,
    defaultLineDelayTicks: 5,
    colorWrapBlastDelayTicks: 10,
    colorWrapLineDelayTicks: 0,
  }),
  hammer: Object.freeze({
    removalTicks: 20,
    impactTicks: 15,
    markerFadeTicks: 10,
  }),
  creation: Object.freeze({
    stripedTweenTicks: 3,
    stripedDoubleAlphaTicks: 6,
    temporaryStripedDelayTicks: 20,
    wrappedTweenTicks: 3,
    wrappedTotalTicks: 6,
    bombFadeTicks: 10,
    creationAnimationFPS: 30,
    headAnimationFPS: 20,
  }),
  fish: Object.freeze({
    mixLineRemovalTicks: 30,
    mixWrapRemovalTicks: 20,
    mixColorBombRemovalTicks: 30,
    normalTravelMinSeconds: 1.4,
    normalTravelMaxSeconds: 1.6,
    normalTravelDistanceFactor: 0.005,
    normalTravelJitterSeconds: 0.1,
  }),
  shuffle: Object.freeze({
    collectTicks: 15,
    collectJitterMaxTicks: 9,
    reverseJitterMaxTicks: 9,
    shakeTick: 20,
    dealTick: 44,
    dealJitterMinTicks: 12,
    dealJitterMaxTicks: 21,
    fadeTick: 50,
    doneTick: 80,
    textFadeTicks: 20,
    bagFadeTicks: 10,
  }),
  effects: Object.freeze({
    mixLineDoneTicks: 24,
  }),
})

/** `StripedColorBombSwap.doSwap`: 27 + 8n ticks after swap completion, row-major. */
export function colorBombActivationTicks(order: number): number {
  return ACTION_SCRIPT_TIMING.colorBomb.firstActivationTicks + order * ACTION_SCRIPT_TIMING.colorBomb.activationStaggerTicks
}

/**
 * `DPlan_StripedCommon.getItemsToRemove`: first plan tick whose
 * `_ticks * speed` reaches the cell offset. Turned into seconds only when a
 * caller needs wall-clock pacing.
 */
export function stripedPropagationTicks(distance: number, special: 'horizontal' | 'vertical'): number {
  const speed = special === 'horizontal'
    ? ACTION_SCRIPT_TIMING.striped.lineCellsPerTick
    : ACTION_SCRIPT_TIMING.striped.columnCellsPerTick
  return Math.max(ACTION_SCRIPT_TIMING.striped.firstTick, Math.ceil(distance / speed))
}

/** `SwedishFishHandler`: normal fish travel duration in seconds. */
export function fishTravelSeconds(stagePixelDistance: number, random: number): number {
  const distance = Math.abs(stagePixelDistance) * ACTION_SCRIPT_TIMING.fish.normalTravelDistanceFactor
  return Math.min(
    ACTION_SCRIPT_TIMING.fish.normalTravelMaxSeconds,
    Math.max(ACTION_SCRIPT_TIMING.fish.normalTravelMinSeconds, distance),
  ) + random * ACTION_SCRIPT_TIMING.fish.normalTravelJitterSeconds
}

/** `SwedishFishHandler`: spawned fish delay (`removalTicks - 1`) / 30. */
export function fishSpawnDelaySeconds(removalTicks: number): number {
  return ticksToSeconds(removalTicks - 1)
}
