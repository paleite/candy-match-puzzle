import { describe, expect, it } from 'vitest'

import type { TurnRecording } from '../../src/domain/recording'
import type { PlanOperation, PresentationPlan } from '../../src/presentation/plan'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { resolveFixture } from './fixtures'
import { canonical, end, reconstruct, validate } from './oracle'
import { adapter } from './repository-adapter'

function clonePlan(name: Parameters<typeof resolveFixture>[0]): Readonly<{ recording: TurnRecording; plan: PresentationPlan }> {
  const recording = resolveFixture(name)
  const plan: PresentationPlan = structuredClone(adapter.plan(recording, PRESENTATION_TIMING))
  return { recording, plan }
}

function clears(plan: PresentationPlan): readonly Extract<PlanOperation, { kind: 'clear' }>[] {
  return plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'clear' }> => operation.kind === 'clear')
}

function moves(plan: PresentationPlan): readonly Extract<PlanOperation, { kind: 'move' }>[] {
  return plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'move' }> => operation.kind === 'move')
}

describe('negative controls reject deliberate architectural mutations', () => {
  it('rejects dropped movement in the recording', () => {
    const recording = resolveFixture('horizontal')
    const mutated: TurnRecording = {
      ...recording,
      events: recording.events.filter(event => !(event.kind === 'move' && event.reason === 'transport')),
    }
    expect(reconstruct(mutated)).not.toEqual(canonical(recording.final))
    expect(() => validate(mutated, adapter.plan(recording, PRESENTATION_TIMING))).toThrow()
  })

  it('rejects unknown causal references', () => {
    const recording = resolveFixture('horizontal')
    const mutated: TurnRecording = {
      ...recording,
      events: recording.events.map((event, index) => index === recording.events.length - 1 ? { ...event, causes: ['missing'] } : event),
    }
    expect(() => reconstruct(mutated)).toThrow()
  })

  it('rejects a plan with a dropped clear operation', () => {
    const { recording, plan } = clonePlan('horizontal')
    const clear = clears(plan)[0]
    expect(clear).toBeDefined()
    if (!clear) return
    const mutated: PresentationPlan = { ...plan, operations: plan.operations.filter(operation => operation.id !== clear.id) }
    expect(() => validate(recording, mutated)).toThrow()
  })

  it('rejects overlapping position tracks for one occupant', () => {
    const { recording, plan } = clonePlan('wrapped2')
    const byOccupant = new Map<number, Extract<PlanOperation, { kind: 'move' }>[]>()
    for (const move of moves(plan)) {
      const list = byOccupant.get(move.occupantId) ?? []
      list.push(move)
      byOccupant.set(move.occupantId, list)
    }
    const pair = [...byOccupant.values()].find(list => list.length >= 2)
    expect(pair).toBeDefined()
    if (!pair) return
    const [first, second] = pair
    const index = plan.operations.findIndex(operation => operation.id === second!.id)
    const overlapping = { ...second!, start: first!.start, dependencies: [] as const }
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map((operation, operationIndex) => operationIndex === index ? overlapping : operation),
    }
    expect(() => validate(recording, mutated)).toThrow(/overlapping tracks/)
  })

  it('rejects premature created-special activation', () => {
    const { recording, plan } = clonePlan('wrapped12345')
    const activation = plan.operations.find(operation => operation.kind === 'effect' && operation.event.kind === 'special' && operation.event.special === 'vertical')
    const second = plan.operations.find(operation => operation.kind === 'effect' && operation.event.kind === 'special' && operation.event.special === 'wrapped' && operation.event.phase === 'second')
    expect(activation && second).toBeTruthy()
    if (!activation || !second) return
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.id === activation.id ? { ...operation, start: Math.max(0, second.start) } : operation),
    }
    expect(() => validate(recording, mutated)).toThrow()
  })

  it('rejects a wrong wrapped second-blast anchor', () => {
    const recording = resolveFixture('wrapped12345')
    const mutated: TurnRecording = {
      ...recording,
      events: recording.events.map(event => {
        if (event.kind !== 'special' || event.special !== 'wrapped' || event.phase !== 'second') return event
        return { ...event, anchor: event.anchor === 43 ? 44 : 43 }
      }),
    }
    expect(() => validate(mutated, adapter.plan(recording, PRESENTATION_TIMING))).toThrow()
  })

  it('rejects gravity entering an occupied destination before its clear releases', () => {
    const { recording, plan } = clonePlan('horizontal')
    const clearCells = new Set(clears(plan).map(operation => operation.cell))
    const initialIds = new Set(recording.initial.occupants.map(occupant => occupant.id))
    const move = moves(plan).find(candidate => candidate.reason === 'transport' && clearCells.has(candidate.to) && initialIds.has(candidate.occupantId))
    expect(move).toBeDefined()
    if (!move) return
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.id === move.id ? { ...operation, start: 0, dependencies: [] } : operation),
    }
    expect(() => validate(recording, mutated)).toThrow(/destination cell/)
  })

  it('detects a deliberate global gravity barrier', () => {
    const { recording, plan } = clonePlan('horizontal')
    const damage = recording.events.find(event => event.kind === 'damage' && event.cause?.special === 'horizontal')
    expect(damage).toBeDefined()
    if (!damage || damage.kind !== 'damage') return
    const stripeClears = clears(plan).filter(operation => damage.cells.includes(operation.cell))
    const latest = stripeClears.reduce((first, second) => end(first) >= end(second) ? first : second)
    const localConcurrency = (candidate: PresentationPlan): boolean => moves(candidate).some(operation => {
      if (operation.reason !== 'transport') return false
      const clear = stripeClears.find(entry => entry.cell === operation.to)
      return !!clear && operation.start >= end(clear) - 1e-8 && operation.start < latest.start - 1e-8
    })
    expect(localConcurrency(plan)).toBe(true)
    const barrierStart = end(latest) + 0.25
    const guarded: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.kind === 'move' && operation.reason === 'transport'
        ? { ...operation, start: Math.max(operation.start, barrierStart) }
        : operation),
    }
    expect(localConcurrency(guarded)).toBe(false)
  })
})
