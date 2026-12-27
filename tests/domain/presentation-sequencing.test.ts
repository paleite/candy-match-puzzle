import { describe, expect, it } from 'vitest'

import { acceptCommand } from '../../src/domain/command-resolution'
import { executeEffects } from '../../src/domain/execute-effects'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { startWave } from '../../src/domain/match-wave'
import type { PresentationEffectEvent, PresentationLog, PresentationPayload } from '../../src/domain/presentation'
import { appendPresentation, emptyPresentationLog } from '../../src/domain/presentation'
import { advanceResolution } from '../../src/domain/resolution'
import { PresentationDriver, type PresentationHost } from '../../src/presentation/driver'
import { PRESENTATION_TIMING, stripeImpactSeconds } from '../../src/presentation/timing'
import { boardLayout, createFixture, type Fixture } from './fixtures'

function wrappedEvents(fixture: Fixture) {
  return fixture.resolution.presentation.events.flatMap(event => event.kind === 'special' && event.special === 'wrapped' ? [event] : [])
}

describe('[reference-conformance] Wrapped Candy two-stage presentation sequence', () => {
  it('keeps occupant identity, settled second anchor and intermediate gravity state', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,0': 'G',
        '0,1': 'G',
        '0,2': 'G:w',
        '1,2': '.',
        '2,2': '.',
      }),
    })
    const occupantId = fixture.idAt(0, 2)
    const first = resolveMatches(fixture.resolution)
    const firstEvent = wrappedEvents({ ...fixture, resolution: first })[0]
    expect(firstEvent).toMatchObject({
      special: 'wrapped',
      phase: 'first',
      anchor: fixture.index(0, 2),
      occupantId,
    })
    expect(firstEvent?.targetCells).toContain(fixture.index(0, 2))

    const afterTransport = advanceResolution(first, 0, gameplayRules)
    expect(afterTransport.game.board[fixture.index(1, 2)]).toMatchObject({ id: occupantId, armed: true })
    expect(wrappedEvents({ ...fixture, resolution: afterTransport })).toHaveLength(1)

    const afterSecondTransport = advanceResolution(afterTransport, 1, gameplayRules)
    expect(afterSecondTransport.game.board[fixture.index(2, 2)]).toMatchObject({ id: occupantId, armed: true })
    expect(wrappedEvents({ ...fixture, resolution: afterSecondTransport })).toHaveLength(1)

    const afterSecondBlast = advanceResolution(afterSecondTransport, 3, gameplayRules)
    const events = wrappedEvents({ ...fixture, resolution: afterSecondBlast })
    expect(events).toHaveLength(2)
    expect(events[1]).toMatchObject({
      special: 'wrapped',
      phase: 'second',
      anchor: fixture.index(2, 2),
      occupantId,
    })
    expect(events[1]?.targetCells).toContain(fixture.index(2, 2))
    expect(afterSecondBlast.game.board.some(occupant => occupant?.id === occupantId)).toBe(false)
  })

  it('emits a first-phase event for a retained Wrapped + Wrapped occupant', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,1': 'P:w', '3,2': 'P:w' }) })
    const first = fixture.idAt(3, 1)
    const second = fixture.idAt(3, 2)
    const accepted = acceptCommand(fixture.resolution, {
      first: { index: fixture.index(3, 1), id: first },
      second: { index: fixture.index(3, 2), id: second },
    })
    const wrapped = accepted.presentation.events.filter(event => event.kind === 'special' && event.special === 'wrapped')
    expect(wrapped).toHaveLength(1)
    expect(wrapped[0]).toMatchObject({ phase: 'first', anchor: fixture.index(3, 2), occupantId: first })
  })

  it('emits Color Bomb conversion events before converted special activation', () => {
    const fixture = createFixture({
      layout: [
        'P P . . . . . .',
        '. . . . . . . .',
        '. . . . . . . .',
        '. . . . . . . .',
        'P:b P:h . . . . . .',
        '. . . . . . . .',
        '. . . . . . . .',
        '. . . . . . . .',
      ],
    })
    const accepted = acceptCommand(fixture.resolution, {
      first: { index: fixture.index(4, 0), id: fixture.idAt(4, 0) },
      second: { index: fixture.index(4, 1), id: fixture.idAt(4, 1) },
    })
    const events = accepted.presentation.events
    const bombIndex = events.findIndex(event => event.kind === 'special' && event.special === 'bomb')
    const conversions = events.filter(event => event.kind === 'conversion')
    expect(bombIndex).toBeGreaterThanOrEqual(0)
    expect(conversions).toHaveLength(2)
    expect(conversions.map(event => `${event.special}:${event.color}`)).toEqual(['horizontal:purple', 'vertical:purple'])
    expect(conversions.every(event => event.cause?.special === 'bomb')).toBe(true)
    const firstConversion = events.findIndex(event => event.kind === 'conversion')
    const firstActivation = events.findIndex(event => event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical'))
    expect(firstConversion).toBeGreaterThan(bombIndex)
    expect(firstActivation).toBeGreaterThan(firstConversion)
  })

  it('staggers converted special conversion and activation in row-major order', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'P', '0,1': 'P', '6,6': 'P' }) })
    const bombAnchor = fixture.index(6, 6)
    const cause = { special: 'bomb' as const, anchor: bombAnchor }
    const first = fixture.index(0, 0)
    const second = fixture.index(0, 1)
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'bomb', anchor: bombAnchor, targetColor: 'purple', targetCells: [first, second] },
      { kind: 'conversion', anchor: first, occupantId: fixture.idAt(0, 0), color: 'purple', special: 'horizontal', cause },
      { kind: 'conversion', anchor: second, occupantId: fixture.idAt(0, 1), color: 'purple', special: 'vertical', cause },
      { kind: 'special', special: 'horizontal', anchor: first, targetCells: [first], cause },
      { kind: 'special', special: 'vertical', anchor: second, targetCells: [second], cause },
    ])
    const delays: number[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (_event, _onComplete, delay = 0) => {
        delays.push(delay)
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    const beamDelay = PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombBeamSeconds
    expect(delays[0]).toBe(0)
    expect(delays[1]).toBeCloseTo(beamDelay)
    expect(delays[2]).toBeCloseTo(beamDelay + PRESENTATION_TIMING.bombConversionStaggerSeconds)
    expect(delays[3]).toBeCloseTo(beamDelay + PRESENTATION_TIMING.bombConversionSeconds)
    expect(delays[4]).toBeCloseTo(beamDelay + PRESENTATION_TIMING.bombConversionSeconds + PRESENTATION_TIMING.convertedActivationStaggerSeconds)
    driver.dispose()
  })

  it('nests Color Bomb conversion delay before converted activation and damage', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'P:b', '0,1': 'P:h', '3,3': 'P' }) })
    const source = { special: 'bomb' as const, anchor: fixture.index(0, 0) }
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'bomb', anchor: fixture.index(0, 0), targetColor: 'purple', targetCells: [fixture.index(3, 3)] },
      { kind: 'conversion', anchor: fixture.index(3, 3), occupantId: fixture.idAt(3, 3), color: 'purple', special: 'horizontal', cause: source },
      { kind: 'special', special: 'horizontal', anchor: fixture.index(3, 3), targetCells: [fixture.index(3, 3)], cause: source },
      { kind: 'damage', cells: [fixture.index(3, 3)], removedIds: [fixture.idAt(3, 3)], cause: source },
    ])
    const shown: number[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (_event, _onComplete, delay = 0) => {
        shown.push(delay)
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    const beamDelay = PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombBeamSeconds
    expect(shown).toEqual([
      0,
      beamDelay,
      beamDelay + PRESENTATION_TIMING.bombConversionSeconds,
      beamDelay + PRESENTATION_TIMING.bombConversionSeconds,
    ])
    driver.dispose()
  })

  it('limits stripe targets at licorice and tags downstream special activation with its cause', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,1': 'P:h',
        '3,2': 'G:w',
        '3,4': 'P:l',
      }),
    })
    const started = startWave(fixture.resolution, 'command')
    const result = executeEffects(fixture.game, [{ cells: [fixture.index(3, 1)] }], started.wave)
    const stripe = result.presentation.find(event => event.kind === 'special' && event.special === 'horizontal')
    const wrapped = result.presentation.find(event => event.kind === 'special' && event.special === 'wrapped')
    expect(stripe).toBeDefined()
    expect(stripe?.kind === 'special' ? stripe.targetCells : []).toContain(fixture.index(3, 4))
    expect(stripe?.kind === 'special' ? stripe.targetCells : []).not.toContain(fixture.index(3, 5))
    expect(wrapped).toMatchObject({
      phase: 'first',
      cause: { special: 'horizontal', anchor: fixture.index(3, 1) },
    })
  })

  it('delays a special triggered by a stripe by its propagation distance', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,1': 'P:h', '3,2': 'G:w' }) })
    const stripeCell = fixture.index(3, 1)
    const wrappedCell = fixture.index(3, 2)
    const wrappedOccupantId = fixture.idAt(3, 2)
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'horizontal', anchor: stripeCell, targetCells: [stripeCell, wrappedCell, fixture.index(3, 3)] },
      { kind: 'special', special: 'wrapped', anchor: wrappedCell, occupantId: wrappedOccupantId, phase: 'first', targetCells: [wrappedCell], cause: { special: 'horizontal', anchor: stripeCell } },
    ])
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (event, _onComplete, delay = 0) => {
        shown.push({ event, delay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(shown[1]?.delay).toBeCloseTo(stripeImpactSeconds(stripeCell, wrappedCell, 'horizontal', 8))
    expect(shown[1]?.delay).toBeGreaterThan(0)
    driver.dispose()
  })

  it('delays only the second wrapped blast and its matching damage in the presentation driver', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,2': 'G:w' }) })
    const occupantId = fixture.idAt(0, 2)
    const first: PresentationPayload = {
      kind: 'special',
      special: 'wrapped',
      anchor: fixture.index(0, 2),
      occupantId,
      phase: 'first',
      targetCells: [fixture.index(0, 2)],
    }
    const firstDamage: PresentationPayload = { kind: 'damage', cells: [fixture.index(0, 2)], removedIds: [] }
    let log: PresentationLog = appendPresentation(emptyPresentationLog(), 0, [first, firstDamage])
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (event, _onComplete, delay = 0) => {
        shown.push({ event, delay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })

    const second: PresentationPayload = {
      kind: 'special',
      special: 'wrapped',
      anchor: fixture.index(2, 2),
      occupantId,
      phase: 'second',
      targetCells: [fixture.index(2, 2)],
    }
    const secondDamage: PresentationPayload = { kind: 'damage', cells: [fixture.index(2, 2)], removedIds: [occupantId] }
    const unrelated: PresentationPayload = { kind: 'damage', cells: [fixture.index(5, 5)], removedIds: [] }
    log = appendPresentation(log, 2, [second, secondDamage, unrelated])
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })

    expect(shown.map(entry => entry.delay)).toEqual([
      0,
      0,
      PRESENTATION_TIMING.wrappedInterBlastAnticipationSeconds,
      PRESENTATION_TIMING.wrappedInterBlastAnticipationSeconds + PRESENTATION_TIMING.wrappedSecondBlastSeconds * 0.35,
      0,
    ])
    expect(shown[0]?.event).toMatchObject(first)
    expect(shown[2]?.event).toMatchObject(second)
    expect(PRESENTATION_TIMING.wrappedInterBlastAnticipationSeconds).toBeGreaterThanOrEqual(PRESENTATION_TIMING.wrappedFirstBlastSeconds)
    driver.dispose()
  })

  it('waits for the accepted swap before starting match effects', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,2': 'G', '0,3': 'R' }) })
    const command = {
      first: { index: fixture.index(0, 2), id: fixture.idAt(0, 2) },
      second: { index: fixture.index(0, 3), id: fixture.idAt(0, 3) },
    }
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'swap', command, accepted: true },
      { kind: 'damage', cells: [fixture.index(0, 2)], removedIds: [fixture.idAt(0, 2)] },
    ])
    const delays: number[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (_event, _onComplete, delay = 0) => {
        delays.push(delay)
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(delays).toEqual([PRESENTATION_TIMING.swapSeconds])
    driver.dispose()
  })

  it('delays damage after wrapped and bomb impacts', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,2': 'G', '0,3': 'R', '3,3': 'P' }) })
    const wrappedAnchor = fixture.index(0, 2)
    const bombAnchor = fixture.index(3, 3)
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'wrapped', anchor: wrappedAnchor, occupantId: fixture.idAt(0, 2), phase: 'first', targetCells: [wrappedAnchor] },
      { kind: 'damage', cells: [fixture.index(0, 3)], removedIds: [fixture.idAt(0, 3)], cause: { special: 'wrapped', anchor: wrappedAnchor } },
      { kind: 'special', special: 'bomb', anchor: bombAnchor, targetColor: 'green', targetCells: [fixture.index(0, 2)] },
      { kind: 'damage', cells: [fixture.index(0, 2)], removedIds: [fixture.idAt(0, 2)], cause: { special: 'bomb', anchor: bombAnchor } },
    ])
    const delays: number[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (_event, _onComplete, delay = 0) => {
        delays.push(delay)
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(delays).toEqual([
      0,
      PRESENTATION_TIMING.wrappedFirstBlastSeconds * 0.4,
      0,
      PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombBeamSeconds,
    ])
    driver.dispose()
  })

  it('emits creation events at the anchors of match-created specials', () => {
    const four = createFixture({ layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }) })
    const fourResult = resolveMatches(four.resolution, { preferredAnchors: [four.index(3, 4), four.index(3, 3)] })
    const fourSpecial = fourResult.game.board[four.index(3, 4)]
    const fourCreation = fourResult.presentation.events.find(event => event.kind === 'creation')
    expect(fourSpecial).toMatchObject({ special: 'vertical', color: 'blue' })
    expect(fourCreation).toMatchObject({ anchor: four.index(3, 4), occupantId: fourSpecial?.id, color: 'blue', special: 'vertical' })
    expect(fourResult.presentation.events.findIndex(event => event.kind === 'creation')).toBeGreaterThan(fourResult.presentation.events.findIndex(event => event.kind === 'damage'))

    const five = createFixture({ layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' }) })
    const fiveResult = resolveMatches(five.resolution)
    const bomb = fiveResult.game.board[five.index(3, 1)]
    expect(bomb).toMatchObject({ special: 'bomb', color: 'blue' })
    expect(fiveResult.presentation.events.find(event => event.kind === 'creation')).toMatchObject({
      anchor: five.index(3, 1),
      occupantId: bomb?.id,
      color: 'blue',
      special: 'bomb',
    })
  })

  it('waits for a newly created special to finish spawning before activating it', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P', '3,4': 'B' }) })
    const anchor = fixture.index(3, 3)
    const createdId = 777
    const game = { ...fixture.game, board: fixture.game.board.map((candy, index) => index === anchor ? { id: createdId, color: 'red' as const, special: 'vertical' as const } : candy) }
    let now = 0
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (event, _onComplete, delay = 0) => {
        shown.push({ event, delay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => now)
    const first = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'swap', command: { first: { index: anchor, id: createdId }, second: { index: fixture.index(3, 4), id: fixture.idAt(3, 4) } }, accepted: true },
      { kind: 'creation', anchor, occupantId: createdId, color: 'red', special: 'vertical' },
    ])
    driver.update({ generation: 1, log: first, snapshot: { game, moving: new Set(), selected: null } })
    const creationDelay = PRESENTATION_TIMING.swapSeconds + PRESENTATION_TIMING.crushWindupSeconds + PRESENTATION_TIMING.crushCollapseSeconds
    expect(shown).toHaveLength(1)
    expect(shown[0]?.delay).toBeCloseTo(creationDelay)

    now = 0.2
    const second = appendPresentation(first, 2, [
      { kind: 'special', special: 'vertical', anchor, occupantId: createdId, targetCells: [anchor] },
      { kind: 'damage', cells: [anchor], removedIds: [createdId] },
    ])
    driver.update({ generation: 1, log: second, snapshot: { game, moving: new Set(), selected: null } })
    const ready = creationDelay + PRESENTATION_TIMING.specialCreationSeconds
    expect(shown[1]?.delay).toBeCloseTo(ready - 0.2)
    expect(shown[2]?.delay).toBeCloseTo(ready - 0.2)
    driver.dispose()
  })

  it('delays Fish target damage by travel time and gates terminal presentation until effects finish', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,2': 'G' }) })
    const occupantId = fixture.idAt(0, 2)
    const target = fixture.index(0, 2)
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'fish', anchor: target, target },
      { kind: 'damage', cells: [target], removedIds: [occupantId] },
    ])
    const shown: { event: PresentationEffectEvent; delay: number }[] = []
    const completions: (() => void)[] = []
    let terminals = 0
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (event, onComplete, delay = 0) => {
        shown.push({ event, delay })
        completions.push(onComplete)
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => { terminals++ },
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: { ...fixture.game, status: 'won' }, moving: new Set(), selected: null } })

    expect(shown[0]?.delay).toBe(0)
    expect(shown[1]?.delay).toBeCloseTo(PRESENTATION_TIMING.fishTravelSeconds)
    expect(terminals).toBe(0)
    completions[0]?.()
    expect(terminals).toBe(0)
    completions[1]?.()
    expect(terminals).toBe(1)
    driver.dispose()
  })
})
