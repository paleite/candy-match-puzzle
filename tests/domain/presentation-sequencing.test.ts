import { describe, expect, it, vi } from 'vitest'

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
    expect(firstEvent?.targetCells).not.toContain(fixture.index(0, 2))
    expect(firstEvent?.targetCells).toContain(fixture.index(1, 2))

    const afterTransport = advanceResolution(first, 0, gameplayRules)
    const tempAfterTransport = afterTransport.game.board[fixture.index(1, 2)]
    expect(tempAfterTransport?.temporary).toMatchObject({ kind: 'wrapped' })
    expect(tempAfterTransport?.id).not.toBe(occupantId)
    expect(wrappedEvents({ ...fixture, resolution: afterTransport })).toHaveLength(1)

    const afterSecondTransport = advanceResolution(afterTransport, 1, gameplayRules)
    const tempAfterSecond = afterSecondTransport.game.board[fixture.index(2, 2)]
    expect(tempAfterSecond?.temporary).toMatchObject({ kind: 'wrapped' })
    expect(tempAfterSecond?.id).not.toBe(occupantId)
    expect(wrappedEvents({ ...fixture, resolution: afterSecondTransport })).toHaveLength(1)

    const afterSecondBlast = advanceResolution(afterSecondTransport, 7, gameplayRules)
    const events = wrappedEvents({ ...fixture, resolution: afterSecondBlast })
    expect(events).toHaveLength(2)
    expect(events[1]).toMatchObject({
      special: 'wrapped',
      phase: 'second',
      anchor: fixture.index(2, 2),
    })
    expect(events[1]?.targetCells).not.toContain(fixture.index(2, 2))
    expect(events[1]?.targetCells).toContain(fixture.index(1, 2))
    expect(afterSecondBlast.game.board.some(occupant => occupant?.id === occupantId)).toBe(false)
    expect(afterSecondBlast.game.board.some(occupant => occupant?.temporary?.kind === 'wrapped')).toBe(false)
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

  it('converts Color Bomb targets at swap and staggers converted activation in row-major order', () => {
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
    const appearances: (number | undefined)[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (_event, _onComplete, delay = 0, appearanceDelay) => {
        delays.push(delay)
        appearances.push(appearanceDelay)
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    const hold = PRESENTATION_TIMING.bombConversionHoldSeconds
    const feedback = hold + PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombConversionFeedbackDelaySeconds
    const activation = hold + PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombBeamSeconds + PRESENTATION_TIMING.bombActivationHoldSeconds
    expect(activation).toBeCloseTo(0.2899, 6)
    expect(delays[0]).toBeCloseTo(hold)
    expect(delays[1]).toBeCloseTo(feedback)
    expect(delays[2]).toBeCloseTo(feedback)
    expect(delays[3]).toBeCloseTo(activation)
    expect(delays[4]).toBeCloseTo(activation + PRESENTATION_TIMING.convertedActivationStaggerSeconds)
    expect(appearances.slice(1, 3)).toEqual([0, 0])
    driver.dispose()
  })

  it('keeps converted activation and damage after conversion completion timing', () => {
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
    const hold = PRESENTATION_TIMING.bombConversionHoldSeconds
    const feedback = hold + PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombConversionFeedbackDelaySeconds
    const activation = hold + beamDelay + PRESENTATION_TIMING.bombActivationHoldSeconds
    expect(shown).toHaveLength(4)
    expect(shown[0]).toBeCloseTo(hold)
    expect(shown[1]).toBeCloseTo(feedback)
    expect(shown[2]).toBeCloseTo(activation)
    expect(shown[3]).toBeCloseTo(activation)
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
    const firstDamage: PresentationPayload = { kind: 'damage', cells: [fixture.index(0, 2)], removedIds: [], cause: { special: 'wrapped', anchor: first.anchor, occupantId } }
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
    let now = 0
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => now)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    now = 1

    const second: PresentationPayload = {
      kind: 'special',
      special: 'wrapped',
      anchor: fixture.index(2, 2),
      occupantId,
      phase: 'second',
      targetCells: [fixture.index(2, 2)],
    }
    const secondDamage: PresentationPayload = { kind: 'damage', cells: [fixture.index(2, 2)], removedIds: [occupantId], cause: { special: 'wrapped', anchor: second.anchor, occupantId } }
    const unrelated: PresentationPayload = { kind: 'damage', cells: [fixture.index(5, 5)], removedIds: [] }
    log = appendPresentation(log, 2, [second, secondDamage, unrelated])
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })

    const expectedWrappedDelays = [
      0,
      PRESENTATION_TIMING.wrappedFirstBlastImpactSeconds,
      0,
      PRESENTATION_TIMING.wrappedSecondBlastImpactSeconds,
      2 * PRESENTATION_TIMING.cascadeStaggerSeconds,
    ]
    expect(shown).toHaveLength(expectedWrappedDelays.length)
    expectedWrappedDelays.forEach((delay, index) => expect(shown[index]?.delay).toBeCloseTo(delay))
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
      { kind: 'damage', cells: [fixture.index(0, 3)], removedIds: [fixture.idAt(0, 3)], cause: { special: 'wrapped', anchor: wrappedAnchor, occupantId: fixture.idAt(0, 2) } },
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
    expect(delays).toHaveLength(4)
    expect(delays[0]).toBeCloseTo(0)
    expect(delays[1]).toBeCloseTo(PRESENTATION_TIMING.wrappedFirstBlastImpactSeconds)
    expect(delays[2]).toBeCloseTo(2 * PRESENTATION_TIMING.cascadeStaggerSeconds)
    expect(delays[3]).toBeCloseTo(delays[2]! + PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombBeamSeconds)
    driver.dispose()
  })

  it('emits creation events at the anchors of match-created specials', () => {
    const four = createFixture({ layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }) })
    const fourResult = resolveMatches(four.resolution, { causes: [0] })
    const fourSpecial = fourResult.game.board.find(occupant => occupant?.special === 'vertical')
    const fourCreation = fourResult.presentation.events.find(event => event.kind === 'creation')
    expect(fourSpecial).toMatchObject({ special: 'vertical', color: 'blue' })
    expect(fourCreation).toMatchObject({ occupantId: fourSpecial?.id, color: 'blue', special: 'vertical' })
    expect(fourResult.game.board[fourCreation?.kind === 'creation' ? fourCreation.anchor : -1]?.id).toBe(fourSpecial?.id)
    expect(fourResult.presentation.events.findIndex(event => event.kind === 'creation')).toBeGreaterThan(fourResult.presentation.events.findIndex(event => event.kind === 'damage'))

    const five = createFixture({ layout: boardLayout({ '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B' }) })
    const fiveResult = resolveMatches(five.resolution)
    const bomb = fiveResult.game.board.find(occupant => occupant?.special === 'bomb')
    expect(bomb).toMatchObject({ special: 'bomb', color: 'blue' })
    const fiveCreation = fiveResult.presentation.events.find(event => event.kind === 'creation')
    expect(fiveCreation).toMatchObject({ occupantId: bomb?.id, color: 'blue', special: 'bomb' })
    expect(fiveResult.game.board[fiveCreation?.kind === 'creation' ? fiveCreation.anchor : -1]?.id).toBe(bomb?.id)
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
    const creationDelay = PRESENTATION_TIMING.swapSeconds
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
      { kind: 'damage', cells: [target], removedIds: [occupantId], cause: { special: 'fish', anchor: target } },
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

