import { gsap } from 'gsap'
import { Application, Container, Graphics, Rectangle, Text } from 'pixi.js'

import { preloadArt, subscribeArt } from '../assets/art-loader'
import type { EffectId } from '../assets/manifest'
import { BoardBackdrop, type BoardMarker, type CandyAppearance, CellLayerArt, type CellLayerState, EMPTY_CELL_LAYERS, OccupantArt } from '../assets/pixi-art'
import { createBoardEffect } from '../assets/pixi-effects'
import { type Color, type Game, size } from '../domain/core'
import type { OccupantReference } from '../domain/interaction'
import type { RecordedAppearance, RecordedOccupant, RecordingHud, RecordingState } from '../domain/recording'
import { bombTargetColor } from '../domain/special-effects'
import type { PlanOperation, PresentationPlan } from './plan'
import type { PresentationRenderer, RendererHandle } from './player'
import { PRESENTATION_TIMING } from './timing'

const cellSize = 64
const extent = size * cellSize
const crushColors: Readonly<Record<Color, number>> = {
  red: 0xe83c53,
  blue: 0x3297ee,
  green: 0x45b953,
  yellow: 0xffd13b,
  purple: 0xa450d7,
  orange: 0xff922f,
}

type MutableOccupant = {
  id: number
  cell: number
  appearance: RecordedAppearance
}

type MutableState = {
  occupants: Map<number, MutableOccupant>
  layers: { jelly: number[]; frosting: number[]; chocolate: boolean[]; overlay: number[] }
  hud: RecordingHud
}

function toArtAppearance(appearance: RecordedAppearance): CandyAppearance {
  return {
    color: appearance.color,
    ...(appearance.special ? { special: appearance.special } : {}),
    ...(appearance.licorice ? { licorice: true } : {}),
    ...(appearance.temporary === 'wrapped'
      ? { temporary: { kind: 'wrapped' as const, countdown: 0, radius: 1, sourceId: 0, createdTick: 0, causes: [] } }
      : {}),
  }
}

type SpriteEntry = {
  occupantId: number
  cell: number
  art: OccupantArt
  appearance: RecordedAppearance
  appearanceKey: string
  removing: boolean
  popHandle: RendererHandle | null
}

type TrackedHandle = Readonly<{ handle: RendererHandle; release: () => void }>

export type PixiStageHost = Readonly<{
  getGame: () => Game
  getSelected: () => OccupantReference | null
  onSound?: (sound: EffectId) => void
}>

export type SceneSpriteSnapshot = Readonly<{
  occupantId: number
  cell: number
  x: number
  y: number
  visible: boolean
  alpha: number
  scaleX: number
  scaleY: number
  appearanceKey: string
  layer: 'board' | 'crush'
}>

export type SceneSnapshot = Readonly<{
  sprites: readonly SceneSpriteSnapshot[]
  cellLayers: readonly CellLayerState[]
  effectContainers: number
  boardChildren: number
  crushChildren: number
  busyOccupants: readonly number[]
  activeHandles: number
  state: RecordingState
}>

export type PixiStage = Readonly<{
  app: Application
  renderer: PresentationRenderer
  inspect: () => SceneSnapshot
  canSelect: (index: number, id: number) => boolean
  setHinted: (indices: readonly number[], hinted: boolean) => void
  setHintPulse: (indices: readonly number[], value: number) => void
  refresh: () => void
  renderNow: () => void
  dispose: () => void
}>

export function appearanceKey(appearance: RecordedAppearance): string {
  return `${appearance.color}:${appearance.special ?? ''}:${appearance.licorice ?? false}:${appearance.temporary ?? ''}`
}

