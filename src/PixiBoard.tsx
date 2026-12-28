import { gsap } from 'gsap'
import { Application, Container, Graphics, Rectangle, Sprite } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { getArtState, preloadArt, subscribeArt } from './assets/art-loader'
import type { EffectId } from './assets/manifest'
import { BoardBackdrop, type BoardMarker, type CandyAppearance, CellLayerArt, type CellLayerState, EMPTY_CELL_LAYERS, OccupantArt } from './assets/pixi-art'
import { createBoardEffect } from './assets/pixi-effects'
import { type Game, size } from './domain/core'
import { isTemporaryWrapped } from './domain/eligibility'
import { type OccupantReference, type SwapCommand, validateCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { bombTargetColor } from './domain/special-effects'
import { isPageSuspended } from './lifecycle/page-lifecycle'
import { getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'
import { PRESENTATION_TIMING } from './presentation/timing'

const cellSize = 64, extent = size * cellSize
const swapDuration = PRESENTATION_TIMING.swapSeconds
const invalidNudge = PRESENTATION_TIMING.invalidSwapNudgeSeconds, invalidReturn = PRESENTATION_TIMING.invalidSwapReturnSeconds
const dragThreshold = cellSize / 3
const hintIdleDelay = PRESENTATION_TIMING.hintIdleSeconds * 1000
const emptyMoving: ReadonlySet<number> = new Set()
const crushColors: Readonly<Record<string, number>> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const compactEffects = typeof window !== 'undefined' && (window.matchMedia('(max-width: 600px)').matches || navigator.hardwareConcurrency <= 4)

type ArtSpec = CandyAppearance
type PendingAppearance = Readonly<{ previous: ArtSpec; previousKey: string; target: ArtSpec; targetKey: string }>
type PendingRemoval = {
  occupantId: number
  cell: number
  sprite: SpriteEntry
  token: symbol
  impactScale: number
  started: boolean
  cancelled: boolean
}
type CellHold = { tokens: Set<symbol> }
type ColumnHold = { tokens: Set<symbol> }
type MoveEntry = { occupantId: number; sourceColumn: number; destCell: number; timeline: gsap.core.Timeline; pausedByColumn?: number; driverPaused: boolean }
type CrushEntry = Readonly<{ container: Container; timeline: gsap.core.Timeline; occupantId: number; sprite: SpriteEntry }>
type LayerOverride = Readonly<{ jelly: number; frosting: number; chocolate: boolean; overlay: number }>
type SpriteEntry = {
  occupantId: number
  art: OccupantArt
  appearanceKey: string
  displayed: ArtSpec
  spawn?: gsap.core.Timeline
  reveal?: gsap.core.Timeline
  creationPending?: boolean
  bubble?: Graphics
  pendingRemoval?: PendingRemoval
  hiddenByColumn?: number
}
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void; onPresentationSound?: (sound: EffectId) => void }>

function appearanceKey(candy: ArtSpec): string {
  return `${candy.color}:${candy.special ?? ''}:${candy.licorice ?? false}:${candy.temporary?.kind === 'wrapped' ? 'true' : 'false'}`
}

function findHint(game: Game): readonly [number, number] | null {
  if (game.status !== 'playing' || game.moves <= 0) return null
  for (let index = 0; index < game.board.length; index++) {
    const first = game.board[index]
    if (!first) continue
    const neighbors = [index % size < size - 1 ? index + 1 : -1, index + size < game.board.length ? index + size : -1]
    for (const second of neighbors) {
      if (second < 0) continue
      const other = game.board[second]
      if (!other) continue
      if (validateCommand(game, emptyMoving, { first: { index, id: first.id }, second: { index, id: other.id } }, size)) return [index, second]
    }
  }
  return null
}

export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), underLayer = new Container(), overLayer = new Container(), crushLayer = new Container()
    const backdrop = new BoardBackdrop(extent)
    const cellArts = Array.from({ length: size * size }, (_, index) => new CellLayerArt(index % size * cellSize, Math.floor(index / size) * cellSize, cellSize))
    const currentCellLayers: CellLayerState[] = Array.from({ length: size * size }, () => EMPTY_CELL_LAYERS)
    const sprites = new Map<number, SpriteEntry>()
    const crushSprites = new Map<number, SpriteEntry>()
    const spriteCells = new Map<number, number>()
    const moves = new Map<number, MoveEntry>()
    const activeSwaps = new Set<{ timeline: gsap.core.Timeline; first: SpriteEntry; second: SpriteEntry }>()
    const swappingIds = new Set<number>()
    const effectLayers = new Set<Container>()
    const crushEntries = new Set<CrushEntry>()
    const pendingRemovals = new Set<PendingRemoval>()
    const cellHolds = new Map<number, CellHold>()
    const columnHolds = new Map<number, ColumnHold>()
    const pendingCreationDelays = new Map<number, number>()
    const pendingAppearances = new Map<number, PendingAppearance>()
    const appearanceHandles = new Set<gsap.core.Tween>()
    const scheduleTimelines = new Set<gsap.core.Timeline>()
    const pendingSoundCues = new Set<gsap.core.Tween>()
    const layerOverrides = new Map<number, LayerOverride>()
    const pendingLayerCells = new Map<number, Set<symbol>>()
    const layerTokens = new Map<symbol, number>()
    const lifecycle = { disposed: false }
    const motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    let reducedMotion = motionQuery?.matches ?? false
    let initialized = false
    let hasReconciled = false
    let latestSnapshot: PresentationSnapshot | null = null
    let driver: PresentationDriver | null = null
    let hintCells: readonly number[] = []
    let hintPulse: gsap.core.Tween | null = null
    let hintTimer: number | null = null
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    let renderQueued = false
    const scheduleRender = (): void => {
      if (renderQueued) return
      renderQueued = true
      queueMicrotask(() => {
        renderQueued = false
        render()
      })
    }
    const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
    const resetTransform = (art: OccupantArt) => { art.container.scale.set(1, 1); art.container.rotation = 0; art.container.alpha = 1 }
    // The bubble is exclusively a swap-participation marker. Falling candies, crush
    // windups and targeting use distinct motion/effect layers, not this ring.
    const ensureBubble = (sprite: SpriteEntry): Graphics => {
      if (sprite.bubble && sprite.bubble.parent === sprite.art.container) return sprite.bubble
      const bubble = new Graphics()
      bubble.circle(0, 0, 28).fill({ color: 0xffffff, alpha: 0.06 })
      bubble.circle(0, 0, 28).stroke({ color: 0xffffff, width: 3.2, alpha: 0.85 })
      bubble.circle(0, 0, 25).stroke({ color: 0xd9f6ff, width: 1.2, alpha: 0.35 })
      bubble.ellipse(-9, -10, 8, 4.2).fill({ color: 0xffffff, alpha: 0.82 })
      bubble.ellipse(10, 11, 3.5, 2).fill({ color: 0xffffff, alpha: 0.42 })
      bubble.alpha = 0
      bubble.scale.set(0.86, 0.86)
      sprite.art.container.addChild(bubble)
      sprite.bubble = bubble
      return bubble
    }
    const destroyBubble = (sprite: SpriteEntry): void => {
      if (!sprite.bubble) return
      gsap.killTweensOf(sprite.bubble)
      sprite.bubble.destroy()
      sprite.bubble = undefined
    }
    const cancelSpawn = (sprite: SpriteEntry): void => {
      if (!sprite.spawn) return
      sprite.spawn.kill()
      sprite.spawn = undefined
    }
    const cancelReveal = (sprite: SpriteEntry, show = false): void => {
      if (sprite.reveal) {
        sprite.reveal.kill()
        sprite.reveal = undefined
      }
      sprite.creationPending = false
      if (show && sprite.art.container.parent) {
        sprite.art.container.visible = true
        resetTransform(sprite.art)
      }
    }
    const spawnPop = (sprite: SpriteEntry, special = false): void => {
      if (reducedMotion) return
      cancelSpawn(sprite)
      const { container } = sprite.art
      gsap.killTweensOf(container.scale)
      resetTransform(sprite.art)
      const base = special ? 0.48 : 0.55
      const peak = special ? 1.18 : 1.1
      const rise = special ? 0.07 : 0.08
      const dip = special ? 0.05 : 0.045
      const settle = special ? 0.085 : 0.075
      container.scale.set(base, base)
      const timeline = gsap.timeline({
        onUpdate: scheduleRender,
        onComplete: () => { sprite.spawn = undefined; resetTransform(sprite.art); scheduleRender() },
      })
      timeline.to(container.scale, { x: peak, y: peak, duration: rise, ease: 'back.out(2.2)' }, 0)
      timeline.to(container.scale, { x: 0.96, y: 0.96, duration: dip, ease: 'sine.inOut' }, rise)
      timeline.to(container.scale, { x: 1, y: 1, duration: settle, ease: 'back.out(1.8)' }, rise + dip)
      sprite.spawn = timeline
    }
    const revealCreatedSpecial = (sprite: SpriteEntry): void => {
      if (lifecycle.disposed) return
      sprite.reveal = undefined
      sprite.creationPending = false
      const container = sprite.art.container
      if (!container.parent) return
      if (sprite.hiddenByColumn !== undefined && columnHolds.has(sprite.hiddenByColumn)) {
        container.visible = false
        return
      }
      sprite.hiddenByColumn = undefined
      container.visible = true
      resetTransform(sprite.art)
      spawnPop(sprite, true)
      scheduleRender()
    }
    const scheduleCreationReveal = (sprite: SpriteEntry, delay: number): void => {
      cancelReveal(sprite)
      sprite.creationPending = true
      sprite.art.container.visible = false
      if (reducedMotion || delay <= 0) {
        revealCreatedSpecial(sprite)
        return
      }
      const timeline = gsap.timeline({ onUpdate: scheduleRender })
      timeline.call(() => revealCreatedSpecial(sprite), undefined, delay)
      sprite.reveal = timeline
    }
    const moveColumns = (move: MoveEntry): readonly number[] => [move.sourceColumn, move.destCell % size]
    let releaseColumn = (_column: number): void => undefined
    const pauseMovesInColumn = (column: number): void => {
      for (const move of moves.values()) {
        if (!moveColumns(move).includes(column) || move.pausedByColumn !== undefined) continue
        move.pausedByColumn = column
        move.timeline.pause()
      }
    }
    const acquireColumnHold = (column: number, token: symbol): void => {
      let hold = columnHolds.get(column)
      if (!hold) {
        hold = { tokens: new Set() }
        columnHolds.set(column, hold)
        pauseMovesInColumn(column)
      }
      hold.tokens.add(token)
    }
    const releaseColumnHold = (column: number, token: symbol): void => {
      const hold = columnHolds.get(column)
      if (!hold || !hold.tokens.delete(token)) return
      if (hold.tokens.size > 0) return
      columnHolds.delete(column)
      releaseColumn(column)
    }
    const acquireCellHold = (cell: number, token: symbol): void => {
      let hold = cellHolds.get(cell)
      if (!hold) {
        hold = { tokens: new Set() }
        cellHolds.set(cell, hold)
      }
      hold.tokens.add(token)
      acquireColumnHold(cell % size, token)
    }
    const killHintPulse = (): void => {
      if (!hintPulse) return
      hintPulse.kill()
      hintPulse = null
    }
    const startHintPulse = (): void => {
      killHintPulse()
      if (!hintCells.length) return
      if (reducedMotion) {
        for (const index of hintCells) cellArts[index]?.setHintPulse(0.7)
        render()
        return
      }
      const pulse = { value: 0 }
      hintPulse = gsap.to(pulse, {
        value: 1,
        duration: 0.55,
        ease: 'sine.inOut',
        repeat: -1,
        yoyo: true,
        onUpdate: () => {
          for (const index of hintCells) cellArts[index]?.setHintPulse(pulse.value)
          scheduleRender()
        },
      })
    }
    const hideHint = (): void => {
      killHintPulse()
      if (!hintCells.length) return
      for (const index of hintCells) cellArts[index]?.setHinted(false)
      hintCells = []
      render()
    }
    const showHint = (pair: readonly [number, number]): void => {
      killHintPulse()
      for (const index of hintCells) cellArts[index]?.setHinted(false)
      hintCells = [...pair]
      for (const index of hintCells) cellArts[index]?.setHinted(true)
      startHintPulse()
      render()
    }
    const scheduleHint = (): void => {
      if (hintTimer !== null) {
        window.clearTimeout(hintTimer)
        hintTimer = null
      }
      hideHint()
      const current = latestRef.current
      if (lifecycle.disposed || isPageSuspended() || current.game.status !== 'playing' || current.game.moves <= 0 || current.moving.size > 0 || current.selected) return
      hintTimer = window.setTimeout(() => {
        hintTimer = null
        const latest = latestRef.current
        if (lifecycle.disposed || isPageSuspended() || document.hidden || latest.game.status !== 'playing' || latest.game.moves <= 0 || latest.moving.size > 0 || latest.selected) return
        const pair = findHint(latest.game)
        if (pair) showHint(pair)
      }, hintIdleDelay)
    }
    const cancelCrushes = (): void => {
      for (const entry of crushEntries) {
        entry.timeline.kill()
        if (entry.container.parent) entry.container.destroy({ children: true })
        if (crushSprites.get(entry.occupantId) === entry.sprite) crushSprites.delete(entry.occupantId)
      }
      crushEntries.clear()
      crushSprites.clear()
    }
    const releaseLayerToken = (token: symbol): void => {
      const index = layerTokens.get(token)
      if (index === undefined) return
      layerTokens.delete(token)
      const pending = pendingLayerCells.get(index)
      if (pending) {
        pending.delete(token)
        if (pending.size === 0) pendingLayerCells.delete(index)
      }
      if (!pendingLayerCells.has(index)) layerOverrides.delete(index)
    }
    const syncCells = (snapshot: PresentationSnapshot): void => {
      const selectedCandy = snapshot.selected ? snapshot.game.board[snapshot.selected.index] : undefined
      const selectedBombColor = snapshot.selected && selectedCandy?.id === snapshot.selected.id && selectedCandy.special === 'bomb' ? bombTargetColor(snapshot.game) : null
      const topology = snapshot.game.level.topology
      const dispensers = new Set(topology.dispensers)
      const entrances = new Set<number>(), exits = new Set<number>()
      for (const edge of topology.edges) if (edge.kind === 'portal') { entrances.add(edge.source); exits.add(edge.destination) }
      topology.playable.forEach((playable, index) => {
        const art = cellArts[index]
        if (!art) return
        if (!playable) {
          art.sync(EMPTY_CELL_LAYERS)
          currentCellLayers[index] = EMPTY_CELL_LAYERS
          return
        }
        const candy = snapshot.game.board[index]
        const occupied = candy !== null
        let marker: BoardMarker = 'none'
        if (entrances.has(index)) marker = 'portal-entrance'
        else if (exits.has(index)) marker = 'portal-exit'
        else if (dispensers.has(index) && !occupied) marker = 'dispenser'
        const override = layerOverrides.get(index)
        const state: CellLayerState = {
          playable: true,
          marker,
          jelly: override?.jelly ?? snapshot.game.jelly[index] ?? 0,
          chocolate: override?.chocolate ?? snapshot.game.chocolate[index] ?? false,
          frosting: override?.frosting ?? snapshot.game.frosting[index] ?? 0,
          turtle: snapshot.game.level.turtles[index] === true,
          overlay: override?.overlay ?? snapshot.game.overlay[index] ?? 0,
          selected: snapshot.selected?.index === index && candy?.id === snapshot.selected.id,
          targeted: selectedBombColor !== null && !!candy && !candy.licorice && candy.special !== 'bomb' && candy.color === selectedBombColor,
          targetColor: selectedBombColor,
        }
        art.sync(state)
        currentCellLayers[index] = state
      })
    }
    function syncBoard(snapshot: PresentationSnapshot, snap: boolean): void {
      const initialLoad = !hasReconciled
      backdrop.sync()
      const ids = new Set<number>()
      for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
      for (const [id, sprite] of [...sprites]) {
        if (ids.has(id)) continue
        if (!snap && sprite.pendingRemoval) continue
        pendingAppearances.delete(id)
        cancelSpawn(sprite); cancelReveal(sprite); destroyBubble(sprite); sprite.art.destroy()
        sprites.delete(id); spriteCells.delete(id)
      }
      syncCells(snapshot)
      snapshot.game.board.forEach((candy, index) => {
        if (!candy) return
        const { x, y } = center(index)
        const existing = sprites.get(candy.id)
        const pending = snap ? undefined : pendingAppearances.get(candy.id)
        const authoritative: ArtSpec = { color: candy.color, special: candy.special, licorice: candy.licorice, temporary: candy.temporary }
        const displayed = existing && pending ? pending.previous : authoritative
        const nextKey = existing && pending ? pending.previousKey : appearanceKey(displayed)
        const creationDelay = snap ? undefined : pendingCreationDelays.get(candy.id)
        if (creationDelay !== undefined) pendingCreationDelays.delete(candy.id)
        let sprite = existing
        if (!sprite) {
          const art = new OccupantArt()
          art.container.position.set(x, snapshot.moving.has(candy.id) ? y - cellSize : y)
          const holding = !snap && !initialLoad && (columnHolds.has(index % size) || cellHolds.has(index))
          sprite = { occupantId: candy.id, art, appearanceKey: nextKey, displayed, ...(holding ? { hiddenByColumn: index % size } : {}) }
          sprites.set(candy.id, sprite)
          app.stage.addChild(art.container)
          sprite.art.sync(displayed)
          if (snap) {
            art.container.visible = true
          } else if (creationDelay !== undefined) {
            scheduleCreationReveal(sprite, creationDelay)
          } else if (holding) {
            art.container.visible = false
          } else if (!initialLoad && !snapshot.moving.has(candy.id) && !pending) {
            spawnPop(sprite, displayed.special !== undefined || displayed.temporary?.kind === 'wrapped')
          }
        } else {
          const container = sprite.art.container
          if (snap) {
            cancelSpawn(sprite)
            cancelReveal(sprite, true)
            destroyBubble(sprite)
            sprite.hiddenByColumn = undefined
            sprite.art.sync(authoritative)
            sprite.appearanceKey = appearanceKey(authoritative)
            sprite.displayed = authoritative
            container.visible = true
          } else {
            const previousKey = sprite.appearanceKey
            const upgraded = !initialLoad && !pending && nextKey !== previousKey && (displayed.special !== undefined || displayed.temporary?.kind === 'wrapped') && !snapshot.moving.has(candy.id) && !sprite.spawn && !gsap.isTweening(container) && !gsap.isTweening(container.scale)
            sprite.art.sync(displayed)
            sprite.appearanceKey = nextKey
            sprite.displayed = displayed
            if (upgraded && sprite.hiddenByColumn === undefined && !columnHolds.has(index % size) && !cellHolds.has(index) && !sprite.pendingRemoval) spawnPop(sprite, true)
          }
        }
        spriteCells.set(candy.id, index)
      })
      app.stage.setChildIndex(overLayer, app.stage.children.length - 1)
      app.stage.setChildIndex(crushLayer, app.stage.children.length - 1)
      for (const effect of effectLayers) app.stage.setChildIndex(effect, app.stage.children.length - 1)
      hasReconciled = true
    }
    releaseColumn = (column: number): void => {
      if (lifecycle.disposed) return
      for (const move of moves.values()) {
        const columns = moveColumns(move)
        if (!columns.includes(column)) continue
        if (move.pausedByColumn === column) {
          const other = columns.find(candidate => candidate !== column && columnHolds.has(candidate))
          move.pausedByColumn = other
          if (other === undefined && !move.driverPaused) move.timeline.resume()
        }
      }
      for (const sprite of sprites.values()) {
        if (sprite.hiddenByColumn !== column || sprite.creationPending) continue
        const container = sprite.art.container
        if (!container.parent) continue
        sprite.hiddenByColumn = undefined
        container.visible = true
        resetTransform(sprite.art)
        spawnPop(sprite, sprite.displayed.special !== undefined || sprite.displayed.temporary?.kind === 'wrapped')
      }
      if (latestSnapshot) syncBoard(latestSnapshot, false)
      scheduleRender()
    }
    const releaseCellHold = (cell: number, token: symbol): void => {
      const hold = cellHolds.get(cell)
      if (hold && hold.tokens.delete(token) && hold.tokens.size === 0) cellHolds.delete(cell)
      releaseColumnHold(cell % size, token)
      scheduleRender()
    }
    const restoreSnapshot = (snapshot: PresentationSnapshot, immediate: boolean): void => {
      syncBoard(snapshot, true)
      if (!immediate) return
      snapshot.game.board.forEach((candy, index) => {
        if (!candy) return
        const sprite = sprites.get(candy.id)
        if (!sprite) return
        const { x, y } = center(index)
        const container = sprite.art.container
        gsap.killTweensOf(container)
        gsap.killTweensOf(container.scale)
        container.position.set(x, y)
        resetTransform(sprite.art)
        container.visible = true
      })
      scheduleRender()
    }
    const snapCleanup = (): void => {
      for (const timeline of [...scheduleTimelines]) timeline.kill()
      scheduleTimelines.clear()
      for (const record of [...pendingRemovals]) {
        record.cancelled = true
        if (record.sprite.pendingRemoval === record) record.sprite.pendingRemoval = undefined
        pendingRemovals.delete(record)
      }
      cellHolds.clear()
      columnHolds.clear()
      for (const move of moves.values()) move.timeline.kill()
      moves.clear()
      for (const swap of activeSwaps) {
        swap.timeline.kill()
        resetTransform(swap.first.art)
        resetTransform(swap.second.art)
        destroyBubble(swap.first)
        destroyBubble(swap.second)
      }
      activeSwaps.clear()
      swappingIds.clear()
      layerTokens.clear()
      pendingLayerCells.clear()
      layerOverrides.clear()
      for (const tween of appearanceHandles) tween.kill()
      appearanceHandles.clear()
      pendingAppearances.clear()
      pendingCreationDelays.clear()
      cancelCrushes()
      if (latestSnapshot) restoreSnapshot(latestSnapshot, true)
      scheduleRender()
    }
    const handleMotionChange = (event: MediaQueryListEvent): void => {
      reducedMotion = event.matches
      if (!reducedMotion) {
        if (hintCells.length) startHintPulse()
        return
      }
      snapCleanup()
      killHintPulse()
      for (const index of hintCells) cellArts[index]?.setHintPulse(0.7)
      render()
    }
    motionQuery?.addEventListener('change', handleMotionChange)
    const spawnCrushDebris = (x: number, y: number, color: number, impact: number, occupantId: number, sprite: SpriteEntry): void => {
      if (lifecycle.disposed) return
      const container = new Container()
      container.position.set(x, y)
      const textures = getArtState().textures
      const debrisDuration = PRESENTATION_TIMING.crushDebrisSeconds
      const timeline = gsap.timeline({ onUpdate: scheduleRender })
      const starTexture = textures.get('effect-sparkle')
      const addStar = (starSize: number, delay: number, rotation: number): void => {
        if (starTexture) {
          const star = new Sprite(starTexture)
          star.anchor.set(0.5)
          const base = starSize / starTexture.width
          star.rotation = rotation
          star.scale.set(base * 0.3, base * 0.3)
          star.alpha = 0
          container.addChild(star)
          timeline.to(star, { alpha: 1, duration: 0.03, ease: 'power1.out' }, delay)
          timeline.to(star, { alpha: 0, duration: 0.25, ease: 'power1.in' }, delay + 0.04)
          timeline.to(star.scale, { x: base * 1.2, y: base * 1.2, duration: 0.11, ease: 'power2.out' }, delay)
          timeline.to(star.scale, { x: base * 0.45, y: base * 0.45, duration: 0.17, ease: 'power1.in' }, delay + 0.11)
        } else {
          const flash = new Graphics()
          flash.circle(0, 0, starSize * 0.28).fill({ color: 0xffffff, alpha: 1 })
          flash.alpha = 0.75
          container.addChild(flash)
          timeline.to(flash, { alpha: 0, duration: 0.18, ease: 'power1.out' }, delay)
        }
      }
      addStar(impact >= 1.3 ? 76 : 42, 0, 0)
      addStar(impact >= 1.3 ? 44 : 24, 0.015, Math.PI / 4)
      const fragmentTexture = textures.get('effect-fragment')
      const shardCount = compactEffects ? 4 : impact >= 1.3 ? 8 : 5
      for (let index = 0; index < shardCount; index++) {
        const angle = (((occupantId * 73 + index * 137) % 360) / 180 + 0.35) * Math.PI
        const distance = (24 + (occupantId * 31 + index * 53) % 26) * (impact >= 1.3 ? 1.25 : 1)
        const shardSize = (impact >= 1.3 ? 26 : 21) + (occupantId + index * 7) % 12
        const spin = (index % 2 === 0 ? 1 : -1) * (1.6 + (occupantId + index) % 5 * 0.35)
        const startRadius = 6
        const startX = Math.cos(angle) * startRadius
        const startY = Math.sin(angle) * startRadius
        const endX = Math.cos(angle) * distance
        const endY = Math.sin(angle) * distance + 20
        const delay = index * 0.005
        if (fragmentTexture) {
          const shard = new Sprite(fragmentTexture)
          shard.anchor.set(0.5)
          const base = shardSize / fragmentTexture.width
          shard.tint = color
          shard.position.set(startX, startY)
          shard.rotation = angle
          shard.scale.set(base * 1.35, base * 0.75)
          container.addChild(shard)
          timeline.to(shard, {
            x: endX,
            y: endY,
            rotation: angle + spin,
            duration: debrisDuration,
            ease: 'power2.out',
          }, delay)
          timeline.to(shard.scale, { x: base * 0.45, y: base * 0.35, duration: debrisDuration, ease: 'power1.in' }, delay)
          timeline.to(shard, { alpha: 0, duration: debrisDuration * 0.55, ease: 'power1.in' }, delay + debrisDuration * 0.45)
        } else {
          const radius = 5 + (occupantId + index * 7) % 4
          const shard = new Graphics()
          shard.poly([-radius, -radius * 0.5, radius * 0.7, -radius, radius, radius * 0.45, -radius * 0.25, radius * 0.9]).fill(color)
          shard.poly([-radius * 0.45, -radius * 0.35, radius * 0.25, -radius * 0.55, radius * 0.15, radius * 0.05]).fill({ color: 0xffffff, alpha: 0.55 })
          shard.position.set(startX, startY)
          shard.rotation = angle
          shard.scale.set(1.35, 0.7)
          container.addChild(shard)
          timeline.to(shard, { x: endX, y: endY, rotation: angle + spin, duration: debrisDuration, ease: 'power2.out' }, delay)
          timeline.to(shard.scale, { x: 0.35, y: 0.35, duration: debrisDuration, ease: 'power1.in' }, delay)
          timeline.to(shard, { alpha: 0, duration: debrisDuration * 0.55, ease: 'power1.in' }, delay + debrisDuration * 0.45)
        }
      }
      addStar(20, 0.06, Math.PI / 3)
      addStar(16, 0.12, -Math.PI / 5)
      const entry: CrushEntry = { container, timeline, occupantId, sprite }
      timeline.eventCallback('onComplete', () => { crushEntries.delete(entry); container.destroy({ children: true }); scheduleRender() })
      crushEntries.add(entry)
      crushLayer.addChild(container)
    }
    function beginCrush(sprite: SpriteEntry, container: Container, occupantId: number, impact: number, onReleased: () => void): void {
      if (lifecycle.disposed) {
        onReleased()
        return
      }
      cancelSpawn(sprite)
      if (sprite.reveal) {
        sprite.reveal.kill()
        sprite.reveal = undefined
      }
      sprite.creationPending = false
      gsap.killTweensOf(container)
      gsap.killTweensOf(container.scale)
      container.visible = true
      resetTransform(sprite.art)
      const color = crushColors[sprite.displayed.color] ?? 0xffffff
      const spin = ((occupantId * 37) % 100 / 100 - 0.5) * 0.35 * impact
      const windup = PRESENTATION_TIMING.crushWindupSeconds
      const collapse = PRESENTATION_TIMING.crushCollapseSeconds
      const peak = 1.05 * Math.min(1.15, impact)
      const origin = { x: container.x, y: container.y }
      destroyBubble(sprite)
      const entry: CrushEntry = {
        container,
        occupantId,
        sprite,
        timeline: gsap.timeline({
          onUpdate: scheduleRender,
          onComplete: () => {
            crushEntries.delete(entry)
            if (crushSprites.get(occupantId) === sprite) crushSprites.delete(occupantId)
            const pending = pendingAppearances.get(occupantId)
            if (pending && !sprites.has(occupantId)) pendingAppearances.delete(occupantId)
            container.destroy({ children: true })
            scheduleRender()
            onReleased()
          },
        }),
      }
      entry.timeline.to(container.scale, { x: peak, y: peak, duration: windup, ease: 'sine.out' }, 0)
      entry.timeline.to(container.scale, { x: 0.55, y: 0.55, duration: collapse, ease: 'power2.in' }, windup)
      entry.timeline.to(container, { alpha: 0, duration: collapse * 0.9, ease: 'power1.in' }, windup)
      entry.timeline.to(container, { rotation: spin, duration: windup + collapse, ease: 'power1.in' }, 0)
      entry.timeline.call(() => spawnCrushDebris(origin.x, origin.y, color, impact, occupantId, sprite), undefined, windup + collapse * 0.2)
      crushEntries.add(entry)
    }
    const triggerRemoval = (record: PendingRemoval): void => {
      if (record.cancelled || record.started) return
      const { sprite, occupantId, cell } = record
      if (lifecycle.disposed) {
        record.cancelled = true
        pendingRemovals.delete(record)
        if (sprite.pendingRemoval === record) sprite.pendingRemoval = undefined
        releaseCellHold(cell, record.token)
        return
      }
      record.started = true
      pendingRemovals.delete(record)
      if (sprite.pendingRemoval === record) sprite.pendingRemoval = undefined
      if (sprites.get(occupantId) === sprite) sprites.delete(occupantId)
      spriteCells.delete(occupantId)
      crushSprites.set(occupantId, sprite)
      if (sprite.hiddenByColumn === cell % size) sprite.hiddenByColumn = undefined
      crushLayer.addChild(sprite.art.container)
      beginCrush(sprite, sprite.art.container, occupantId, record.impactScale, () => releaseCellHold(cell, record.token))
    }
    const cancelPendingRemoval = (record: PendingRemoval): void => {
      if (record.cancelled || record.started) return
      record.cancelled = true
      pendingRemovals.delete(record)
      if (record.sprite.pendingRemoval === record) record.sprite.pendingRemoval = undefined
      releaseCellHold(record.cell, record.token)
    }
    const applyConversionAppearance = (occupantId: number, pending: PendingAppearance): void => {
      if (pendingAppearances.get(occupantId) !== pending) return
      pendingAppearances.delete(occupantId)
      if (lifecycle.disposed) return
      const sprite = sprites.get(occupantId) ?? crushSprites.get(occupantId)
      if (!sprite) {
        scheduleRender()
        return
      }
      cancelSpawn(sprite)
      sprite.appearanceKey = pending.targetKey
      sprite.displayed = pending.target
      sprite.art.sync(pending.target)
      const container = sprite.art.container
      const active = sprites.get(occupantId) === sprite
      if (active && container.parent !== null && container.visible && !sprite.pendingRemoval && sprite.hiddenByColumn === undefined && !crushSprites.has(occupantId)) {
        resetTransform(sprite.art)
        spawnPop(sprite, true)
      }
      scheduleRender()
    }
    const host: PresentationHost = {
      reconcile(snapshot: PresentationSnapshot) {
        latestSnapshot = snapshot
        syncBoard(snapshot, false)
        render()
      },
      snapOccupant(occupantId, cell) {
        if (scheduleTimelines.size > 0 || pendingRemovals.size > 0 || cellHolds.size > 0 || columnHolds.size > 0 || crushEntries.size > 0 || layerTokens.size > 0 || layerOverrides.size > 0 || pendingAppearances.size > 0 || appearanceHandles.size > 0 || pendingCreationDelays.size > 0 || moves.size > 0 || activeSwaps.size > 0) snapCleanup()
        else pendingAppearances.delete(occupantId)
        const sprite = sprites.get(occupantId)
        if (!sprite) return
        cancelSpawn(sprite)
        cancelReveal(sprite)
        destroyBubble(sprite)
        sprite.hiddenByColumn = undefined
        sprite.art.container.visible = true
        const { x, y } = center(cell)
        gsap.killTweensOf(sprite.art.container)
        gsap.killTweensOf(sprite.art.container.scale)
        sprite.art.container.position.set(x, y)
        resetTransform(sprite.art)
        render()
      },
      animateOccupant(occupantId, cell, duration, onComplete) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return null
        const { x, y } = center(cell)
        const container = sprite.art.container
        const distance = Math.hypot(container.x - x, container.y - y)
        if (distance <= 0.5) return null
        cancelSpawn(sprite)
        resetTransform(sprite.art)
        const sourceColumn = Math.max(0, Math.min(size - 1, Math.floor(container.x / cellSize)))
        const destColumn = cell % size
        const heldColumn = [sourceColumn, destColumn].find(column => columnHolds.has(column))
        const falling = y > container.y + 1
        const timeline = gsap.timeline({ paused: heldColumn !== undefined, onUpdate: scheduleRender })
        const move: MoveEntry = { occupantId, sourceColumn, destCell: cell, timeline, driverPaused: false }
        if (heldColumn !== undefined) move.pausedByColumn = heldColumn
        moves.set(occupantId, move)
        timeline.to(container, { x, y, duration, ease: falling ? 'none' : 'power2.out' }, 0)
        timeline.eventCallback('onComplete', () => {
          if (moves.get(occupantId) === move) moves.delete(occupantId)
          resetTransform(sprite.art)
          scheduleRender()
          onComplete()
        })
        return {
          pause: () => { move.driverPaused = true; timeline.pause() },
          resume: () => { move.driverPaused = false; if (move.pausedByColumn === undefined) timeline.resume() },
          cancel: () => {
            if (moves.get(occupantId) === move) moves.delete(occupantId)
            timeline.kill()
            resetTransform(sprite.art)
          },
        }
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        cancelSpawn(first)
        cancelSpawn(second)
        resetTransform(first.art)
        resetTransform(second.art)
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const firstContainer = first.art.container, secondContainer = second.art.container
        const swapBubbles = [first, second].map(sprite => {
          const bubble = ensureBubble(sprite)
          gsap.killTweensOf(bubble)
          bubble.visible = true
          bubble.alpha = 0
          bubble.scale.set(0.86, 0.86)
          return bubble
        })
        const total = event.accepted ? swapDuration : invalidNudge + invalidReturn
        const swapRecord: { timeline: gsap.core.Timeline; first: SpriteEntry; second: SpriteEntry } = { timeline: gsap.timeline(), first, second }
        const cleanup = (): void => {
          activeSwaps.delete(swapRecord)
          swappingIds.delete(event.command.first.id)
          swappingIds.delete(event.command.second.id)
          resetTransform(first.art)
          resetTransform(second.art)
          destroyBubble(first)
          destroyBubble(second)
          scheduleRender()
        }
        const timeline = swapRecord.timeline
        timeline.eventCallback('onUpdate', scheduleRender)
        timeline.eventCallback('onComplete', () => {
          cleanup()
          onComplete()
        })
        timeline.to(swapBubbles, { alpha: 0.86, duration: Math.min(0.06, total * 0.25), ease: 'power1.out' }, 0)
        for (const bubble of swapBubbles) timeline.to(bubble.scale, { x: 1, y: 1, duration: Math.min(0.1, total * 0.4), ease: 'back.out(2)' }, 0)
        if (event.accepted) {
          timeline.to(swapBubbles, { alpha: 0, duration: swapDuration * 0.25, ease: 'power1.in' }, swapDuration * 0.75)
          timeline.to(firstContainer, { x: firstOther.x, y: firstOther.y, duration: swapDuration, ease: 'power2.inOut' }, 0)
          timeline.to(secondContainer, { x: secondOther.x, y: secondOther.y, duration: swapDuration, ease: 'power2.inOut' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1.03, y: 1.03, duration: swapDuration * 0.4, ease: 'power1.out' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1, y: 1, duration: swapDuration * 0.6, ease: 'power1.inOut' }, swapDuration * 0.4)
        } else {
          const dx = (firstOther.x - firstHome.x) * 0.22
          const dy = (firstOther.y - firstHome.y) * 0.22
          timeline.to(firstContainer, { x: firstHome.x + dx, y: firstHome.y + dy, duration: invalidNudge, ease: 'power2.out' }, 0)
          timeline.to(secondContainer, { x: secondHome.x - dx, y: secondHome.y - dy, duration: invalidNudge, ease: 'power2.out' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1.04, y: 0.96, duration: invalidNudge, ease: 'power1.out' }, 0)
          timeline.to(firstContainer, { x: firstHome.x, y: firstHome.y, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to(secondContainer, { x: secondHome.x, y: secondHome.y, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1, y: 1, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          // Bubbles persist through the nudge and return, fading out only as the return ends.
          timeline.to(swapBubbles, { alpha: 0, duration: invalidReturn * 0.35, ease: 'power1.in' }, invalidNudge + invalidReturn * 0.65)
        }
        activeSwaps.add(swapRecord)
        swappingIds.add(event.command.first.id)
        swappingIds.add(event.command.second.id)
        return {
          pause: () => { timeline.pause() },
          resume: () => { timeline.resume() },
          cancel: () => { timeline.kill(); cleanup() },
        }
      },
      showEffect(event: PresentationEffectEvent, onComplete, delay = 0, appearanceDelay?: number, cellDelays?: ReadonlyMap<number, number>) {
        const effectDelay = delay
        const ownedTimelines = new Set<gsap.core.Timeline>()
        const ownedRemovals: PendingRemoval[] = []
        const ownedLayerTokens: symbol[] = []
        let removalTimeline: gsap.core.Timeline | null = null
        let layerTimeline: gsap.core.Timeline | null = null
        let appearanceTween: gsap.core.Tween | null = null
        let ownedPending: PendingAppearance | null = null
        let ownedOccupantId: number | null = null
        let playedContainer: Container | null = null
        let finished = false

        const scheduleRemoval = (occupantId: number, cell: number, impactDelay: number, impactScale: number): void => {
          const sprite = sprites.get(occupantId)
          if (!sprite || sprite.pendingRemoval) return
          const token = Symbol(`hold-${occupantId}`)
          acquireCellHold(cell, token)
          const record: PendingRemoval = { occupantId, cell, sprite, token, impactScale, started: false, cancelled: false }
          sprite.pendingRemoval = record
          pendingRemovals.add(record)
          ownedRemovals.push(record)
          if (impactDelay <= 0) {
            triggerRemoval(record)
            return
          }
          let activeTimeline = removalTimeline
          if (!activeTimeline) {
            activeTimeline = gsap.timeline({ onUpdate: scheduleRender })
            activeTimeline.eventCallback('onComplete', () => { scheduleTimelines.delete(activeTimeline!) })
            scheduleTimelines.add(activeTimeline)
            ownedTimelines.add(activeTimeline)
            removalTimeline = activeTimeline
          }
          activeTimeline.call(() => triggerRemoval(record), undefined, impactDelay)
        }
        // Board blocker layers (jelly/frosting/chocolate/overlay) follow damage
        // impact times; HUD score/objectives stay authoritative and immediate.
        // This is a presentation boundary only, never gameplay gating.
        const stageLayers = (layers: readonly Readonly<{ index: number; jelly: number; frosting: number; chocolate: boolean; overlay: number }>[]): void => {
          for (const layer of layers) {
            const index = layer.index
            if (!Number.isInteger(index) || index < 0 || index >= size * size) continue
            const impactDelay = effectDelay + (cellDelays?.get(index) ?? 0)
            const values: LayerOverride = { jelly: layer.jelly, frosting: layer.frosting, chocolate: layer.chocolate, overlay: layer.overlay }
            if (impactDelay <= 0) {
              if (pendingLayerCells.has(index)) {
                layerOverrides.set(index, values)
                if (latestSnapshot) syncCells(latestSnapshot)
              } else {
                layerOverrides.delete(index)
              }
              continue
            }
            if (!layerOverrides.has(index)) {
              const current = currentCellLayers[index] ?? EMPTY_CELL_LAYERS
              layerOverrides.set(index, { jelly: current.jelly, frosting: current.frosting, chocolate: current.chocolate, overlay: current.overlay })
            }
            const token = Symbol(`layer-${index}`)
            layerTokens.set(token, index)
            let set = pendingLayerCells.get(index)
            if (!set) {
              set = new Set()
              pendingLayerCells.set(index, set)
            }
            set.add(token)
            ownedLayerTokens.push(token)
            let activeTimeline = layerTimeline
            if (!activeTimeline) {
              activeTimeline = gsap.timeline({ onUpdate: scheduleRender })
              activeTimeline.eventCallback('onComplete', () => { scheduleTimelines.delete(activeTimeline!) })
              scheduleTimelines.add(activeTimeline)
              ownedTimelines.add(activeTimeline)
              layerTimeline = activeTimeline
            }
            activeTimeline.call(() => {
              if (layerTokens.get(token) === undefined) return
              layerOverrides.set(index, values)
              releaseLayerToken(token)
              if (latestSnapshot) syncCells(latestSnapshot)
              scheduleRender()
            }, undefined, impactDelay)
          }
        }

        if (event.kind === 'creation') pendingCreationDelays.set(event.occupantId, effectDelay)
        if (event.kind === 'damage') {
          const impactScale = event.cause
            ? event.cause.special === 'bomb' ? 1.35 : event.cause.special === 'wrapped' ? 1.22 : 1.12
            : 1
          for (const occupantId of event.removedIds) {
            const cell = spriteCells.get(occupantId)
            if (cell === undefined) continue
            scheduleRemoval(occupantId, cell, effectDelay + (cellDelays?.get(cell) ?? 0), impactScale)
          }
          if (event.layers?.length) stageLayers(event.layers)
        }
        if (event.kind === 'conversion') {
          const sprite = sprites.get(event.occupantId) ?? crushSprites.get(event.occupantId)
          const boardCandy = latestSnapshot?.game.board.find(candy => candy?.id === event.occupantId)
          const previous: ArtSpec = sprite
            ? { ...sprite.displayed }
            : boardCandy
              ? { color: boardCandy.color, special: boardCandy.special, licorice: boardCandy.licorice, temporary: boardCandy.temporary }
              : { color: event.color }
          const target: ArtSpec = { color: event.color, special: event.special }
          const pending: PendingAppearance = { previous, previousKey: appearanceKey(previous), target, targetKey: appearanceKey(target) }
          pendingAppearances.set(event.occupantId, pending)
          ownedPending = pending
          ownedOccupantId = event.occupantId
          const appearanceDelaySeconds = Math.max(0, appearanceDelay ?? effectDelay)
          const apply = (): void => {
            if (appearanceTween) {
              appearanceHandles.delete(appearanceTween)
              appearanceTween = null
            }
            applyConversionAppearance(event.occupantId, pending)
          }
          if (appearanceDelaySeconds <= 0) apply()
          else {
            appearanceTween = gsap.delayedCall(appearanceDelaySeconds, apply)
            appearanceHandles.add(appearanceTween)
          }
        }

        const cellColor = new Map<number, number>()
        for (const [id, cell] of spriteCells) {
          const sprite = sprites.get(id) ?? crushSprites.get(id)
          if (!sprite) continue
          const hex = crushColors[sprite.displayed.color]
          if (hex !== undefined) cellColor.set(cell, hex)
        }
        const finish = (): void => {
          if (finished) return
          finished = true
          if (playedContainer) {
            effectLayers.delete(playedContainer)
            playedContainer.destroy({ children: true })
            playedContainer = null
          }
          if (event.kind === 'creation' && pendingCreationDelays.get(event.occupantId) === effectDelay) pendingCreationDelays.delete(event.occupantId)
          scheduleRender()
          onComplete()
        }
        const playback = createBoardEffect(event, { extent, gridSize: size, center, colorAt: cell => cellColor.get(cell) }, scheduleRender, finish, effectDelay, cellDelays)
        playedContainer = playback.container
        effectLayers.add(playback.container)
        app.stage.addChild(playback.container)
        const pauseOwned = (): void => {
          for (const timeline of ownedTimelines) timeline.pause()
          appearanceTween?.pause()
        }
        const resumeOwned = (): void => {
          for (const timeline of ownedTimelines) timeline.resume()
          appearanceTween?.resume()
        }
        const cancelOwned = (): void => {
          finished = true
          if (playedContainer) {
            effectLayers.delete(playedContainer)
            playedContainer.destroy({ children: true })
            playedContainer = null
          }
          if (event.kind === 'creation' && pendingCreationDelays.get(event.occupantId) === effectDelay) pendingCreationDelays.delete(event.occupantId)
          if (appearanceTween) {
            appearanceHandles.delete(appearanceTween)
            appearanceTween.kill()
            appearanceTween = null
          }
          if (ownedPending && ownedOccupantId !== null && pendingAppearances.get(ownedOccupantId) === ownedPending) pendingAppearances.delete(ownedOccupantId)
          for (const timeline of ownedTimelines) {
            timeline.kill()
            scheduleTimelines.delete(timeline)
          }
          ownedTimelines.clear()
          for (const record of ownedRemovals) if (!record.started) cancelPendingRemoval(record)
          for (const token of ownedLayerTokens) releaseLayerToken(token)
          if (latestSnapshot) syncCells(latestSnapshot)
          scheduleRender()
        }
        return {
          pause: () => { playback.pause(); pauseOwned() },
          resume: () => { playback.resume(); resumeOwned() },
          cancel: () => { playback.cancel(); cancelOwned() },
        }
      },
      cueSound(sound, delay, onComplete) {
        if (lifecycle.disposed) {
          onComplete()
          return null
        }
        let cancelled = false
        let cue: gsap.core.Tween | null = null
        const play = (): void => {
          if (cue) {
            pendingSoundCues.delete(cue)
            cue = null
          }
          if (cancelled || lifecycle.disposed) {
            if (!cancelled) onComplete()
            return
          }
          scheduleRender()
          try {
            latestRef.current.onPresentationSound?.(sound)
          } catch {
            /* Audio failure must never block presentation. */
          }
          scheduleRender()
          onComplete()
        }
        cue = gsap.delayedCall(Math.max(0, delay), play)
        pendingSoundCues.add(cue)
        return {
          pause: () => { cue?.pause() },
          resume: () => { cue?.resume() },
          cancel: () => {
            cancelled = true
            if (cue) {
              pendingSoundCues.delete(cue)
              cue.kill()
              cue = null
            }
          },
        }
      },
      terminalPresented(attempt, status) {
        latestRef.current.onTerminalPresented(attempt, status)
      },
    }
    function referenceAt(index: number): OccupantReference | null {
      const { game, moving } = latestRef.current
      const candy = game.board[index]
      if (game.status !== 'playing' || !candy || isTemporaryWrapped(candy) || moving.has(candy.id) || game.overlay[index]) return null
      if (cellHolds.has(index) || columnHolds.has(index % size) || moves.has(candy.id) || swappingIds.has(candy.id)) return null
      const sprite = sprites.get(candy.id)
      if (!sprite || sprite.pendingRemoval || sprite.hiddenByColumn !== undefined || sprite.creationPending) return null
      if (spriteCells.get(candy.id) !== index) return null
      const container = sprite.art.container
      if (!container.visible || !container.parent) return null
      const { x, y } = center(index)
      if (Math.hypot(container.x - x, container.y - y) > cellSize / 2) return null
      return { index, id: candy.id }
    }
    const unsubscribeArt = subscribeArt(() => updateRef.current?.())
    void preloadArt()
    void (async () => {
      try { await app.init({ width: extent, height: extent, background: 0x4b3e66, antialias: true, autoStart: false, sharedTicker: false }) } catch (error) { if (!lifecycle.disposed) element.textContent = 'Renderer initialization failed: ' + String(error); return }
      initialized = true
      if (lifecycle.disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas); app.canvas.style.width = '100%'; app.canvas.style.touchAction = 'none'; app.canvas.style.display = 'block'
      app.stage.addChild(backdrop.container, underLayer, overLayer, crushLayer)
      for (const art of cellArts) { underLayer.addChild(art.under); overLayer.addChild(art.over) }
      app.stage.eventMode = 'static'; app.stage.hitArea = new Rectangle(0, 0, extent, extent)
      type DragOrigin = { x: number; y: number; reference: OccupantReference; pointerId: number }
      let origin: DragOrigin | null = null
      const dragTarget = (start: DragOrigin, x: number, y: number): OccupantReference | null => {
        const dx = x - start.x, dy = y - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < dragThreshold) return null
        const horizontal = Math.abs(dx) >= Math.abs(dy)
        const index = start.reference.index + (horizontal ? Math.sign(dx) : Math.sign(dy) * size)
        if (index < 0 || index >= size * size || (horizontal && Math.floor(index / size) !== Math.floor(start.reference.index / size))) return null
        return referenceAt(index)
      }
      const releasePointer = (pointerId: number) => { try { app.canvas.releasePointerCapture(pointerId) } catch { /* capture may not exist on synthetic input */ } }
      const finishDrag = (pointerId: number, x: number, y: number, allowPress: boolean): void => {
        if (!origin || origin.pointerId !== pointerId) return
        const start = origin
        origin = null
        releasePointer(pointerId)
        const second = dragTarget(start, x, y)
        if (second) { latestRef.current.onSwap({ first: start.reference, second }); return }
        if (allowPress && Math.max(Math.abs(x - start.x), Math.abs(y - start.y)) < dragThreshold) latestRef.current.onPress(start.reference)
      }
      app.stage.on('pointerdown', event => {
        const { x, y } = event.global
        if (origin || x < 0 || y < 0 || x >= extent || y >= extent) return
        const reference = referenceAt(Math.floor(y / cellSize) * size + Math.floor(x / cellSize))
        if (!reference) return
        origin = { x, y, reference, pointerId: event.pointerId }
        try { app.canvas.setPointerCapture(event.pointerId) } catch { /* ignore capture failure */ }
      })
      app.stage.on('pointermove', event => {
        if (!origin || origin.pointerId !== event.pointerId) return
        const second = dragTarget(origin, event.global.x, event.global.y)
        if (!second) return
        const start = origin
        origin = null
        releasePointer(event.pointerId)
        latestRef.current.onSwap({ first: start.reference, second })
      })
      app.stage.on('pointerup', event => { finishDrag(event.pointerId, event.global.x, event.global.y, true) })
      app.stage.on('pointerupoutside', event => { finishDrag(event.pointerId, event.global.x, event.global.y, false) })
      app.stage.on('pointercancel', event => { if (origin?.pointerId === event.pointerId) { origin = null; releasePointer(event.pointerId) } })
      const created = new PresentationDriver(host)
      if (isPageSuspended()) created.suspend()
      driver = created
      setActivePresentationDriver(created)
      updateRef.current = () => {
        const current = latestRef.current
        created.update({ generation: current.attempt, log: current.presentation, snapshot: { game: current.game, moving: current.moving, selected: current.selected } })
        scheduleHint()
      }
      updateRef.current()
    })()
    return () => {
      lifecycle.disposed = true
      if (hintTimer !== null) {
        window.clearTimeout(hintTimer)
        hintTimer = null
      }
      killHintPulse()
      for (const index of hintCells) cellArts[index]?.setHinted(false)
      hintCells = []
      motionQuery?.removeEventListener('change', handleMotionChange)
      unsubscribeArt()
      if (driver) {
        if (getActivePresentationDriver() === driver) setActivePresentationDriver(null)
        driver.dispose()
      }
      updateRef.current = null
      for (const cue of pendingSoundCues) cue.kill()
      pendingSoundCues.clear()
      for (const effect of effectLayers) effect.destroy({ children: true })
      effectLayers.clear()
      for (const timeline of scheduleTimelines) timeline.kill()
      scheduleTimelines.clear()
      for (const tween of appearanceHandles) tween.kill()
      appearanceHandles.clear()
      for (const record of pendingRemovals) {
        record.cancelled = true
        if (record.sprite.pendingRemoval === record) record.sprite.pendingRemoval = undefined
      }
      pendingRemovals.clear()
      cellHolds.clear()
      columnHolds.clear()
      for (const move of moves.values()) move.timeline.kill()
      moves.clear()
      for (const swap of activeSwaps) swap.timeline.kill()
      activeSwaps.clear()
      swappingIds.clear()
      cancelCrushes()
      layerOverrides.clear()
      pendingLayerCells.clear()
      layerTokens.clear()
      for (const sprite of sprites.values()) { cancelSpawn(sprite); cancelReveal(sprite); destroyBubble(sprite); sprite.art.destroy() }
      sprites.clear()
      spriteCells.clear()
      pendingCreationDelays.clear()
      pendingAppearances.clear()
      if (initialized) app.destroy(true, { children: true })
      else { backdrop.destroy(); for (const art of cellArts) art.destroy() }
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
