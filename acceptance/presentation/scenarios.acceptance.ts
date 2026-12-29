import { describe, expect, it } from 'vitest'

import type { PlanOperation, PresentationPlan } from '../../src/presentation/plan'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { resolveFixture } from './fixtures'
import { end,findOperation } from './oracle'
import { adapter } from './repository-adapter'

const timing = PRESENTATION_TIMING

function build(name: Parameters<typeof resolveFixture>[0]): Readonly<{ recording: ReturnType<typeof resolveFixture>; plan: PresentationPlan }> {
  const recording = resolveFixture(name)
  return { recording, plan: adapter.plan(recording, timing) }
}

function clears(plan: PresentationPlan): readonly Extract<PlanOperation, { kind: 'clear' }>[] {
  return plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'clear' }> => operation.kind === 'clear')
}

function moves(plan: PresentationPlan): readonly Extract<PlanOperation, { kind: 'move' }>[] {
  return plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'move' }> => operation.kind === 'move')
}

describe.each(['horizontal', 'vertical'] as const)('%s stripe local gravity', name => {
  it('releases early cleared cells before distant stripe cells finish', () => {
    const { recording, plan } = build(name)
    const special = recording.events.find(event => event.kind === 'special' && event.special === name)
    expect(special).toBeDefined()
    if (!special) return
    const damage = recording.events.find(event => event.kind === 'damage' && event.cause?.special === name)
    expect(damage).toBeDefined()
    if (!damage) return
    const specialOp = findOperation(plan, special.id)
    const stripeClears = clears(plan).filter(operation => damage.kind === 'damage' && damage.cells.includes(operation.cell))
    expect(stripeClears.length).toBeGreaterThan(1)
    const latest = stripeClears.reduce((first, second) => end(first) >= end(second) ? first : second)
    const earlyMove = moves(plan).find(operation => {
      if (operation.reason !== 'transport') return false
      const clear = stripeClears.find(candidate => candidate.cell === operation.to)
      return !!clear && operation.start >= end(clear) - 1e-8 && operation.start < latest.start - 1e-8
    })
    expect(earlyMove, 'a near cleared cell starts falling before the far clear begins').toBeDefined()
    expect(earlyMove!.start).toBeLessThan(end(latest) - 1e-8)
    expect(specialOp.start).toBeLessThanOrEqual(earlyMove!.start + 1e-8)
    const lateMove = moves(plan).find(operation => operation.reason === 'transport' && operation.to === latest.cell)
    expect(lateMove).toBeDefined()
    expect(lateMove!.start + 1e-8).toBeGreaterThanOrEqual(end(latest))
  })
})