export function cloneRecordingState(state: RecordingState): RecordingState {
  return {
    occupants: state.occupants.map(occupant => ({ ...occupant, appearance: { ...occupant.appearance } })),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function mutableFrom(state: RecordingState): MutableState {
  return {
    occupants: new Map(state.occupants.map(occupant => [occupant.id, { ...occupant, appearance: { ...occupant.appearance } }])),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function recordingFrom(state: MutableState): RecordingState {
  return {
    occupants: [...state.occupants.values()].map(occupant => ({ ...occupant, appearance: { ...occupant.appearance } })).sort((first, second) => first.id - second.id),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function center(index: number): Readonly<{ x: number; y: number }> {
  return { x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 }
}

class PixiSceneRenderer implements PresentationRenderer {
  private readonly app: Application
  private readonly host: PixiStageHost
  private readonly boardLayer = new Container()
  private readonly crushLayer = new Container()
  private readonly effectLayer = new Container()
  private readonly underLayer = new Container()
  private readonly overLayer = new Container()
  private readonly backdrop = new BoardBackdrop(extent)
  private readonly cellArts: CellLayerArt[]
  private readonly currentCellLayers: CellLayerState[]
  private readonly sprites = new Map<number, SpriteEntry>()
  private readonly busy = new Set<number>()
  private readonly handles = new Set<RendererHandle>()
  private stateData: MutableState
  private disposed = false
  private renderQueued = false

  constructor(app: Application, host: PixiStageHost, initial: RecordingState) {
    this.app = app
    this.host = host
    this.stateData = mutableFrom(initial)
    this.cellArts = Array.from({ length: size * size }, (_, index) => new CellLayerArt(index % size * cellSize, Math.floor(index / size) * cellSize, cellSize))
    this.currentCellLayers = Array.from({ length: size * size }, () => EMPTY_CELL_LAYERS)
    this.app.stage.addChild(this.backdrop.container, this.underLayer, this.boardLayer, this.overLayer, this.crushLayer, this.effectLayer)
    for (const art of this.cellArts) {
      this.underLayer.addChild(art.under)
      this.overLayer.addChild(art.over)
    }
    this.syncSprites()
    this.syncCells()
    this.scheduleRender()
  }

  setState(state: RecordingState): void {
    if (this.disposed) return
    this.cancelActive()
    this.clearSprites()
    this.stateData = mutableFrom(state)
    this.syncSprites()
    this.backdrop.sync()
    this.syncCells()
    this.scheduleRender()
  }

  applyState(state: RecordingState): void {
    if (this.disposed) return
    this.cancelActive()
    this.clearSprites()
    this.stateData = mutableFrom(state)
    this.syncSprites()
    this.backdrop.sync()
    this.syncCells()
    this.renderNow()
  }

  execute(operation: PlanOperation): RendererHandle | null {
    if (this.disposed) return null
    switch (operation.kind) {
      case 'swap': return this.executeSwap(operation)
      case 'move': return this.executeMove(operation)
      case 'spawn': return this.executeSpawn(operation)
      case 'creation': return this.executeCreation(operation)
      case 'conversion': return this.executeConversion(operation)
      case 'clear': return this.executeClear(operation)
      case 'layer':
        this.applyLayer(operation.event)
        this.syncCells()
        this.scheduleRender()
        return null
      case 'hud':
        this.stateData.hud = {
          score: operation.event.score,
          moves: operation.event.moves,
          remaining: operation.event.remaining,
          status: operation.event.status,
        }
        return null
      case 'sugarCrush': return this.executeSugarCrush(operation)
      case 'effect': return this.executeEffect(operation)
    }
  }

  cueSound(sound: EffectId): void {
    if (this.disposed) return
    try {
      this.host.onSound?.(sound)
    } catch {
      /* Audio failure must never block presentation. */
    }
  }

  state(): RecordingState {
    return recordingFrom(this.stateData)
  }

  refresh(): void {
    if (this.disposed) return
    this.backdrop.sync()
    for (const sprite of this.sprites.values()) {
      sprite.art.sync(toArtAppearance(sprite.appearance))
      sprite.appearanceKey = appearanceKey(sprite.appearance)
    }
    this.syncCells()
    this.scheduleRender()
  }

  setHinted(indices: readonly number[], hinted: boolean): void {
    if (this.disposed) return
    for (const index of indices) this.cellArts[index]?.setHinted(hinted)
    this.scheduleRender()
  }

  setHintPulse(indices: readonly number[], value: number): void {
    if (this.disposed) return
    for (const index of indices) this.cellArts[index]?.setHintPulse(value)
    this.scheduleRender()
  }

  canSelect(index: number, id: number): boolean {
    if (this.disposed || index < 0 || index >= size * size) return false
    const sprite = this.sprites.get(id)
    if (!sprite || sprite.removing || this.busy.has(id) || sprite.cell !== index) return false
    const container = sprite.art.container
    if (!container.parent || !container.visible) return false
    const point = center(index)
    return Math.hypot(container.x - point.x, container.y - point.y) <= cellSize / 2
  }

  inspect(): SceneSnapshot {
    const sprites: SceneSpriteSnapshot[] = []
    for (const sprite of this.sprites.values()) {
      const container = sprite.art.container
      sprites.push({
        occupantId: sprite.occupantId,
        cell: sprite.cell,
        x: container.x,
        y: container.y,
        visible: container.visible,
        alpha: container.alpha,
        scaleX: container.scale.x,
        scaleY: container.scale.y,
        appearanceKey: sprite.appearanceKey,
        layer: container.parent === this.crushLayer ? 'crush' : 'board',
      })
    }
    return {
      sprites: sprites.sort((first, second) => first.occupantId - second.occupantId),
      cellLayers: this.currentCellLayers.map(layer => ({ ...layer })),
      effectContainers: this.effectLayer.children.length,
      boardChildren: this.boardLayer.children.length,
      crushChildren: this.crushLayer.children.length,
      busyOccupants: [...this.busy].sort((first, second) => first - second),
      activeHandles: this.handles.size,
      state: this.state(),
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelActive()
    this.clearSprites()
    this.backdrop.destroy()
    for (const art of this.cellArts) art.destroy()
  }

  scheduleRender = (): void => {
    if (this.disposed) return
    if (this.renderQueued) return
    this.renderQueued = true
    queueMicrotask(() => {
      this.renderQueued = false
      if (!this.disposed) this.app.render()
    })
  }

  renderNow(): void {
    if (!this.disposed) this.app.render()
  }

  private track(handle: RendererHandle): TrackedHandle {
    let active = true
    const tracked: RendererHandle = {
      pause: () => { if (active) handle.pause() },
      resume: () => { if (active) handle.resume() },
      cancel: () => {
        if (!active) return
        active = false
        this.handles.delete(tracked)
        handle.cancel()
      },
    }
    this.handles.add(tracked)
    return {
      handle: tracked,
      release: () => {
        if (!active) return
        active = false
        this.handles.delete(tracked)
      },
    }
  }

  private cancelActive(): void {
    for (const handle of [...this.handles]) handle.cancel()
    this.handles.clear()
    this.busy.clear()
  }

  private clearSprites(): void {
    for (const sprite of this.sprites.values()) {
      gsap.killTweensOf(sprite.art.container)
      gsap.killTweensOf(sprite.art.container.scale)
      sprite.art.destroy()
    }
    this.sprites.clear()
  }

  private syncSprites(): void {
    for (const occupant of this.stateData.occupants.values()) this.createSprite(occupant, true)
  }

  private createSprite(occupant: RecordedOccupant, visible: boolean): SpriteEntry {
    const existing = this.sprites.get(occupant.id)
    if (existing) {
      existing.popHandle?.cancel()
      gsap.killTweensOf(existing.art.container)
      gsap.killTweensOf(existing.art.container.scale)
      existing.art.destroy()
      this.sprites.delete(occupant.id)
    }
    const art = new OccupantArt()
    const point = center(occupant.cell)
    art.container.position.set(point.x, point.y)
    art.sync(toArtAppearance(occupant.appearance))
    art.container.visible = visible
    this.boardLayer.addChild(art.container)
    const sprite: SpriteEntry = {
      occupantId: occupant.id,
      cell: occupant.cell,
      art,
      appearance: { ...occupant.appearance },
      appearanceKey: appearanceKey(occupant.appearance),
      removing: false,
      popHandle: null,
    }
    this.sprites.set(occupant.id, sprite)
    return sprite
  }

  private syncCells(): void {
    const game = this.host.getGame()
    const topology = game.level.topology
    const selected = this.host.getSelected()
    const selectedOccupant = selected ? this.stateData.occupants.get(selected.id) : undefined
    const selectedBombColor = selected && selectedOccupant?.appearance.special === 'bomb' ? bombTargetColor(game) : null
    const entrances = new Set<number>()
    const exits = new Set<number>()
    for (const edge of topology.edges) {
      if (edge.kind === 'portal') {
        entrances.add(edge.source)
        exits.add(edge.destination)
      }
    }
    const occupantsByCell = new Map<number, RecordedOccupant>()
    for (const occupant of this.stateData.occupants.values()) occupantsByCell.set(occupant.cell, occupant)
    for (let index = 0; index < size * size; index++) {
      const art = this.cellArts[index]
      if (!art) continue
      const playable = topology.playable[index] === true
      if (!playable) {
        art.sync(EMPTY_CELL_LAYERS)
        this.currentCellLayers[index] = EMPTY_CELL_LAYERS
        continue
      }
      const occupant = occupantsByCell.get(index)
      let marker: BoardMarker = 'none'
      if (entrances.has(index)) marker = 'portal-entrance'
      else if (exits.has(index)) marker = 'portal-exit'
      const state: CellLayerState = {
        playable: true,
        marker,
        jelly: this.stateData.layers.jelly[index] ?? 0,
        frosting: this.stateData.layers.frosting[index] ?? 0,
        chocolate: this.stateData.layers.chocolate[index] ?? false,
        overlay: this.stateData.layers.overlay[index] ?? 0,
        turtle: game.level.turtles[index] === true,
        selected: selected?.index === index && occupant?.id === selected.id,
        targeted: selectedBombColor !== null && !!occupant && !occupant.appearance.licorice && occupant.appearance.special !== 'bomb' && occupant.appearance.color === selectedBombColor,
        targetColor: selectedBombColor,
      }
      art.sync(state)
      this.currentCellLayers[index] = state
    }
  }

  private pop(sprite: SpriteEntry, warning = 0, glowBeforeBlast = false, onSettled?: () => void): RendererHandle | null {
    if (this.disposed || sprite.removing) return null
    // Killing scale tweens alone leaves the parent timeline alive after teardown.
    sprite.popHandle?.cancel()
    const scale = sprite.art.container.scale
    scale.set(0.55, 0.55)
    const tracker: { current?: TrackedHandle } = {}
    let settled = false
    const settle = (): void => {
      if (settled) return
      settled = true
      const current = tracker.current
      if (current && sprite.popHandle === current.handle) sprite.popHandle = null
      current?.release()
      onSettled?.()
    }
    const timeline = gsap.timeline({
      onUpdate: this.scheduleRender,
      onComplete: () => {
        if (!sprite.art.container.destroyed) scale.set(1, 1)
        this.scheduleRender()
        settle()
      },
    })
    if (warning > 0) {
      // The sprite owns the pulse even while its position changes during gravity.
      timeline.to(scale, { x: 1.16, y: 1.16, duration: warning * 0.4, ease: 'power2.out' })
      timeline.to(scale, { x: 0.93, y: 0.93, duration: warning * 0.3, ease: 'sine.inOut' })
      timeline.to(scale, { x: 1.23, y: 1.23, duration: warning * 0.3, ease: 'sine.inOut' })
      timeline.to(scale, { x: 0.98, y: 0.98, duration: warning * 0.24, ease: 'sine.inOut', repeat: -1, yoyo: true })
    } else {
      timeline.to(scale, { x: 1.14, y: 1.14, duration: PRESENTATION_TIMING.popRiseSeconds, ease: 'back.out(2)' })
      timeline.to(scale, { x: 1, y: 1, duration: PRESENTATION_TIMING.popSettleSeconds, ease: 'back.out(1.8)' })
    }
    // Keep the conversion halo on the original sprite until its individual blast.
    const halo = glowBeforeBlast ? new Graphics() : null
    if (halo) {
      for (let radius = 37; radius >= 23; radius -= 2) {
        halo.circle(0, 0, radius).fill({ color: 0xffc333, alpha: 0.18 })
      }
      halo.circle(0, 0, 28).stroke({ color: 0xfff8bf, width: 3 })
      sprite.art.container.addChildAt(halo, 0)
      timeline.to(halo, { alpha: 0.48, duration: 0.18, repeat: -1, yoyo: true, ease: 'sine.inOut' }, 0)
    }
    const tracked = this.track({
      pause: () => { if (sprite.popHandle === tracker.current?.handle) timeline.pause() },
      resume: () => { if (sprite.popHandle === tracker.current?.handle) timeline.resume() },
      cancel: () => {
        timeline.kill()
        if (halo && !halo.destroyed) halo.destroy()
        if (!sprite.art.container.destroyed) scale.set(1, 1)
        settle()
      },
    })
    tracker.current = tracked
    sprite.popHandle = tracked.handle
    this.scheduleRender()
    return tracked.handle
  }

  private updateOccupantCell(occupantId: number, cell: number): void {
    const occupant = this.stateData.occupants.get(occupantId)
    if (occupant) occupant.cell = cell
    const sprite = this.sprites.get(occupantId)
    if (sprite) sprite.cell = cell
  }

  private applyLayer(event: Extract<PlanOperation, { kind: 'layer' }>['event']): void {
    this.stateData.layers.jelly[event.index] = event.jelly
    this.stateData.layers.frosting[event.index] = event.frosting
    this.stateData.layers.chocolate[event.index] = event.chocolate
    this.stateData.layers.overlay[event.index] = event.overlay
  }

  private executeSwap(operation: Extract<PlanOperation, { kind: 'swap' }>): RendererHandle | null {
    const event = operation.event
    const first = this.sprites.get(event.command.first.id)
    const second = this.sprites.get(event.command.second.id)
    if (event.accepted) {
      const firstOccupant = this.stateData.occupants.get(event.command.first.id)
      const secondOccupant = this.stateData.occupants.get(event.command.second.id)
      if (firstOccupant) firstOccupant.cell = event.command.second.index
      if (secondOccupant) secondOccupant.cell = event.command.first.index
      if (first) first.cell = event.command.second.index
      if (second) second.cell = event.command.first.index
    }
    if (!first || !second) return null
    this.syncCells()
    const firstHome = center(event.command.first.index)
    const secondHome = center(event.command.second.index)
    const firstOther = center(event.command.second.index)
    const secondOther = center(event.command.first.index)
    const firstContainer = first.art.container
    const secondContainer = second.art.container
    if (operation.duration <= 0) {
      if (event.accepted) {
        firstContainer.position.set(firstOther.x, firstOther.y)
        secondContainer.position.set(secondOther.x, secondOther.y)
      } else {
        firstContainer.position.set(firstHome.x, firstHome.y)
        secondContainer.position.set(secondHome.x, secondHome.y)
      }
      this.scheduleRender()
      return null
    }
    this.busy.add(event.command.first.id)
    this.busy.add(event.command.second.id)
    const firstFinal = event.accepted ? firstOther : firstHome
    const secondFinal = event.accepted ? secondOther : secondHome
    const tracker: { current?: TrackedHandle } = {}
    const finish = (): void => {
      this.busy.delete(event.command.first.id)
      this.busy.delete(event.command.second.id)
      if (!firstContainer.destroyed) firstContainer.position.set(firstFinal.x, firstFinal.y)
      if (!secondContainer.destroyed) secondContainer.position.set(secondFinal.x, secondFinal.y)
      this.scheduleRender()
      tracker.current?.release()
    }
    const timeline = gsap.timeline({ onUpdate: this.scheduleRender, onComplete: finish })
    if (event.accepted) {
      timeline.to(firstContainer, { x: firstOther.x, y: firstOther.y, duration: operation.duration, ease: 'power2.inOut' }, 0)
      timeline.to(secondContainer, { x: secondOther.x, y: secondOther.y, duration: operation.duration, ease: 'power2.inOut' }, 0)
    } else {
      const total = PRESENTATION_TIMING.invalidSwapNudgeSeconds + PRESENTATION_TIMING.invalidSwapReturnSeconds
      const nudgeFraction = total > 0 ? PRESENTATION_TIMING.invalidSwapNudgeSeconds / total : 0.3
      const nudge = operation.duration * nudgeFraction
      const returnTime = Math.max(0, operation.duration - nudge)
      const dx = (firstOther.x - firstHome.x) * 0.22
      const dy = (firstOther.y - firstHome.y) * 0.22
      timeline.to(firstContainer, { x: firstHome.x + dx, y: firstHome.y + dy, duration: nudge, ease: 'power2.out' }, 0)
      timeline.to(secondContainer, { x: secondHome.x - dx, y: secondHome.y - dy, duration: nudge, ease: 'power2.out' }, 0)
      timeline.to(firstContainer, { x: firstHome.x, y: firstHome.y, duration: returnTime, ease: 'back.out(2.2)' }, nudge)
      timeline.to(secondContainer, { x: secondHome.x, y: secondHome.y, duration: returnTime, ease: 'back.out(2.2)' }, nudge)
    }
    const tracked = this.track({
      pause: () => { timeline.pause() },
      resume: () => { timeline.resume() },
      cancel: () => {
        timeline.kill()
        finish()
      },
    })
    tracker.current = tracked
    return tracked.handle
  }

  private executeMove(operation: Extract<PlanOperation, { kind: 'move' }>): RendererHandle | null {
    this.updateOccupantCell(operation.occupantId, operation.to)
    this.syncCells()
    const sprite = this.sprites.get(operation.occupantId)
    if (!sprite) {
      this.scheduleRender()
      return null
    }
    return this.animateMove(sprite, operation.to, operation.duration, operation.reason === 'shuffle')
  }

  private animateMove(sprite: SpriteEntry, cell: number, duration: number, shuffle: boolean): RendererHandle | null {
    const destination = center(cell)
    const container = sprite.art.container
    if (duration <= 0) {
      container.position.set(destination.x, destination.y)
      this.scheduleRender()
      return null
    }
    this.busy.add(sprite.occupantId)
    const falling = destination.y > container.y + 1
    const tracker: { current?: TrackedHandle } = {}
    const finish = (): void => {
      this.busy.delete(sprite.occupantId)
      if (!container.destroyed) container.position.set(destination.x, destination.y)
      this.scheduleRender()
      tracker.current?.release()
    }
    const timeline = gsap.timeline({ onUpdate: this.scheduleRender, onComplete: finish })
    timeline.to(container, {
      x: destination.x,
      y: destination.y,
      duration,
      ease: shuffle ? 'power2.inOut' : falling ? 'none' : 'power2.out',
    }, 0)
    const tracked = this.track({
      pause: () => { timeline.pause() },
      resume: () => { timeline.resume() },
      cancel: () => {
        timeline.kill()
        finish()
      },
    })
    tracker.current = tracked
    return tracked.handle
  }

  private executeSpawn(operation: Extract<PlanOperation, { kind: 'spawn' }>): RendererHandle | null {
    const event = operation.event
    const occupant: RecordedOccupant = {
      id: event.occupantId,
      cell: event.cell,
      appearance: {
        color: event.color,
        ...(event.special ? { special: event.special } : {}),
        ...(event.licorice ? { licorice: true } : {}),
        ...(event.temporary ? { temporary: event.temporary } : {}),
      },
    }
    this.stateData.occupants.set(occupant.id, occupant)
    const sprite = this.createSprite(occupant, true)
    this.syncCells()
    this.scheduleRender()
    if (event.source === 'dispenser' && event.cell < size) {
      // The board-sized Pixi canvas clips the incoming full-size candy.
      sprite.art.container.y -= cellSize
      return this.animateMove(sprite, event.cell, operation.duration, false)
    }
    return this.pop(sprite, operation.milestones.warning)
  }

  private executeCreation(operation: Extract<PlanOperation, { kind: 'creation' }>): RendererHandle | null {
    const event = operation.event
    const occupant: RecordedOccupant = {
      id: event.occupantId,
      cell: event.anchor,
      appearance: { color: event.color, special: event.special },
    }
    this.stateData.occupants.set(occupant.id, occupant)
    const revealAt = operation.milestones.reveal ?? operation.duration
    const existing = this.sprites.get(occupant.id)
    const point = center(event.anchor)
    let sprite: SpriteEntry
    if (existing) {
      // In-place creation reconfigures the anchor occupant. Keep its existing
      // container so the original sprite is not orphaned as a duplicate.
      existing.popHandle?.cancel()
      existing.popHandle = null
      existing.removing = false
      existing.cell = occupant.cell
      existing.appearance = { ...occupant.appearance }
      existing.appearanceKey = appearanceKey(occupant.appearance)
      existing.art.sync(toArtAppearance(existing.appearance))
      existing.art.container.position.set(point.x, point.y)
      existing.art.container.scale.set(1, 1)
      existing.art.container.alpha = 1
      existing.art.container.visible = revealAt <= 0
      sprite = existing
    } else {
      sprite = this.createSprite(occupant, revealAt <= 0)
      sprite.art.container.position.set(point.x, point.y)
    }
    this.syncCells()
    const tracker: { current?: TrackedHandle } = {}
    let finished = false
    let pendingParts = 0
    let pop: RendererHandle | null = null
    let revealTask: gsap.core.Tween | null = null
    const finishPart = (): void => {
      pendingParts--
      if (pendingParts <= 0 && !finished) {
        finished = true
        tracker.current?.release()
      }
    }
    const reveal = (): void => {
      revealTask = null
      if (this.disposed || this.sprites.get(occupant.id) !== sprite) {
        if (revealAt > 0) finishPart()
        return
      }
      sprite.art.container.visible = true
      pop = this.pop(sprite, 0, false, finishPart)
      if (pop) pendingParts++
      if (revealAt > 0) finishPart()
      this.scheduleRender()
    }
    const effect = this.playEffect(event, 0, undefined, finishPart)
    pendingParts++
    const tracked = this.track({
      pause: () => { revealTask?.pause(); pop?.pause(); effect.pause() },
      resume: () => { revealTask?.resume(); pop?.resume(); effect.resume() },
      cancel: () => {
        if (finished) return
        finished = true
        revealTask?.kill()
        revealTask = null
        pop?.cancel()
        effect.cancel()
        if (!sprite.art.container.destroyed) {
          sprite.art.container.visible = true
          sprite.art.container.scale.set(1, 1)
          sprite.art.container.alpha = 1
        }
      },
    })
    tracker.current = tracked
    if (revealAt > 0) {
      pendingParts++
      revealTask = gsap.delayedCall(revealAt, reveal)
    } else reveal()
    this.scheduleRender()
    return tracked.handle
  }

  private executeConversion(operation: Extract<PlanOperation, { kind: 'conversion' }>): RendererHandle | null {
    const event = operation.event
    const occupant = this.stateData.occupants.get(event.occupantId)
    if (occupant) occupant.appearance = { ...occupant.appearance, color: event.color, special: event.special }
    const appearanceOffset = operation.milestones.appearance ?? 0
    const sprite = this.sprites.get(event.occupantId)
    const appearanceWork = sprite !== undefined && appearanceOffset > 0
    const tracker: { current?: TrackedHandle } = {}
    let finished = false
    let pendingParts = 0
    let pop: RendererHandle | null = null
    let appearanceTask: gsap.core.Tween | null = null
    const finishPart = (): void => {
      pendingParts--
      if (pendingParts <= 0 && !finished) {
        finished = true
        tracker.current?.release()
      }
    }
    const applyAppearance = (): void => {
      appearanceTask = null
      if (this.disposed) {
        if (appearanceWork) finishPart()
        return
      }
      const current = this.sprites.get(event.occupantId)
      if (!current) {
        if (appearanceWork) finishPart()
        return
      }
      current.appearance = { ...current.appearance, color: event.color, special: event.special }
      current.appearanceKey = appearanceKey(current.appearance)
      current.art.sync(toArtAppearance(current.appearance))
      const glow = event.special === 'wrapped' && event.cause?.special === 'bomb' && operation.duration > 0
      if (current.art.container.visible) {
        pop = this.pop(current, 0, glow, finishPart)
        if (pop) pendingParts++
      }
      if (appearanceWork) finishPart()
      this.scheduleRender()
    }
    const feedbackDelay = operation.milestones.feedback ?? 0
    const effect = this.playEffect(event, feedbackDelay, undefined, finishPart)
    pendingParts++
    if (appearanceWork) pendingParts++
    const tracked = this.track({
      pause: () => { appearanceTask?.pause(); pop?.pause(); effect.pause() },
      resume: () => { appearanceTask?.resume(); pop?.resume(); effect.resume() },
      cancel: () => {
        if (finished) return
        finished = true
        appearanceTask?.kill()
        appearanceTask = null
        pop?.cancel()
        effect.cancel()
        const current = this.sprites.get(event.occupantId)
        if (current && !current.art.container.destroyed) {
          const latest = this.stateData.occupants.get(event.occupantId)
          if (latest) {
            current.appearance = { ...latest.appearance }
            current.appearanceKey = appearanceKey(latest.appearance)
            current.art.sync(toArtAppearance(latest.appearance))
          }
          current.art.container.scale.set(1, 1)
          current.art.container.alpha = 1
        }
      },
    })
    tracker.current = tracked
    if (sprite) {
      if (appearanceOffset <= 0) applyAppearance()
      else appearanceTask = gsap.delayedCall(appearanceOffset, applyAppearance)
    }
    this.scheduleRender()
    return tracked.handle
  }

  private executeClear(operation: Extract<PlanOperation, { kind: 'clear' }>): RendererHandle | null {
    const event = operation.event
    this.stateData.occupants.delete(event.occupantId)
    this.syncCells()
    const sprite = this.sprites.get(event.occupantId)
    if (!sprite) {
      this.scheduleRender()
      return null
    }
    sprite.popHandle?.cancel()
    sprite.removing = true
    this.busy.add(event.occupantId)
    const container = sprite.art.container
    if (container.parent !== this.crushLayer) this.crushLayer.addChild(container)
    const removeSprite = (): void => {
      this.busy.delete(event.occupantId)
      if (this.sprites.get(event.occupantId) === sprite) this.sprites.delete(event.occupantId)
      if (!container.destroyed) container.destroy({ children: true })
      this.scheduleRender()
    }
    if (operation.duration <= 0) {
      removeSprite()
      return null
    }
    const tracker: { current?: TrackedHandle } = {}
    let destroyed = false
    const destroy = (): void => {
      if (destroyed) return
      destroyed = true
      removeSprite()
      tracker.current?.release()
    }
    const timeline = gsap.timeline({
      onUpdate: this.scheduleRender,
      onComplete: destroy,
    })
    gsap.killTweensOf(container.scale)
    const peak = 1.05 * Math.min(1.15, operation.impactScale)
    const windup = operation.duration * 0.375
    const collapse = Math.max(0, operation.duration - windup)
    timeline.to(container.scale, { x: peak, y: peak, duration: windup, ease: 'sine.out' }, 0)
    timeline.to(container.scale, { x: 0.55, y: 0.55, duration: collapse, ease: 'power2.in' }, windup)
    timeline.to(container, { alpha: 0, duration: collapse * 0.9, ease: 'power1.in' }, windup)
    const tracked = this.track({
      pause: () => { timeline.pause() },
      resume: () => { timeline.resume() },
      cancel: () => {
        timeline.kill()
        destroy()
      },
    })
    tracker.current = tracked
    return tracked.handle
  }

  private executeSugarCrush(operation: Extract<PlanOperation, { kind: 'sugarCrush' }>): RendererHandle | null {
    const event = operation.event
    if (event.phase === 'post' || event.phase === 'detonate' || operation.duration <= 0) return null
    const label = new Text({
      text: event.phase === 'move' ? '+' + event.points : 'Sugar Crush!',
      style: {
        fontFamily: 'Arial, sans-serif',
        fontSize: event.phase === 'intro' ? 45 : 24,
        fontWeight: '900',
        fill: 0xffe87d,
        stroke: { color: 0x702c70, width: 5, join: 'round' },
      },
    })
    label.anchor.set(0.5)
    const point = event.phase === 'move' && event.cell !== undefined ? center(event.cell) : { x: extent / 2, y: extent / 2 }
    label.position.set(point.x, point.y)
    this.effectLayer.addChild(label)
    const tracker: { current?: TrackedHandle } = {}
    const destroy = (): void => {
      if (!label.destroyed) label.destroy()
      this.scheduleRender()
      tracker.current?.release()
    }
    const timeline = gsap.timeline({ onUpdate: this.scheduleRender, onComplete: destroy })
    label.scale.set(0.65)
    timeline.to(label.scale, { x: 1, y: 1, duration: operation.duration * 0.3, ease: 'back.out(2)' }, 0)
    if (event.phase === 'move') timeline.to(label, { y: point.y - 28, alpha: 0, duration: operation.duration * 0.7, ease: 'power1.in' }, operation.duration * 0.3)
    else timeline.to(label, { alpha: 0, duration: operation.duration * 0.22 }, operation.duration * 0.78)
    const tracked = this.track({ pause: () => { timeline.pause() }, resume: () => { timeline.resume() }, cancel: () => { timeline.kill(); destroy() } })
    tracker.current = tracked
    return tracked.handle
  }

  private executeEffect(operation: Extract<PlanOperation, { kind: 'effect' }>): RendererHandle | null {
    const delays = operation.cellDelays ? new Map(Object.entries(operation.cellDelays).map(([cell, delay]) => [Number(cell), delay])) : undefined
    return this.playEffect(operation.event, 0, delays)
  }

  private playEffect(
    event: Extract<PlanOperation, { kind: 'effect' }>['event'] | Extract<PlanOperation, { kind: 'creation' }>['event'] | Extract<PlanOperation, { kind: 'conversion' }>['event'],
    delay = 0,
    cellDelays?: ReadonlyMap<number, number>,
    onSettled?: () => void,
  ): RendererHandle {
    const colorAt = (cell: number): number | undefined => {
      for (const sprite of this.sprites.values()) {
        if (sprite.cell === cell) return crushColors[sprite.appearance.color]
      }
      return undefined
    }
    const state: { container?: Container; tracked?: TrackedHandle } = {}
    let settled = false
    const settle = (): void => {
      if (settled) return
      settled = true
      const container = state.container
      if (container?.parent) container.destroy({ children: true })
      this.scheduleRender()
      state.tracked?.release()
      onSettled?.()
    }
    const playback = createBoardEffect(
      event,
      { extent, gridSize: size, center, colorAt },
      this.scheduleRender,
      () => { settle() },
      delay,
      cellDelays,
    )
    const container = playback.container
    state.container = container
    this.effectLayer.addChild(container)
    const tracked = this.track({
      pause: () => { if (!settled) playback.pause() },
      resume: () => { if (!settled) playback.resume() },
      cancel: () => {
        if (settled) return
        playback.cancel()
        settle()
      },
    })
    state.tracked = tracked
    return tracked.handle
  }
}

export async function mountPixiStage(container: HTMLElement, host: PixiStageHost): Promise<PixiStage> {
  const app = new Application()
  await app.init({ width: extent, height: extent, background: 0x4b3e66, antialias: true, autoStart: false, sharedTicker: false })
  const initialGame = host.getGame()
  const initialState: RecordingState = {
    occupants: initialGame.board.flatMap((candy, cell) => candy
      ? [{
          id: candy.id,
          cell,
          appearance: {
            color: candy.color,
            ...(candy.special ? { special: candy.special } : {}),
            ...(candy.licorice ? { licorice: true as const } : {}),
            ...(candy.temporary?.kind === 'wrapped' ? { temporary: 'wrapped' as const } : {}),
          },
        }]
      : []),
    layers: {
      jelly: [...initialGame.jelly],
      frosting: [...initialGame.frosting],
      chocolate: [...initialGame.chocolate],
      overlay: [...initialGame.overlay],
    },
    hud: {
      score: initialGame.score,
      moves: initialGame.moves,
      remaining: initialGame.remaining,
      status: initialGame.status,
    },
  }
  const renderer = new PixiSceneRenderer(app, host, initialState)
  app.canvas.style.width = '100%'
  app.canvas.style.touchAction = 'none'
  app.canvas.style.display = 'block'
  container.appendChild(app.canvas)
  app.stage.eventMode = 'static'
  app.stage.hitArea = new Rectangle(0, 0, extent, extent)
  const unsubscribe = subscribeArt(() => renderer.refresh())
  void preloadArt()
  return {
    app,
    renderer,
    inspect: () => renderer.inspect(),
    canSelect: (index, id) => renderer.canSelect(index, id),
    setHinted: (indices, hinted) => renderer.setHinted(indices, hinted),
    setHintPulse: (indices, value) => renderer.setHintPulse(indices, value),
    refresh: () => renderer.refresh(),
    renderNow: () => renderer.renderNow(),
    dispose: () => {
      unsubscribe()
      renderer.dispose()
      app.destroy(true, { children: true })
    },
  }
}

export { cellSize,extent, PixiSceneRenderer }
export type { PresentationPlan }