describe('[reference-conformance] Fish combination presentation order', () => {
  function captureDelays(accepted: ReturnType<typeof acceptCommand>) {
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
    driver.update({ generation: 1, log: accepted.presentation, snapshot: { game: accepted.game, moving: new Set(), selected: null } })
    driver.dispose()
    return shown
  }

  for (const [partner, impact] of [['h', 'horizontal'], ['v', 'vertical'], ['w', 'wrapped']] as const) {
    it(`Fish + ${impact}: partner clear, fish travel, then impact damage`, () => {
      const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:f', '3,4': `B:${partner}` }) })
      const first = { index: fixture.index(3, 3), id: fixture.idAt(3, 3) }
      const second = { index: fixture.index(3, 4), id: fixture.idAt(3, 4) }
      const accepted = acceptCommand(fixture.resolution, { first, second })
      const shown = captureDelays(accepted)
      const fishEntry = shown.find(entry => entry.event.kind === 'special' && entry.event.special === 'fish')
      expect(fishEntry).toBeDefined()
      if (!fishEntry || fishEntry.event.kind !== 'special' || fishEntry.event.special !== 'fish') throw new Error('Expected fish effect')
      expect(fishEntry.delay).toBe(PRESENTATION_TIMING.cascadeStaggerSeconds)
      expect(fishEntry.event).toMatchObject({ impact, color: 'purple' })
      const target = fishEntry.event.target
      if (target === undefined) throw new Error('Expected fish target')
      const partnerDamage = shown.find(entry => entry.event.kind === 'damage' && entry.event.removedIds.includes(first.id) && entry.event.removedIds.includes(second.id))
      const targetDamage = shown.find(entry => entry.event.kind === 'damage' && entry.event.cause?.special === 'fish' && entry.event.cause.anchor === target)
      expect(partnerDamage).toBeDefined()
      expect(targetDamage).toBeDefined()
      if (!partnerDamage || !targetDamage) throw new Error('Expected fish damage effects')
      expect(partnerDamage.delay).toBe(0)
      expect(targetDamage.delay).toBeCloseTo(fishEntry.delay + PRESENTATION_TIMING.fishTravelSeconds)
      expect(shown.indexOf(partnerDamage)).toBeLessThan(shown.indexOf(fishEntry))
      expect(shown.indexOf(fishEntry)).toBeLessThan(shown.indexOf(targetDamage))
    })
  }

  it('Color Bomb + fish converts first, then launches fish in row-major conversion order after the beam', () => {
    const layout = [
      'B R:jelly1 G:jelly1 B P:jelly1 R G Y',
      'G B:jelly1 Y P R G Y P',
      'R:jelly1 G Y P B G Y P:jelly1',
      'P R G P:b B:f R G Y',
      'B G Y P R Y:jelly1 G P',
      'R:jelly1 G Y P R B G Y',
      'Y P R G Y P R G',
      'P R G Y P G Y P',
    ]
    const fixture = createFixture({ layout, level: { targetColor: 'orange', targetCount: 0 } })
    const first = { index: fixture.index(3, 3), id: fixture.idAt(3, 3) }
    const second = { index: fixture.index(3, 4), id: fixture.idAt(3, 4) }
    const accepted = acceptCommand(fixture.resolution, { first, second })
    const shown = captureDelays(accepted)
    const conversionAnchors: number[] = []
    const hold = PRESENTATION_TIMING.bombConversionHoldSeconds
    const feedback = hold + PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombConversionFeedbackDelaySeconds
    for (const entry of shown) {
      if (entry.event.kind === 'conversion') {
        expect(entry.delay).toBeCloseTo(feedback)
        conversionAnchors.push(entry.event.anchor)
      }
    }
    expect(conversionAnchors).toHaveLength(6)
    const fishEntries = shown.flatMap(entry => entry.event.kind === 'special' && entry.event.special === 'fish' && entry.event.target !== undefined
      ? [{ entry, anchor: entry.event.anchor, target: entry.event.target, cause: entry.event.cause }]
      : [])
    expect(fishEntries).toHaveLength(6)
    const beamBase = hold + PRESENTATION_TIMING.bombAnticipationSeconds + PRESENTATION_TIMING.bombBeamSeconds + PRESENTATION_TIMING.bombActivationHoldSeconds
    expect(beamBase).toBeCloseTo(0.2899, 6)
    for (const fish of fishEntries) {
      const order = conversionAnchors.indexOf(fish.anchor)
      expect(order).toBeGreaterThanOrEqual(0)
      expect(fish.entry.delay).toBeCloseTo(beamBase + order * PRESENTATION_TIMING.convertedActivationStaggerSeconds)
      expect(fish.cause).toMatchObject({ special: 'bomb' })
      const targetDamage = shown.find(candidate => candidate.event.kind === 'damage' && candidate.event.cause?.special === 'fish' && candidate.event.cause.anchor === fish.target)
      expect(targetDamage).toBeDefined()
      if (!targetDamage) continue
      expect(targetDamage.delay).toBeCloseTo(fish.entry.delay + PRESENTATION_TIMING.fishTravelSeconds)
      expect(shown.indexOf(fish.entry)).toBeLessThan(shown.indexOf(targetDamage))
      expect(shown.indexOf(fish.entry)).toBeGreaterThan(conversionAnchors.length - 1)
    }
    expect(new Set(fishEntries.map(fish => fish.target)).size).toBe(6)
  })
})

