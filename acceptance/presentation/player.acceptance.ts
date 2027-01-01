import { describe, expect, it } from 'vitest'

import type { EffectId } from '../../src/assets/manifest'
import type { RecordedAppearance, RecordingState } from '../../src/domain/recording'
import type { PlanOperation } from '../../src/presentation/plan'
import { type PlaybackClock, type PlaybackTask, PresentationPlayer, type PresentationRenderer, type RendererHandle } from '../../src/presentation/player'
import { PRESENTATION_TIMING, type PresentationTiming } from '../../src/presentation/timing'
import { type FixtureName,names } from './contract'
import { fixtureRecordings } from './fixtures'
import { canonical } from './oracle'
import { adapter } from './repository-adapter'

class ManualClock implements PlaybackClock {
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

type MutableState = {
  occupants: { id: number; cell: number; appearance: RecordedAppearance }[]
  layers: { jelly: number[]; frosting: number[]; chocolate: boolean[]; overlay: number[] }
  hud: { score: number; moves: number; remaining: number; status: RecordingState['hud']['status'] }
}

function cloneState(state: RecordingState): MutableState {
  return {
    occupants: state.occupants.map(occupant => ({ id: occupant.id, cell: occupant.cell, appearance: { ...occupant.appearance } })),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function applyOperation(state: RecordingState, operation: PlanOperation): RecordingState {
  const next: MutableState = cloneState(state)
  switch (operation.kind) {
    case 'swap': {
      if (!operation.event.accepted) return canonical(next)
      const first = next.occupants.find(occupant => occupant.id === operation.event.command.first.id)
      const second = next.occupants.find(occupant => occupant.id === operation.event.command.second.id)
      if (!first || !second) throw new Error('Swap references missing occupant')
      first.cell = operation.event.command.second.index
      second.cell = operation.event.command.first.index
      return canonical(next)
    }
    case 'move': {
      const occupant = next.occupants.find(candidate => candidate.id === operation.occupantId)
      if (!occupant) throw new Error('Move references missing occupant')
      occupant.cell = operation.to
      return canonical(next)
    }
    case 'spawn': {
      next.occupants.push({
        id: operation.event.occupantId,
        cell: operation.event.cell,
        appearance: {
          color: operation.event.color,
          ...(operation.event.special ? { special: operation.event.special } : {}),
          ...(operation.event.licorice ? { licorice: true } : {}),
          ...(operation.event.temporary ? { temporary: operation.event.temporary } : {}),
        },
      })
      return canonical(next)
    }
    case 'creation': {
      const occupant = next.occupants.find(candidate => candidate.id === operation.event.occupantId)
      if (!occupant) throw new Error('Creation references missing occupant')
      occupant.cell = operation.event.anchor
      occupant.appearance = { color: operation.event.color, special: operation.event.special }
      return canonical(next)
    }
    case 'conversion': {
      const occupant = next.occupants.find(candidate => candidate.id === operation.event.occupantId)
      if (!occupant) throw new Error('Conversion references missing occupant')
      occupant.appearance = { ...occupant.appearance, color: operation.event.color, special: operation.event.special }
      return canonical(next)
    }
    case 'clear': {
      next.occupants = next.occupants.filter(occupant => occupant.id !== operation.event.occupantId)
      return canonical(next)
    }
    case 'layer': {
      next.layers.jelly[operation.event.index] = operation.event.jelly
      next.layers.frosting[operation.event.index] = operation.event.frosting
      next.layers.chocolate[operation.event.index] = operation.event.chocolate
      next.layers.overlay[operation.event.index] = operation.event.overlay
      return canonical(next)
    }
    case 'hud': {
      next.hud = {
        score: operation.event.score,
        moves: operation.event.moves,
        remaining: operation.event.remaining,
        status: operation.event.status,
      }
      return canonical(next)
    }
    case 'sugarCrush':
    case 'effect':
      return canonical(next)
  }
}

class RecordingRenderer implements PresentationRenderer {
  private current: RecordingState
  setStateCalls = 0
  finalCalls = 0
  readonly executed: string[] = []
  readonly cues: EffectId[] = []
  readonly handles: { pause: number; resume: number; cancel: number }[] = []

  constructor(initial: RecordingState) {
    this.current = cloneState(initial)
  }

  setState(state: RecordingState): void {
    this.setStateCalls++
    this.current = cloneState(state)
  }

  applyState(state: RecordingState): void {
    this.finalCalls++
    this.current = cloneState(state)
  }

  execute(operation: PlanOperation): RendererHandle | null {
    this.executed.push(operation.id)
    this.current = applyOperation(this.current, operation)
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
    return canonical(this.current)
  }
}

function zeroTiming(): PresentationTiming {
  const zero = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) zero[key] = 0
  return Object.freeze(zero)
}

function scaledTiming(factor: number): PresentationTiming {
  const scaled = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) scaled[key] = PRESENTATION_TIMING[key] * factor
  return Object.freeze(scaled)
}

function setup(name: FixtureName, timing: PresentationTiming = PRESENTATION_TIMING) {
  const recording = adapter.resolveFixture(name)
  const plan = adapter.plan(recording, timing)
  const clock = new ManualClock()
  const renderer = new RecordingRenderer(plan.initial)
  const completions: number[] = []
  const player = new PresentationPlayer(renderer, { clock, onComplete: generation => completions.push(generation) })
  return { recording, plan, clock, renderer, player, completions }
}

describe('presentation player acceptance', () => {
  it.each(names)('plays %s operations and applies the final state exactly once at completion', name => {
    const { plan, clock, renderer, player, completions } = setup(name)
    const generation = player.play(plan)
    expect(player.currentGeneration()).toBe(generation)
    expect(renderer.setStateCalls).toBe(1)
    expect(renderer.finalCalls).toBe(0)
    if (plan.duration > 0) {
      clock.advanceTo(plan.duration - 1e-6)
      expect(renderer.finalCalls).toBe(0)
      expect(completions).toHaveLength(0)
    }
    clock.advanceTo(plan.duration)
    expect(renderer.finalCalls).toBe(1)
    expect(renderer.state()).toEqual(canonical(plan.final))
    expect(renderer.executed.length).toBe(plan.operations.length)
    expect(new Set(renderer.executed)).toEqual(new Set(plan.operations.map(operation => operation.id)))
    expect(renderer.cues).toEqual(plan.cues.map(cue => cue.sound))
    expect(completions).toEqual([generation])
    expect(player.isPlaying()).toBe(false)
    clock.advanceTo(plan.duration + 10)
    expect(renderer.finalCalls).toBe(1)
    expect(completions).toEqual([generation])
  })

  it('pauses and resumes scheduling and renderer handles', () => {
    const { plan, clock, renderer, player, completions } = setup('horizontal')
    player.play(plan)
    clock.advanceTo(plan.duration * 0.35)
    const beforePause = renderer.executed.length
    expect(beforePause).toBeGreaterThan(0)
    expect(beforePause).toBeLessThan(plan.operations.length)
    player.pause()
    expect(player.isPaused()).toBe(true)
    expect(renderer.handles.some(handle => handle.pause > 0)).toBe(true)
    clock.advanceTo(plan.duration + 1)
    expect(renderer.executed.length).toBe(beforePause)
    expect(renderer.finalCalls).toBe(0)
    expect(completions).toHaveLength(0)
    player.resume()
    expect(player.isPaused()).toBe(false)
    clock.advanceTo(plan.duration + 1)
    expect(renderer.finalCalls).toBe(1)
    expect(renderer.executed.length).toBe(plan.operations.length)
    expect(completions).toHaveLength(1)
  })

  it('cancels obsolete tasks and ignores leaked callbacks from an old generation', () => {
    const { plan, clock, renderer, player, completions } = setup('horizontal')
    const firstGeneration = player.play(plan)
    clock.advanceTo(plan.duration * 0.3)
    const executedBefore = renderer.executed.length
    const oldTasks = clock.tasks.map(task => ({ ...task }))
    const canceledHandles = renderer.handles.length
    const replacementPlan = adapter.plan(fixtureRecordings.vertical(), PRESENTATION_TIMING)
    const secondGeneration = player.replace(replacementPlan)
    expect(secondGeneration).toBeGreaterThan(firstGeneration)
    expect(renderer.setStateCalls).toBe(2)
    expect(renderer.handles.slice(0, canceledHandles).some(handle => handle.cancel > 0)).toBe(true)
    expect(renderer.executed.length).toBe(executedBefore)
    clock.advanceTo(clock.now + replacementPlan.duration + 1)
    expect(renderer.finalCalls).toBe(1)
    expect(renderer.state()).toEqual(canonical(replacementPlan.final))
    expect(completions).toEqual([secondGeneration])
    const afterReplacement = renderer.executed.length
    for (const task of oldTasks) task.callback()
    expect(renderer.executed.length).toBe(afterReplacement)
    expect(renderer.finalCalls).toBe(1)
    expect(completions).toEqual([secondGeneration])
  })

  it('cancel stops scheduling without applying the final state', () => {
    const { plan, clock, renderer, player, completions } = setup('horizontal')
    player.play(plan)
    clock.advanceTo(plan.duration * 0.4)
    const executedBefore = renderer.executed.length
    player.cancel()
    expect(player.isPlaying()).toBe(false)
    expect(renderer.handles.some(handle => handle.cancel > 0)).toBe(true)
    clock.advanceTo(plan.duration + 1)
    expect(renderer.executed.length).toBe(executedBefore)
    expect(renderer.finalCalls).toBe(0)
    expect(completions).toHaveLength(0)
  })

  it('applies terminal overlay state only when presentation completes', () => {
    const { plan, clock, renderer, player, completions } = setup('terminal')
    player.play(plan)
    expect(plan.duration).toBeGreaterThan(0)
    clock.advanceTo(plan.duration - 1e-6)
    expect(renderer.state().hud.status).toBe('playing')
    expect(renderer.finalCalls).toBe(0)
    expect(completions).toHaveLength(0)
    clock.advanceTo(plan.duration)
    expect(renderer.state().hud.status).toBe('lost')
    expect(renderer.finalCalls).toBe(1)
    expect(completions).toHaveLength(1)
  })

  it.each(names)('keeps the logical outcome for zero and scaled timing on %s', name => {
    for (const timing of [zeroTiming(), scaledTiming(0.5), scaledTiming(2)]) {
      const { recording, plan, clock, renderer, player } = setup(name, timing)
      const generation = player.play(plan)
      clock.advanceTo(plan.duration)
      expect(renderer.finalCalls).toBe(1)
      expect(renderer.state()).toEqual(canonical(recording.final))
      expect(renderer.executed.length).toBe(plan.operations.length)
      expect(player.currentGeneration()).toBe(generation)
    }
  })

  it('zero duration plan executes operations before applying final state once', () => {
    const { recording, plan, clock, renderer, player } = setup('wrapped12345', zeroTiming())
    expect(plan.duration).toBe(0)
    player.play(plan)
    clock.advanceTo(0)
    expect(renderer.finalCalls).toBe(1)
    expect(renderer.executed.length).toBe(plan.operations.length)
    expect(renderer.state()).toEqual(canonical(recording.final))
  })
})
