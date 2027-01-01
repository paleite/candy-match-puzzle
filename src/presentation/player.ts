import { gsap } from 'gsap'

import type { EffectId } from '../assets/manifest'
import type { RecordingState } from '../domain/recording'
import type { PlanOperation, PresentationPlan } from './plan'

export type RendererHandle = Readonly<{
  pause: () => void
  resume: () => void
  cancel: () => void
}>

export type PresentationRenderer = Readonly<{
  setState: (state: RecordingState) => void
  applyState: (state: RecordingState) => void
  execute: (operation: PlanOperation, plan: PresentationPlan) => RendererHandle | null
  cueSound?: (sound: EffectId) => void
  state: () => RecordingState
}>

export type PlaybackTask = Readonly<{
  pause: () => void
  resume: () => void
  cancel: () => void
}>

export type PlaybackClock = Readonly<{
  delay: (seconds: number, callback: () => void) => PlaybackTask
}>

export type PlayerOptions = Readonly<{
  clock?: PlaybackClock
  onComplete?: (generation: number) => void
}>

const gsapClock: PlaybackClock = {
  delay(seconds, callback) {
    const call = gsap.delayedCall(Math.max(0, seconds), callback)
    return {
      pause: () => { call.pause() },
      resume: () => { call.resume() },
      cancel: () => { call.kill() },
    }
  },
}

type ExecutedOperation = Readonly<{ operationId: string; generation: number }>

/**
 * Passive plan player: it schedules the operations supplied by the planner and
 * never computes gameplay, repairs operations or introduces choreography.
 */
export class PresentationPlayer {
  private readonly renderer: PresentationRenderer
  private readonly clock: PlaybackClock
  private readonly onComplete: ((generation: number) => void) | undefined
  private generation = 0
  private active = false
  private paused = false
  private tasks: PlaybackTask[] = []
  private handles: RendererHandle[] = []
  private executedLog: ExecutedOperation[] = []
  private completionCount = 0

  constructor(renderer: PresentationRenderer, options: PlayerOptions = {}) {
    this.renderer = renderer
    this.clock = options.clock ?? gsapClock
    this.onComplete = options.onComplete
  }

  play(plan: PresentationPlan): number {
    return this.replace(plan)
  }

  replace(plan: PresentationPlan): number {
    this.cancel()
    const generation = ++this.generation
    this.active = true
    this.paused = false
    this.renderer.setState(plan.initial)
    const operations = [...plan.operations].sort((first, second) => first.start - second.start || first.eventSequence - second.eventSequence)
    for (const operation of operations) {
      this.schedule(operation.start, () => {
        if (!this.active || generation !== this.generation) return
        this.executedLog.push({ operationId: operation.id, generation })
        const handle = this.renderer.execute(operation, plan)
        if (handle) this.handles.push(handle)
      })
    }
    for (const cue of plan.cues) {
      this.schedule(cue.time, () => {
        if (!this.active || generation !== this.generation) return
        this.renderer.cueSound?.(cue.sound)
      })
    }
    this.schedule(plan.duration, () => {
      if (!this.active || generation !== this.generation) return
      this.active = false
      this.paused = false
      this.renderer.applyState(plan.final)
      for (const task of this.tasks) task.cancel()
      this.tasks = []
      this.handles = []
      this.completionCount++
      this.onComplete?.(generation)
    })
    return generation
  }

  pause(): void {
    if (!this.active || this.paused) return
    this.paused = true
    for (const task of this.tasks) task.pause()
    for (const handle of this.handles) handle.pause()
  }

  resume(): void {
    if (!this.active || !this.paused) return
    this.paused = false
    for (const task of this.tasks) task.resume()
    for (const handle of this.handles) handle.resume()
  }

  cancel(): void {
    this.active = false
    this.paused = false
    for (const task of this.tasks) task.cancel()
    this.tasks = []
    for (const handle of this.handles) handle.cancel()
    this.handles = []
  }

  dispose(): void {
    this.cancel()
    this.generation++
  }

  isPlaying(): boolean {
    return this.active
  }

  isPaused(): boolean {
    return this.paused
  }

  currentGeneration(): number {
    return this.generation
  }

  state(): RecordingState {
    return this.renderer.state()
  }

  executed(): readonly ExecutedOperation[] {
    return this.executedLog
  }

  completions(): number {
    return this.completionCount
  }

  private schedule(delay: number, callback: () => void): void {
    const entry: { task: PlaybackTask | null; fired: boolean } = { task: null, fired: false }
    const task = this.clock.delay(Math.max(0, delay), () => {
      entry.fired = true
      if (entry.task) {
        const index = this.tasks.indexOf(entry.task)
        if (index >= 0) this.tasks.splice(index, 1)
      }
      callback()
    })
    entry.task = task
    if (!entry.fired) this.tasks.push(task)
  }
}