describe('Color Bomb + striped conversion', () => {
  it('converts at swap end, beams, then activates converted stripes in staggered order', () => {
    const { recording, plan } = build('bombStripe')
    const swap = recording.events.find(event => event.kind === 'swap')
    expect(swap).toBeDefined()
    if (!swap) return
    const swapOp = findOperation(plan, swap.id)
    const bomb = recording.events.find(event => event.kind === 'special' && event.special === 'bomb')
    expect(bomb).toBeDefined()
    if (!bomb) return
    const bombOp = findOperation(plan, bomb.id)
    const conversions = recording.events.filter(event => event.kind === 'conversion' && event.cause?.special === 'bomb')
    expect(conversions.length).toBeGreaterThan(2)
    for (const conversion of conversions) {
      const operation = findOperation(plan, conversion.id)
      expect(operation.kind).toBe('conversion')
      expect(operation.start).toBeCloseTo(end(swapOp), 6)
      expect(operation.milestones.appearance).toBe(0)
      expect(operation.milestones.feedback).toBeGreaterThan(0)
      expect(operation.start + operation.milestones.feedback! + 1e-8).toBeGreaterThanOrEqual(end(swapOp) + timing.bombConversionHoldSeconds + timing.bombAnticipationSeconds)
    }
    const activations = recording.events
      .filter(event => event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical') && event.cause?.special === 'bomb')
      .map(event => findOperation(plan, event.id))
    expect(activations.length).toBeGreaterThan(2)
    const uniqueStarts = [...new Set(activations.map(operation => Number(operation.start.toFixed(6))))].sort((first, second) => first - second)
    expect(uniqueStarts.length).toBeGreaterThan(1)
    const beamEnd = end(swapOp) + timing.bombConversionHoldSeconds + timing.bombAnticipationSeconds + timing.bombBeamSeconds
    expect(uniqueStarts[0]! + 1e-8).toBeGreaterThanOrEqual(end(swapOp) + timing.bombFirstActivationSeconds)
    expect(uniqueStarts[0]! + 1e-8).toBeGreaterThanOrEqual(beamEnd)
    expect(uniqueStarts[1]! - uniqueStarts[0]!).toBeCloseTo(timing.convertedActivationStaggerSeconds, 5)
    for (const operation of activations) {
      expect(operation.start).toBeGreaterThanOrEqual(bombOp.start)
      expect(end(operation)).toBeLessThanOrEqual(plan.duration + 1e-8)
    }
  })

  it('keeps simultaneous independent matches causally unrelated', () => {
    const { recording, plan } = build('independent')
    const matchDamages = recording.events.filter(event => event.kind === 'damage' && !event.cause)
    expect(matchDamages.length).toBeGreaterThanOrEqual(2)
    const swap = recording.events.find(event => event.kind === 'swap')
    expect(swap).toBeDefined()
    if (!swap) return
    const swapEnd = end(findOperation(plan, swap.id))
    const damageOps = matchDamages.map(event => findOperation(plan, event.id))
    for (const operation of damageOps) {
      expect(operation.start).toBeCloseTo(swapEnd, 6)
      for (const dependency of operation.dependencies) expect(dependency.operationId.startsWith('op-e')).toBe(true)
    }
    const uniqueDamageIds = new Set(damageOps.map(operation => operation.id))
    for (const operation of damageOps) {
      for (const dependency of operation.dependencies) expect(uniqueDamageIds.has(dependency.operationId)).toBe(false)
    }
  })
})

describe('wrapped behavior', () => {
  const settledSecondBlast = (name: 'wrapped12345' | 'wrapped2' | 'wrapped3') => {
    const { recording, plan } = build(name)
    const first = recording.events.find(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'first')
    const second = recording.events.find(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')
    const creation = recording.events.find(event => event.kind === 'creation')
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    expect(creation).toBeDefined()
    if (!first || !second || !creation) throw new Error('Expected wrapped events')
    const firstOp = findOperation(plan, first.id)
    const secondOp = findOperation(plan, second.id)
    const creationOp = findOperation(plan, creation.id)
    const tempId = second.kind === 'special' && second.special === 'wrapped' ? second.sourceOccupantId : undefined
    expect(tempId).toBeDefined()
    const tempMoves = moves(plan).filter(operation => operation.occupantId === tempId)
    expect(tempMoves.length).toBeGreaterThan(0)
    const settled = tempMoves.reduce((latest, operation) => end(operation) > end(latest) ? operation : latest)
    expect(secondOp.start + 1e-8).toBeGreaterThanOrEqual(end(settled))
    expect(secondOp.start + 1e-8).toBeGreaterThanOrEqual(firstOp.start + timing.wrappedInterBlastAnticipationSeconds)
    expect(secondOp.start).toBeGreaterThanOrEqual(creationOp.start)
    return { recording, plan, secondOp, creationOp }
  }

  it('falls with the temporary wrapped before the second blast and activates the created stripe', () => {
    const { recording, plan, secondOp, creationOp } = settledSecondBlast('wrapped12345')
    const activation = recording.events.find(event => event.kind === 'special' && event.special === 'vertical')
    expect(activation).toBeDefined()
    if (!activation) return
    const activationOp = findOperation(plan, activation.id)
    expect(activationOp.start + 1e-8).toBeGreaterThanOrEqual(secondOp.start + timing.wrappedSecondBlastImpactSeconds)
    expect(activationOp.start + 1e-8).toBeGreaterThanOrEqual(end(creationOp))
    expect(activation).toMatchObject({ anchor: 42 })
  })

  it('does not activate the created stripe when the settled position does not form a match', () => {
    const { recording, plan } = settledSecondBlast('wrapped2')
    expect(recording.events.some(event => event.kind === 'special' && event.special === 'vertical')).toBe(false)
    expect(plan.operations.some(operation => operation.kind === 'effect' && operation.event.kind === 'special' && operation.event.special === 'vertical')).toBe(false)
    const creation = recording.events.find(event => event.kind === 'creation')
    expect(creation).toMatchObject({ special: 'vertical', anchor: 33 })
  })

  it('activates the created stripe at the settled anchor when seed 3 produces a match', () => {
    const { recording, plan, secondOp, creationOp } = settledSecondBlast('wrapped3')
    const activation = recording.events.find(event => event.kind === 'special' && event.special === 'vertical')
    expect(activation).toBeDefined()
    if (!activation) return
    const activationOp = findOperation(plan, activation.id)
    expect(activationOp.start + 1e-8).toBeGreaterThanOrEqual(secondOp.start + timing.wrappedSecondBlastImpactSeconds)
    expect(activationOp.start + 1e-8).toBeGreaterThanOrEqual(end(creationOp))
    expect(activation).toMatchObject({ anchor: 44 })
  })
})

describe('fish and boosters', () => {
  it('flies, impacts locally, and does not block unrelated column gravity', () => {
    const { recording, plan } = build('fish')
    const fish = recording.events.find(event => event.kind === 'special' && event.special === 'fish')
    expect(fish).toBeDefined()
    if (!fish || fish.kind !== 'special' || fish.special !== 'fish') return
    expect(fish.target).toBeDefined()
    const fishOp = findOperation(plan, fish.id)
    const targetClear = clears(plan).find(operation => operation.cell === fish.target)
    expect(targetClear).toBeDefined()
    expect(targetClear!.start + 1e-8).toBeGreaterThanOrEqual(fishOp.start + timing.fishTravelSeconds)
    const independentClear = clears(plan).find(operation => operation.cell !== fish.target)
    expect(independentClear).toBeDefined()
    const independentFall = moves(plan).find(operation => operation.reason === 'transport' && operation.to !== fish.target && operation.start >= end(independentClear!) - 1e-8)
    expect(independentFall).toBeDefined()
    expect(independentFall!.start).toBeLessThan(targetClear!.start)
  })

  it('orders hammer anticipation, impact, local clear, spawn and reshuffle', () => {
    const { recording, plan } = build('hammer')
    const activate = recording.events.find(event => event.kind === 'booster' && event.booster === 'hammer' && event.phase === 'activate')
    const impact = recording.events.find(event => event.kind === 'booster' && event.booster === 'hammer' && event.phase === 'impact')
    const complete = recording.events.find(event => event.kind === 'booster' && event.booster === 'hammer' && event.phase === 'complete')
    expect(activate && impact && complete).toBeTruthy()
    if (!activate || !impact || !complete) return
    const activateOp = findOperation(plan, activate.id)
    const impactOp = findOperation(plan, impact.id)
    const completeOp = findOperation(plan, complete.id)
    expect(impactOp.start).toBeCloseTo(activateOp.start + timing.hammerAnticipationSeconds, 6)
    expect(completeOp.start).toBeCloseTo(impactOp.start + timing.hammerRecoverySeconds, 6)
    const clear = clears(plan).find(operation => operation.cell === 0)
    expect(clear).toBeDefined()
    expect(clear!.start).toBeCloseTo(impactOp.start + timing.hammerRemovalDelaySeconds, 6)
    const spawn = plan.operations.find(operation => operation.kind === 'spawn' && operation.event.cell === 0)
    expect(spawn).toBeDefined()
    expect(spawn!.start + 1e-8).toBeGreaterThanOrEqual(end(clear!))
    const shuffleMove = moves(plan).find(operation => operation.reason === 'shuffle')
    expect(shuffleMove).toBeDefined()
    expect(shuffleMove!.start + 1e-8).toBeGreaterThanOrEqual(end(completeOp))
    expect(shuffleMove!.start + 1e-8).toBeGreaterThanOrEqual(end(spawn!))
  })

  it('coordinates booster shuffle activation, permutation and completion', () => {
    const { recording, plan } = build('shuffle')
    const activate = recording.events.find(event => event.kind === 'booster' && event.booster === 'shuffle' && event.phase === 'activate')
    const complete = recording.events.find(event => event.kind === 'booster' && event.booster === 'shuffle' && event.phase === 'complete')
    expect(activate && complete).toBeTruthy()
    if (!activate || !complete) return
    const activateOp = findOperation(plan, activate.id)
    const completeOp = findOperation(plan, complete.id)
    const shuffleMoves = moves(plan).filter(operation => operation.reason === 'shuffle')
    expect(shuffleMoves.length).toBeGreaterThan(0)
    for (const move of shuffleMoves) {
      expect(move.start).toBeCloseTo(activateOp.start, 6)
      expect(move.duration).toBeCloseTo(timing.reshuffleSeconds, 6)
    }
    expect(completeOp.start).toBeCloseTo(activateOp.start + timing.reshuffleSeconds, 6)
  })

  it('shows extra moves HUD update without altering occupancy', () => {
    const { recording, plan } = build('extraMoves')
    expect(recording.final.hud.moves).toBe(recording.initial.hud.moves + 3)
    const hud = plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'hud' }> => operation.kind === 'hud')
    expect(hud.length).toBeGreaterThan(0)
    expect(hud.some(operation => operation.event.moves === recording.final.hud.moves)).toBe(true)
    expect(moves(plan).length).toBe(0)
    expect(clears(plan).length).toBe(0)
    expect(plan.operations.some(operation => operation.kind === 'effect' && operation.event.kind === 'booster' && operation.event.booster === 'extraMoves')).toBe(true)
  })

  it('records terminal loss in the plan while retaining final state for completion', () => {
    const { recording, plan } = build('terminal')
    expect(recording.final.hud.status).toBe('lost')
    expect(recording.final.hud.moves).toBe(0)
    const hud = plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'hud' }> => operation.kind === 'hud')
    expect(hud.some(operation => operation.event.status === 'lost')).toBe(true)
    const lastStructural = plan.operations
      .filter(operation => operation.kind !== 'hud' && operation.kind !== 'effect')
      .reduce((latest, operation) => end(operation) > end(latest) ? operation : latest)
    expect(plan.duration).toBeGreaterThanOrEqual(end(lastStructural))
  })
})
