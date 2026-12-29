import { describe, expect, it } from 'vitest'

import { resolveSwapTurn, type TurnRecording } from '../../src/domain/recording'
import { buildPresentationPlan, type PlanOperation, type PresentationPlan } from '../../src/presentation/plan'
import { PresentationPlayer } from '../../src/presentation/player'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { boardLayout, createFixture, type Fixture } from './fixtures'
import { commandBetween, endOf, ManualClock, operationFor,TestRenderer } from './presentation-helpers'

const timing = PRESENTATION_TIMING

function swapPlan(fixture: Fixture, from: readonly [number, number], to: readonly [number, number]): Readonly<{ recording: TurnRecording; plan: PresentationPlan }> {
  const { recording } = resolveSwapTurn(fixture.game, commandBetween(fixture, from, to))
  return { recording, plan: buildPresentationPlan(recording, timing) }
}

function horizontalFixture(moves = 20): Fixture {
  return createFixture({
    layout: boardLayout({ '3,1': 'P', '3,2': 'P:h', '3,3': 'G', '2,3': 'P' }),
    seed: 11,
    level: { moves },
  })
}

function bombStripeFixture(): Fixture {
  return createFixture({ layout: boardLayout({ '0,0': 'P:b', '0,1': 'P:h', '3,3': 'P' }), seed: 17 })
}

const FLASH_A_ROWS = [
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
  'BGBPRYBGO',
  'OBRBBGOPR',
  'RYBGOPRYB',
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
]
const FLASH_B_ROWS = [
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
  'BGOBRYBGO',
  'OBBRBGOPR',
  'RYBGOPRYB',
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
]

function flashFixture(rows: readonly string[], wrapped: readonly (readonly [number, number])[], seed: number, overrides: Readonly<Record<string, string>> = {}): Fixture {
  const wrappedSet = new Set(wrapped.map(([x, y]) => `${x},${y}`))
  const layout = rows.slice(0, 8).map((row, y) =>
    [...row.slice(0, 8)].map((char, x) => `${overrides[`${x},${y}`] ?? char}${wrappedSet.has(`${x},${y}`) ? ':w' : ''}`).join(' '),
  )
  return createFixture({ layout, seed })
}

describe('presentation plan sequencing from turn recordings', () => {
  it('lets horizontal stripe gravity resume locally before distant cells finish clearing', () => {
    const { recording, plan } = swapPlan(horizontalFixture(), [3, 3], [3, 2])
    const stripe = recording.events.find(event => event.kind === 'special' && event.special === 'horizontal')
    const damage = recording.events.find(event => event.kind === 'damage' && event.cause?.special === 'horizontal')
    expect(stripe).toBeDefined()
    expect(damage).toBeDefined()
    if (!stripe || !damage || damage.kind !== 'damage') return
    const clears = plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'clear' }> => operation.kind === 'clear' && damage.cells.includes(operation.cell))
    expect(clears.length).toBeGreaterThan(1)
    const late = clears.reduce((first, second) => endOf(first) >= endOf(second) ? first : second)
    const earlyMove = plan.operations.find((operation): operation is Extract<PlanOperation, { kind: 'move' }> => {
      if (operation.kind !== 'move' || operation.reason !== 'transport') return false
      const clear = clears.find(candidate => candidate.cell === operation.to)
      return !!clear && operation.start >= endOf(clear) - 1e-8 && operation.start < late.start - 1e-8
    })
    expect(earlyMove).toBeDefined()
    expect(earlyMove!.start).toBeLessThan(endOf(late) - 1e-8)
    expect(operationFor(plan, stripe.id).start).toBeLessThanOrEqual(earlyMove!.start + 1e-8)
  })

  it('schedules Color Bomb conversion feedback, beam activation and stagger in order', () => {
    const fixture = bombStripeFixture()
    const { recording, plan } = swapPlan(fixture, [0, 0], [1, 0])
    const swap = recording.events.find(event => event.kind === 'swap')
    const bomb = recording.events.find(event => event.kind === 'special' && event.special === 'bomb')
    expect(swap && bomb).toBeTruthy()
    if (!swap || !bomb) return
    const swapEnd = endOf(operationFor(plan, swap.id))
    const bombOp = operationFor(plan, bomb.id)
    const conversions = recording.events.filter(event => event.kind === 'conversion' && event.cause?.special === 'bomb')
    expect(conversions.length).toBeGreaterThan(2)
    for (const conversion of conversions) {
      const operation = operationFor(plan, conversion.id)
      expect(operation.kind).toBe('conversion')
      expect(operation.start).toBeCloseTo(swapEnd, 6)
      expect(operation.milestones.appearance).toBe(0)
      expect(operation.milestones.feedback).toBeGreaterThan(0)
      expect(operation.start + operation.milestones.feedback! + 1e-8).toBeGreaterThanOrEqual(swapEnd + timing.bombConversionHoldSeconds + timing.bombAnticipationSeconds)
    }
    const activations = recording.events
      .filter(event => event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical') && event.cause?.special === 'bomb')
      .map(event => operationFor(plan, event.id))
      .sort((first, second) => first.start - second.start)
    expect(activations.length).toBeGreaterThan(2)
    expect(activations[0]!.start + 1e-8).toBeGreaterThanOrEqual(swapEnd + timing.bombFirstActivationSeconds)
    expect(activations[0]!.start + 1e-8).toBeGreaterThanOrEqual(bombOp.start + timing.bombAnticipationSeconds + timing.bombBeamSeconds)
    expect(activations[1]!.start - activations[0]!.start).toBeCloseTo(timing.convertedActivationStaggerSeconds, 5)
  })

  it('uses temporary wrapped settlement and suppresses non-matching created stripe activation', () => {
    const activating = swapPlan(flashFixture(FLASH_A_ROWS, [[3, 4]], 12345), [2, 3], [2, 4])
    const second = activating.recording.events.find(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')
    const activation = activating.recording.events.find(event => event.kind === 'special' && event.special === 'vertical')
    const creation = activating.recording.events.find(event => event.kind === 'creation')
    expect(second && activation && creation).toBeTruthy()
    if (!second || !activation || !creation || second.kind !== 'special' || second.special !== 'wrapped') return
    const tempId = second.sourceOccupantId
    const tempMoves = activating.plan.operations.filter(operation => operation.kind === 'move' && operation.occupantId === tempId)
    expect(tempMoves.length).toBeGreaterThan(0)
    const settled = tempMoves.reduce((latest, operation) => endOf(operation) > endOf(latest) ? operation : latest)
    const secondOp = operationFor(activating.plan, second.id)
    const activationOp = operationFor(activating.plan, activation.id)
    expect(secondOp.start + 1e-8).toBeGreaterThanOrEqual(endOf(settled))
    expect(activationOp.start + 1e-8).toBeGreaterThanOrEqual(secondOp.start + timing.wrappedSecondBlastImpactSeconds)
    expect(activationOp.start + 1e-8).toBeGreaterThanOrEqual(endOf(operationFor(activating.plan, creation.id)))

    const silent = swapPlan(flashFixture(FLASH_B_ROWS, [[3, 3]], 2), [3, 3], [3, 4])
    expect(silent.recording.events.some(event => event.kind === 'special' && event.special === 'vertical')).toBe(false)
    expect(silent.plan.operations.some(operation => operation.kind === 'effect' && operation.event.kind === 'special' && operation.event.special === 'vertical')).toBe(false)
  })

  it('keeps terminal status in the HUD until the final plan moment', () => {
    const { recording, plan } = swapPlan(horizontalFixture(1), [3, 3], [3, 2])
    expect(recording.final.hud.status).toBe('lost')
    const statusEvents = plan.operations.filter((operation): operation is Extract<PlanOperation, { kind: 'hud' }> => operation.kind === 'hud')
    expect(statusEvents.some(operation => operation.event.status === 'lost')).toBe(true)
    expect(Math.max(...statusEvents.map(operation => operation.start))).toBeGreaterThan(0)
  })
})

