import type { EffectId } from '../../src/assets/manifest'
import type { RecordingState } from '../../src/domain/recording'
import type { PlanOperation, PresentationPlan } from '../../src/presentation/plan'
import type { PlaybackClock, PlaybackTask, PresentationRenderer, RendererHandle } from '../../src/presentation/player'
import type { Fixture } from './fixtures'

export class ManualClock implements PlaybackClock {
  now = 0
  private sequence = 0
  readonly tasks: { due: number; sequence: number; callback: () => void; paused: boolean; canceled: boolean }[] = []

  delay(seconds: number, callback: () => void): PlaybackTask {
    const task = { due: this.now + Math.max(0, seconds), sequence: this.sequence++, callback, paused: false, canceled: false }
    this.tasks.push(task)
    return {
      pause: () => { task.paused = true },
      resume: () => { task.paused = false },
      cancel: () => { task.canceled = true },
    }
  }

  advanceTo(time: number): void {
    for (;;) {
      const next = this.tasks
        .filter(task => !task.canceled && !task.paused && task.due <= time + 1e-12)
        .sort((first, second) => first.due - second.due || first.sequence - second.sequence)[0]
      if (!next) break
      this.tasks.splice(this.tasks.indexOf(next), 1)
      this.now = next.due
      next.callback()
    }
    this.now = Math.max(this.now, time)
  }
}

export class TestRenderer implements PresentationRenderer {
  private current: RecordingState
  setStateCalls = 0
  finalCalls = 0
  readonly executed: string[] = []
  readonly cues: EffectId[] = []
  readonly handles: { pause: number; resume: number; cancel: number }[] = []

  constructor(initial: RecordingState) {
    this.current = initial
  }

  setState(state: RecordingState): void {
    this.setStateCalls++
    this.current = state
  }

  applyState(state: RecordingState): void {
    this.finalCalls++
    this.current = state
  }

  execute(operation: PlanOperation): RendererHandle | null {
    this.executed.push(operation.id)
    const counts = { pause: 0, resume: 0, cancel: 0 }
    this.handles.push(counts)
    return {
      pause: () => { counts.pause++ },
      resume: () => { counts.resume++ },
      cancel: () => { counts.cancel++ },
    }
  }

  cueSound(sound: EffectId): void {
    this.cues.push(sound)
  }

  state(): RecordingState {
    return this.current
  }
}

export function commandBetween(fixture: Fixture, from: readonly [number, number], to: readonly [number, number]) {
  return {
    first: { index: fixture.index(from[1], from[0]), id: fixture.idAt(from[1], from[0]) },
    second: { index: fixture.index(to[1], to[0]), id: fixture.idAt(to[1], to[0]) },
  }
}

export function operationFor(plan: PresentationPlan, eventId: string, kind?: PlanOperation['kind']): PlanOperation {
  const operation = plan.operations.find(candidate => candidate.eventId === eventId && (kind === undefined || candidate.kind === kind))
  if (!operation) throw new Error(`Missing operation for ${eventId}${kind ? ` (${kind})` : ''}`)
  return operation
}

export function endOf(operation: PlanOperation): number {
  return operation.start + operation.duration
}