describe('[architectural-invariant] Presentation dependency and sound scheduling', () => {
  it('does not block an unrelated later update behind a delayed Color Bomb stage', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'P', '0,1': 'P', '6,6': 'P' }) })
    const bombAnchor = fixture.index(6, 6)
    const cause = { special: 'bomb' as const, anchor: bombAnchor }
    const firstLog = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'bomb', anchor: bombAnchor, targetColor: 'purple', targetCells: [fixture.index(0, 0), fixture.index(0, 1)] },
      { kind: 'conversion', anchor: fixture.index(0, 0), occupantId: fixture.idAt(0, 0), color: 'purple', special: 'horizontal', cause },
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
    let now = 0
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => now)
    driver.update({ generation: 1, log: firstLog, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(shown).toHaveLength(2)
    expect(shown[0]).toBeGreaterThan(0)

    now = 0.05
    const secondLog = appendPresentation(firstLog, 1, [
      { kind: 'damage', cells: [fixture.index(5, 5)], removedIds: [] },
    ])
    driver.update({ generation: 1, log: secondLog, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(shown).toHaveLength(3)
    expect(shown[2]).toBeCloseTo(0)
    driver.dispose()
  })

  it('keeps a downstream stripe special tied to its original source activation across updates', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'P:h', '0,3': 'P:v' }) })
    const source = fixture.index(0, 0)
    const target = fixture.index(0, 3)
    const firstLog = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'horizontal', anchor: source, targetCells: [source, target] },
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
    let now = 0
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => now)
    driver.update({ generation: 1, log: firstLog, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    now = 0.05
    const secondLog = appendPresentation(firstLog, 1, [
      { kind: 'special', special: 'vertical', anchor: target, targetCells: [target], cause: { special: 'horizontal', anchor: source } },
    ])
    driver.update({ generation: 1, log: secondLog, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(shown[1]?.event).toMatchObject({ kind: 'special', special: 'vertical', anchor: target })
    expect(shown[1]?.delay).toBeCloseTo(stripeImpactSeconds(source, target, 'horizontal', 8) - 0.05)
    expect(shown[1]?.delay).toBeGreaterThan(0)
    driver.dispose()
  })

  it('schedules converted appearance at swap completion and conversion feedback later', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'P', '0,1': 'P', '6,6': 'P' }) })
    const first = { index: fixture.index(0, 0), id: fixture.idAt(0, 0) }
    const second = { index: fixture.index(0, 1), id: fixture.idAt(0, 1) }
    const bombAnchor = fixture.index(6, 6)
    const cause = { special: 'bomb' as const, anchor: bombAnchor }
    const log = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'swap', command: { first, second }, accepted: true },
      { kind: 'special', special: 'bomb', anchor: bombAnchor, targetColor: 'purple', targetCells: [first.index, second.index] },
      { kind: 'conversion', anchor: first.index, occupantId: first.id, color: 'purple', special: 'horizontal', cause },
      { kind: 'special', special: 'horizontal', anchor: first.index, targetCells: [first.index], cause },
    ])
    const shown: { event: PresentationEffectEvent; delay: number; appearanceDelay: number | undefined }[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (event, _onComplete, delay = 0, appearanceDelay) => {
        shown.push({ event, delay, appearanceDelay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => 0)
    driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    const swap = PRESENTATION_TIMING.swapSeconds
    const hold = PRESENTATION_TIMING.bombConversionHoldSeconds
    const anticipation = PRESENTATION_TIMING.bombAnticipationSeconds
    const feedback = hold + anticipation + PRESENTATION_TIMING.bombConversionFeedbackDelaySeconds
    const activation = swap + hold + anticipation + PRESENTATION_TIMING.bombBeamSeconds + PRESENTATION_TIMING.bombActivationHoldSeconds
    expect(shown[0]?.delay).toBeCloseTo(swap + hold)
    expect(shown[0]?.appearanceDelay).toBeUndefined()
    expect(shown[1]?.delay).toBeCloseTo(swap + feedback)
    expect(shown[1]?.appearanceDelay).toBeCloseTo(swap)
    expect(shown[1]?.delay).toBeGreaterThan(shown[1]?.appearanceDelay ?? 0)
    expect(shown[2]?.delay).toBeCloseTo(activation)
    driver.dispose()
  })

  it('cues the bomb once without per-target conversion sounds, and cues Fish at impact', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'P', '0,1': 'P', '6,6': 'P' }) })
    const first = { index: fixture.index(0, 0), id: fixture.idAt(0, 0) }
    const second = { index: fixture.index(0, 1), id: fixture.idAt(0, 1) }
    const bombAnchor = fixture.index(6, 6)
    const cause = { special: 'bomb' as const, anchor: bombAnchor }
    const conversionLog = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'swap', command: { first, second }, accepted: true },
      { kind: 'special', special: 'bomb', anchor: bombAnchor, targetColor: 'purple', targetCells: [first.index, second.index] },
      { kind: 'conversion', anchor: first.index, occupantId: first.id, color: 'purple', special: 'horizontal', cause },
    ])
    const cues: { sound: string; delay: number }[] = []
    const shown: { event: PresentationEffectEvent; delay: number; appearanceDelay: number | undefined }[] = []
    const host: PresentationHost = {
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: () => null,
      showEffect: (event, _onComplete, delay = 0, appearanceDelay) => {
        shown.push({ event, delay, appearanceDelay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      cueSound: (sound, delay, _onComplete) => {
        cues.push({ sound, delay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      terminalPresented: () => undefined,
    }
    const driver = new PresentationDriver(host, PRESENTATION_TIMING, () => 0)
    driver.update({ generation: 1, log: conversionLog, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    const conversionShown = shown.find(entry => entry.event.kind === 'conversion')
    expect(conversionShown?.appearanceDelay).toBeCloseTo(PRESENTATION_TIMING.swapSeconds)
    expect(conversionShown?.delay ?? 0).toBeGreaterThan(PRESENTATION_TIMING.swapSeconds)
    expect(cues.map(entry => entry.sound)).toEqual(['sfx-swap', 'sfx-special-bomb'])
    expect(cues[1]?.delay).toBeCloseTo(PRESENTATION_TIMING.swapSeconds + PRESENTATION_TIMING.bombConversionHoldSeconds)
    driver.dispose()

    const fishCues: { sound: string; delay: number }[] = []
    const fishHost: PresentationHost = {
      ...host,
      showEffect: (event, _onComplete, delay = 0) => {
        shown.push({ event, delay, appearanceDelay: undefined })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
      cueSound: (sound, delay, _onComplete) => {
        fishCues.push({ sound, delay })
        return { pause: () => undefined, resume: () => undefined, cancel: () => undefined }
      },
    }
    const target = fixture.index(2, 2)
    const fishLog = appendPresentation(emptyPresentationLog(), 0, [
      { kind: 'special', special: 'fish', anchor: first.index, target },
      { kind: 'damage', cells: [target], removedIds: [], cause: { special: 'fish', anchor: target } },
    ])
    const fishDriver = new PresentationDriver(fishHost, PRESENTATION_TIMING, () => 0)
    fishDriver.update({ generation: 1, log: fishLog, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    expect(fishCues.find(entry => entry.sound === 'sfx-special-fish')?.delay).toBeCloseTo(PRESENTATION_TIMING.fishTravelSeconds)
    fishDriver.dispose()
  })

  function capture(fixture: Fixture) {
    const effects: { delay: number; cells?: ReadonlyMap<number, number>; event: PresentationEffectEvent }[] = []
    const cues: { sound: string; delay: number }[] = []
    const swaps: boolean[] = []
    let log = emptyPresentationLog()
    let now = 0
    const driver = new PresentationDriver({
      reconcile: () => undefined,
      snapOccupant: () => undefined,
      animateOccupant: () => null,
      animateSwap: event => { swaps.push(event.accepted); return null },
      showEffect: (event, _, delay = 0, _appearance, cells) => { effects.push({ event, delay, ...(cells ? { cells } : {}) }); return null },
      cueSound: (sound, delay) => { cues.push({ sound, delay }); return null },
      terminalPresented: () => undefined,
    }, PRESENTATION_TIMING, () => now)
    function update(time: number, payloads: readonly PresentationPayload[]) {
      now = time
      log = appendPresentation(log, 0, payloads)
      driver.update({ generation: 1, log, snapshot: { game: fixture.game, moving: new Set(), selected: null } })
    }
    return { effects, cues, swaps, update, driver }
  }

  it('keeps elapsed dependencies at exact zero and staggers only unlinked events', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const { effects, cues, update, driver } = capture(fixture)
    const source = { special: 'wrapped', anchor: 0, occupantId: 900 } as const
    update(0, [{ kind: 'special', ...source, phase: 'first', targetCells: [1] }])
    const plain: PresentationPayload = { kind: 'damage', cells: [3], removedIds: [] }
    update(1, [
      plain,
      { ...plain, cause: source },
      { kind: 'creation', anchor: 5, occupantId: 901, color: 'red', special: 'vertical' },
      ...Array<PresentationPayload>(7).fill(plain),
    ])
    expect(effects.slice(1, 4).map(entry => entry.delay)).toEqual([0, 0, 0])
    expect(effects.slice(4).map(entry => Math.round(entry.delay * 10))).toEqual([4, 6, 8, 10, 12, 12, 12])
    expect(cues.filter(entry => entry.sound === 'sfx-match').map(entry => Math.round(entry.delay * 10))).toEqual([0, 4, 6, 8, 10, 12])
    update(2, [plain])
    expect(effects.at(-1)?.delay).toBe(0)
    expect(cues.at(-1)).toEqual({ sound: 'sfx-match', delay: 0 })
    driver.dispose()
  })

  it('keeps stripe cell offsets and layer snapshots on the line’s own clock', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const { effects, cues, update, driver } = capture(fixture)
    const horizontal = { special: 'horizontal', anchor: 9, occupantId: 900 } as const
    const vertical = { special: 'vertical', anchor: 9, occupantId: 901 } as const
    const layers = [{ index: 11, frosting: 0, jelly: 1, chocolate: false, overlay: 0 }]
    update(0, [
      { kind: 'special', ...horizontal },
      { kind: 'special', ...vertical },
      { kind: 'damage', cells: [11, 12], removedIds: [], layers, cause: horizontal },
      { kind: 'damage', cells: [17, 25], removedIds: [], cause: vertical },
    ])
    expect(effects[2]?.delay).toBe(0)
    expect(effects[3]?.delay).toBe(0.2)
    expect(effects[2]?.event).toMatchObject({ layers })
    expect(effects[2]?.cells?.get(11)).toBeCloseTo(0.04 + 2 / 21, 8)
    expect(effects[2]?.cells?.get(12)).toBeCloseTo(0.04 + 3 / 21, 8)
    expect(effects[3]?.cells?.get(17)).toBeCloseTo(0.04 + 1 / 15, 8)
    expect(effects[3]?.cells?.get(25)).toBeCloseTo(0.04 + 2 / 15, 8)
    const match = cues.filter(entry => entry.sound === 'sfx-match')
    expect(match[0]?.delay).toBeCloseTo(0.04 + 2 / 21, 8)
    expect(match[1]?.delay).toBeCloseTo(0.2 + 0.04 + 1 / 15, 8)
    driver.dispose()
  })

  it('routes Fish via the right combo owner and resolves two Fish at a shared target independently', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const { effects, cues, update, driver } = capture(fixture)
    const combo = { kind: 'combo', combo: 'wrapped-stripe', anchor: 0, rows: [0], columns: [0], color: 'purple', stripeColor: 'red' } as const
    const line = { special: 'horizontal', anchor: 0, occupantId: 900 } as const
    const secondLine = { ...line, occupantId: 901 }
    const target = 38
    const firstFish = { kind: 'special', special: 'fish', anchor: 1, target, occupantId: 902, cause: line } as const
    const otherFish = { ...firstFish, anchor: 3, occupantId: 903, cause: secondLine }
    update(0, [
      { ...combo, stripe: 'horizontal', occupantId: 900 },
      { ...combo, stripe: 'vertical', occupantId: 901 },
      firstFish,
      otherFish,
    ])
    const firstLaunch = 0.45 + 0.04 + 1 / 21
    const secondLaunch = 0.45 + 0.6 + 0.04 + 3 / 21
    expect(effects[2]?.delay).toBeCloseTo(firstLaunch, 8)
    expect(effects[3]?.delay).toBeCloseTo(secondLaunch, 8)
    expect(cues.filter(entry => entry.sound === 'sfx-special-wrapped').map(entry => entry.delay)).toEqual([0, 0])
    expect(cues.filter(entry => entry.sound === 'sfx-special-fish')[1]?.delay).toBeCloseTo(secondLaunch + 0.5, 8)
    const damage = { kind: 'damage', cells: [target], removedIds: [] } as const
    const cause = { special: 'fish', anchor: target } as const
    update(0.25, [
      { ...damage, cause: { ...cause, occupantId: 903 } },
      { ...damage, cause: { ...cause, occupantId: 902 } },
      damage,
    ])
    expect(effects[4]?.delay).toBeCloseTo(secondLaunch + 0.5 - 0.25, 8)
    expect(effects[5]?.delay).toBeCloseTo(firstLaunch + 0.5 - 0.25, 8)
    expect(effects[6]?.delay).toBe(0.4)
    driver.dispose()
  })

  it('keeps both Wrapped second phases tied to their own first onset after they move', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const { effects, update, driver } = capture(fixture)
    const first = { kind: 'special', special: 'wrapped', anchor: 1, phase: 'first', targetCells: [1], occupantId: 900 } as const
    const second = { ...first, occupantId: 901 }
    update(0, [first, second])
    const causeA = { special: 'wrapped', anchor: 9, occupantId: first.occupantId } as const
    const causeB = { ...causeA, occupantId: second.occupantId }
    const damage = { kind: 'damage', cells: [9], removedIds: [] } as const
    update(0.35, [
      { ...second, anchor: 9, phase: 'second' },
      { ...first, anchor: 9, phase: 'second' },
      { ...damage, cause: causeB },
      { ...damage, cause: causeA },
    ])
    expect(effects[2]?.delay).toBeCloseTo(0.15, 8)
    expect(effects[3]?.delay).toBe(0)
    expect(effects[4]?.delay).toBeCloseTo(0.26, 8)
    expect(effects[5]?.delay).toBeCloseTo(0.11, 8)
    driver.dispose()
  })

  it('assigns independent row-major conversion slots even when two bombs share an anchor', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const { effects, update, driver } = capture(fixture)
    const bomb = { kind: 'special', special: 'bomb', anchor: 9, occupantId: 900 } as const
    const otherBomb = { ...bomb, occupantId: 901 }
    const plainBomb = { ...bomb, occupantId: 902 }
    const cause = { special: 'bomb', anchor: 9, occupantId: 900 } as const
    const otherCause = { ...cause, occupantId: 901 }
    const conversion = { kind: 'conversion', anchor: 3, occupantId: 903, color: 'red', special: 'horizontal', cause } as const
    update(0, [
      bomb,
      otherBomb,
      plainBomb,
      conversion,
      { ...conversion, anchor: 1, occupantId: 904 },
      { ...conversion, anchor: 3, occupantId: 905, cause: otherCause },
      { kind: 'damage', cells: [3], removedIds: [], cause },
      { kind: 'damage', cells: [3], removedIds: [], cause: otherCause },
      { kind: 'damage', cells: [3], removedIds: [], cause: { ...cause, occupantId: 902 } },
    ])
    expect(effects[0]?.delay).toBeCloseTo(0.0333, 8)
    expect(effects[1]?.delay).toBeCloseTo(0.0333, 8)
    expect(effects[2]?.delay).toBe(0.4)
    expect(effects[6]?.delay).toBeCloseTo(0.2899 + 0.2667, 8)
    expect(effects[7]?.delay).toBeCloseTo(0.2899, 8)
    expect(effects[8]?.delay).toBeCloseTo(0.4 + 0.0333 + 0.14, 8)
    driver.dispose()
  })

  it('cues rejected swap departure and return independently of earlier delayed effects', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const { cues, swaps, update, driver } = capture(fixture)
    const command = {
      first: { index: 0, id: fixture.idAt(0, 0) },
      second: { index: 1, id: fixture.idAt(0, 1) },
    }
    update(0, [
      { kind: 'swap', command, accepted: true },
      { kind: 'special', special: 'fish', anchor: 0, target: 9 },
    ])
    update(0.01, [{ kind: 'swap', command, accepted: false }])
    expect(swaps).toEqual([true, false])
    expect(cues).toEqual([
      { sound: 'sfx-swap', delay: 0 },
      { sound: 'sfx-special-fish', delay: 0.64 },
      { sound: 'sfx-swap', delay: 0 },
      { sound: 'sfx-invalid-swap', delay: 0.26 },
    ])
    driver.dispose()
  })

  it('consumes reduced-motion events once and gates terminal presentation on immediate cue handles', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
    })
    try {
      const fixture = createFixture({ layout: boardLayout() })
      const command = {
        first: { index: 0, id: fixture.idAt(0, 0) },
        second: { index: 1, id: fixture.idAt(0, 1) },
      }
      const log = appendPresentation(emptyPresentationLog(), 0, [
        { kind: 'swap', command, accepted: false },
        { kind: 'special', special: 'fish', anchor: 0, target: 9 },
        { kind: 'damage', cells: [9], removedIds: [], cause: { special: 'fish', anchor: 9 } },
      ])
      const cues: { sound: string; delay: number; complete: () => void }[] = []
      const cancel = vi.fn()
      const showEffect = vi.fn(() => null)
      const animateSwap = vi.fn(() => null)
      const terminalPresented = vi.fn()
      const driver = new PresentationDriver({
        reconcile: () => undefined,
        snapOccupant: () => undefined,
        animateOccupant: () => null,
        animateSwap,
        showEffect,
        cueSound: (sound, delay, complete) => {
          cues.push({ sound, delay, complete })
          return { pause: () => undefined, resume: () => undefined, cancel }
        },
        terminalPresented,
      })
      const update = { generation: 1, log, snapshot: { game: { ...fixture.game, status: 'won' as const }, moving: new Set<number>(), selected: null } }
      driver.update(update)
      driver.update(update)
      expect(showEffect).not.toHaveBeenCalled()
      expect(animateSwap).not.toHaveBeenCalled()
      expect(cancel).not.toHaveBeenCalled()
      expect(cues.map(({ sound, delay }) => [sound, delay])).toEqual([
        ['sfx-swap', 0], ['sfx-invalid-swap', 0], ['sfx-special-fish', 0], ['sfx-match', 0],
      ])
      for (const { complete } of cues.slice(0, -1)) complete()
      expect(terminalPresented).not.toHaveBeenCalled()
      cues.at(-1)?.complete()
      expect(terminalPresented).toHaveBeenCalledExactlyOnceWith(1, 'won')
      driver.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
