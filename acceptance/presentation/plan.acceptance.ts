import { describe, expect, it } from 'vitest'

import { PRESENTATION_TIMING, type PresentationTiming } from '../../src/presentation/timing'
import { names } from './contract'
import { resolveFixture } from './fixtures'
import { canonical, validate } from './oracle'
import { adapter } from './repository-adapter'

function scaleTiming(timing: PresentationTiming, factor: number): PresentationTiming {
  const scaled = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(timing) as (keyof PresentationTiming)[]) {
    scaled[key] = timing[key] * factor
  }
  return Object.freeze(scaled)
}

function zeroTiming(timing: PresentationTiming): PresentationTiming {
  return scaleTiming(timing, 0)
}

describe('presentation plan acceptance', () => {
  it.each(names)('plans fixture %s deterministically with complete validated coverage', name => {
    const recording = adapter.resolveFixture(name)
    const plan = adapter.plan(recording, PRESENTATION_TIMING)
    const repeat = adapter.plan(adapter.resolveFixture(name), PRESENTATION_TIMING)
    expect(plan).toEqual(repeat)
    expect(canonical(plan.initial)).toEqual(canonical(recording.initial))
    expect(canonical(plan.final)).toEqual(canonical(recording.final))
    validate(recording, plan)
    expect(plan.operations.length).toBe(recording.events.length)
  })

  it.each(['horizontal', 'bombStripe', 'wrapped12345', 'hammer', 'shuffle'] as const)('preserves final state under timing profiles for %s', name => {
    const recording = adapter.resolveFixture(name)
    for (const timing of [
      PRESENTATION_TIMING,
      scaleTiming(PRESENTATION_TIMING, 0.5),
      scaleTiming(PRESENTATION_TIMING, 2),
      zeroTiming(PRESENTATION_TIMING),
    ]) {
      const plan = adapter.plan(recording, timing)
      validate(recording, plan)
      expect(canonical(plan.final)).toEqual(canonical(resolveFixture(name).final))
    }
  })

  it('has finite non-negative timing for every fixture', () => {
    for (const name of names) {
      const recording = adapter.resolveFixture(name)
      const plan = adapter.plan(recording, PRESENTATION_TIMING)
      expect(Number.isFinite(plan.duration)).toBe(true)
      expect(plan.duration).toBeGreaterThanOrEqual(0)
      for (const operation of plan.operations) {
        expect(Number.isFinite(operation.start)).toBe(true)
        expect(Number.isFinite(operation.duration)).toBe(true)
        expect(operation.start).toBeGreaterThanOrEqual(0)
        expect(operation.duration).toBeGreaterThanOrEqual(0)
        expect(operation.start + operation.duration).toBeLessThanOrEqual(plan.duration + 1e-8)
      }
    }
  })
})
