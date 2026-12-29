import { describe, expect, it } from 'vitest'

import type { BoosterInventory } from '../../src/domain/boosters'
import { resolveBoosterTurn } from '../../src/domain/recording'
import { buildPresentationPlan } from '../../src/presentation/plan'
import { PresentationPlayer } from '../../src/presentation/player'
import { PRESENTATION_TIMING } from '../../src/presentation/timing'
import { boardLayout, createFixture } from './fixtures'
import { endOf, ManualClock, operationFor,TestRenderer } from './presentation-helpers'

const timing = PRESENTATION_TIMING
const inventory: BoosterInventory = { hammer: 1, shuffle: 1, extraMoves: 1 }

describe('booster presentation plans', () => {
  it('orders hammer anticipation, impact, clear, spawn and following reshuffle', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 23 })
    const target = { index: fixture.index(0, 0), id: fixture.idAt(0, 0) }
    const result = resolveBoosterTurn(fixture.game, { booster: 'hammer', target }, inventory)
    expect(result.accepted).toBe(true)
    if (!result.accepted) return
    const plan = buildPresentationPlan(result.recording, timing)
    const activate = result.recording.events.find(event => event.kind === 'booster' && event.booster === 'hammer' && event.phase === 'activate')
    const impact = result.recording.events.find(event => event.kind === 'booster' && event.booster === 'hammer' && event.phase === 'impact')
    const complete = result.recording.events.find(event => event.kind === 'booster' && event.booster === 'hammer' && event.phase === 'complete')
    expect(activate && impact && complete).toBeTruthy()
    if (!activate || !impact || !complete) return
    const activateOp = operationFor(plan, activate.id)
    const impactOp = operationFor(plan, impact.id)
    const completeOp = operationFor(plan, complete.id)
    expect(impactOp.start).toBeCloseTo(activateOp.start + timing.hammerAnticipationSeconds, 6)
    expect(completeOp.start).toBeCloseTo(impactOp.start + timing.hammerRecoverySeconds, 6)
    const clear = plan.operations.find(operation => operation.kind === 'clear' && operation.event.cell === 0)
    expect(clear).toBeDefined()
    expect(clear!.start).toBeCloseTo(impactOp.start + timing.hammerRemovalDelaySeconds, 6)
    const spawn = plan.operations.find(operation => operation.kind === 'spawn' && operation.event.cell === 0)
    expect(spawn).toBeDefined()
    expect(spawn!.start + 1e-8).toBeGreaterThanOrEqual(endOf(clear!))
    const shuffleMove = plan.operations.find(operation => operation.kind === 'move' && operation.reason === 'shuffle')
    expect(shuffleMove).toBeDefined()
    expect(shuffleMove!.start + 1e-8).toBeGreaterThanOrEqual(endOf(completeOp))

    const clock = new ManualClock()
    const renderer = new TestRenderer(plan.initial)
    const player = new PresentationPlayer(renderer, { clock })
    player.play(plan)
    clock.advanceTo(plan.duration)
    expect(renderer.finalCalls).toBe(1)
    expect(renderer.state()).toEqual(plan.final)
    expect(result.recording.final.hud.score).toBeGreaterThan(result.recording.initial.hud.score)
  })

  it('coordinates shuffle activation, structural permutation and completion', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 29 })
    const result = resolveBoosterTurn(fixture.game, { booster: 'shuffle' }, inventory)
    expect(result.accepted).toBe(true)
    if (!result.accepted) return
    const plan = buildPresentationPlan(result.recording, timing)
    const activate = result.recording.events.find(event => event.kind === 'booster' && event.booster === 'shuffle' && event.phase === 'activate')
    const complete = result.recording.events.find(event => event.kind === 'booster' && event.booster === 'shuffle' && event.phase === 'complete')
    expect(activate && complete).toBeTruthy()
    if (!activate || !complete) return
    const activateOp = operationFor(plan, activate.id)
    const completeOp = operationFor(plan, complete.id)
    const shuffleMoves = plan.operations.filter(operation => operation.kind === 'move' && operation.reason === 'shuffle')
    expect(shuffleMoves.length).toBeGreaterThan(0)
    for (const move of shuffleMoves) {
      expect(move.start).toBeCloseTo(activateOp.start, 6)
      expect(move.duration).toBeCloseTo(timing.reshuffleSeconds, 6)
    }
    expect(completeOp.start).toBeCloseTo(activateOp.start + timing.reshuffleSeconds, 6)
    expect(plan.final).toEqual(result.recording.final)
    const clock = new ManualClock()
    const renderer = new TestRenderer(plan.initial)
    const player = new PresentationPlayer(renderer, { clock })
    player.play(plan)
    clock.advanceTo(plan.duration)
    expect(renderer.state()).toEqual(plan.final)
  })

  it('adds three moves through the HUD payload without board activity', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 31 })
    const result = resolveBoosterTurn(fixture.game, { booster: 'extraMoves' }, inventory)
    expect(result.accepted).toBe(true)
    if (!result.accepted) return
    expect(result.recording.final.hud.moves).toBe(result.recording.initial.hud.moves + 3)
    const plan = buildPresentationPlan(result.recording, timing)
    expect(plan.operations.some(operation => operation.kind === 'hud' && operation.event.moves === result.recording.final.hud.moves)).toBe(true)
    expect(plan.operations.some(operation => operation.kind === 'effect' && operation.event.kind === 'booster' && operation.event.booster === 'extraMoves')).toBe(true)
    expect(plan.operations.some(operation => operation.kind === 'move' || operation.kind === 'clear')).toBe(false)
    expect(plan.duration).toBeGreaterThan(0)
  })

  it('rejects boosters without inventory without creating a plan input', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 37 })
    const empty: BoosterInventory = { hammer: 0, shuffle: 0, extraMoves: 0 }
    const result = resolveBoosterTurn(fixture.game, { booster: 'shuffle' }, empty)
    expect(result.accepted).toBe(false)
    if (result.accepted) return
    expect(result.reason).toBe('no-inventory')
    expect(result.game).toEqual(fixture.game)
  })
})
