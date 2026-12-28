import { describe, expect, it } from 'vitest'

import { PRESENTATION_TIMING, type PresentationTiming } from '../../src/presentation/timing'
import { names } from './contract'
import { resolveFixture } from './fixtures'
import { canonical, validate } from './oracle'
import { adapter } from './repository-adapter'

function scaledTiming(factor: number): PresentationTiming {
  const scaled = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) scaled[key] = PRESENTATION_TIMING[key] * factor
  return Object.freeze(scaled)
}

const profiles: readonly Readonly<{ name: string; timing: PresentationTiming }>[] = [
  { name: 'default', timing: PRESENTATION_TIMING },
  { name: 'half', timing: scaledTiming(0.5) },
  { name: 'double', timing: scaledTiming(2) },
  { name: 'zero', timing: scaledTiming(0) },
]

describe('timing profile acceptance', () => {
  it.each(names)('preserves plan structure, ordering and final outcome for %s across timing profiles', name => {
    const recording = resolveFixture(name)
    const plans = profiles.map(profile => {
      expect(profile.timing.domainTickMilliseconds).toBe(PRESENTATION_TIMING.domainTickMilliseconds * (profile.name === 'half' ? 0.5 : profile.name === 'double' ? 2 : profile.name === 'zero' ? 0 : 1))
      const plan = adapter.plan(recording, profile.timing)
      validate(recording, plan)
      expect(canonical(plan.final)).toEqual(canonical(resolveFixture(name).final))
      expect(plan.operations.map(operation => operation.id)).toEqual(adapter.plan(recording, PRESENTATION_TIMING).operations.map(operation => operation.id))
      return { profile, plan }
    })
    for (const { profile, plan } of plans) {
      if (profile.name === 'zero') {
        expect(plan.duration).toBe(0)
        for (const operation of plan.operations) {
          expect(operation.start).toBe(0)
          expect(operation.duration).toBe(0)
        }
        for (const cue of plan.cues) expect(cue.time).toBe(0)
      } else {
        expect(plan.duration).toBeGreaterThanOrEqual(0)
      }
    }
    const defaultPlan = plans[0]!.plan
    const doublePlan = plans[2]!.plan
    expect(doublePlan.duration).toBeCloseTo(defaultPlan.duration * 2, 6)
  })
})