describe('PresentationPlayer', () => {
  it('executes every operation in plan order and applies the final state once', () => {
    const { plan } = swapPlan(horizontalFixture(), [3, 3], [3, 2])
    const clock = new ManualClock()
    const renderer = new TestRenderer(plan.initial)
    const completions: number[] = []
    const player = new PresentationPlayer(renderer, { clock, onComplete: generation => completions.push(generation) })
    const generation = player.play(plan)
    clock.advanceTo(plan.duration - 1e-6)
    expect(renderer.finalCalls).toBe(0)
    expect(completions).toEqual([])
    clock.advanceTo(plan.duration)
    expect(renderer.finalCalls).toBe(1)
    expect(renderer.executed.length).toBe(plan.operations.length)
    expect(new Set(renderer.executed)).toEqual(new Set(plan.operations.map(operation => operation.id)))
    expect(renderer.cues).toEqual(plan.cues.map(cue => cue.sound))
    expect(renderer.state()).toEqual(plan.final)
    expect(completions).toEqual([generation])
    clock.advanceTo(plan.duration + 5)
    expect(renderer.finalCalls).toBe(1)
    expect(completions).toEqual([generation])
  })

  it('pauses, resumes, cancels and ignores obsolete generation callbacks', () => {
    const firstPlan = swapPlan(horizontalFixture(), [3, 3], [3, 2]).plan
    const clock = new ManualClock()
    const renderer = new TestRenderer(firstPlan.initial)
    const completions: number[] = []
    const player = new PresentationPlayer(renderer, { clock, onComplete: generation => completions.push(generation) })
    const firstGeneration = player.play(firstPlan)
    clock.advanceTo(firstPlan.duration * 0.3)
    const executedBeforePause = renderer.executed.length
    player.pause()
    clock.advanceTo(firstPlan.duration + 1)
    expect(renderer.executed.length).toBe(executedBeforePause)
    expect(renderer.finalCalls).toBe(0)
    player.resume()
    clock.advanceTo(firstPlan.duration + 1)
    expect(renderer.finalCalls).toBe(1)
    expect(completions).toEqual([firstGeneration])

    const secondPlan = swapPlan(flashFixture(FLASH_A_ROWS, [[3, 4]], 12345), [2, 3], [2, 4]).plan
    const thirdPlan = swapPlan(flashFixture(FLASH_B_ROWS, [[3, 3]], 2), [3, 3], [3, 4]).plan
    const firstOfRun = player.play(secondPlan)
    clock.advanceTo(clock.now + secondPlan.duration * 0.2)
    const oldTasks = clock.tasks.map(task => ({ ...task }))
    const executedBeforeReplace = renderer.executed.length
    const replacementGeneration = player.replace(thirdPlan)
    expect(replacementGeneration).toBeGreaterThan(firstOfRun)
    const afterReplace = renderer.executed.length
    for (const task of oldTasks) task.callback()
    expect(renderer.executed.length).toBe(afterReplace)
    clock.advanceTo(clock.now + thirdPlan.duration + 1)
    expect(renderer.state()).toEqual(thirdPlan.final)
    expect(completions.at(-1)).toBe(replacementGeneration)
    expect(renderer.executed.length).toBeGreaterThan(executedBeforeReplace)
  })
})
