import { gsap } from 'gsap'
import { Application, Container, Rectangle } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { preloadArt, subscribeArt } from './assets/art-loader'
import { BoardBackdrop, type BoardMarker, CellLayerArt, EMPTY_CELL_LAYERS, OccupantArt } from './assets/pixi-art'
import { createBoardEffect, FISH_TRAVEL_DURATION } from './assets/pixi-effects'
import { type Game, size } from './domain/core'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { bombTargetColor } from './domain/special-effects'
import { isPageSuspended } from './lifecycle/page-lifecycle'
import { type AnimationHandle, getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'

const cellSize = 64, extent = size * cellSize
const swapDuration = 0.14
const invalidNudge = 0.08, invalidReturn = 0.18
const dragThreshold = cellSize / 3
type CrushEntry = Readonly<{ container: Container; timeline: gsap.core.Timeline }>
type FishImpact = Readonly<{ delay: number; occupantId: number | null }>
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void }>

export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), underLayer = new Container(), overLayer = new Container(), crushLayer = new Container()
    const backdrop = new BoardBackdrop(extent)
    const cellArts = Array.from({ length: size * size }, (_, index) => new CellLayerArt(index % size * cellSize, Math.floor(index / size) * cellSize, cellSize))
    const sprites = new Map<number, { art: OccupantArt }>()
    const spriteCells = new Map<number, number>()
    const effectLayers = new Set<Container>()
    const crushEntries = new Set<CrushEntry>()
    const fishImpacts = new Map<number, FishImpact>()
    const lifecycle = { disposed: false }
    let initialized = false
    let driver: PresentationDriver | null = null
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
    const resetTransform = (art: OccupantArt) => { art.container.scale.set(1, 1); art.container.rotation = 0 }
    const animationHandle = (animation: gsap.core.Tween | gsap.core.Timeline, onCancel?: () => void): AnimationHandle => ({
      pause: () => { animation.pause() },
      resume: () => { animation.resume() },
      cancel: () => { animation.kill(); onCancel?.() },
    })
    const crushOccupant = (occupantId: number, delay = 0): void => {
      const sprite = sprites.get(occupantId)
      if (!sprite) return
      sprites.delete(occupantId)
      spriteCells.delete(occupantId)
      const container = sprite.art.container
      gsap.killTweensOf(container)
      gsap.killTweensOf(container.scale)
      crushLayer.addChild(container)
      const spin = ((occupantId * 37) % 100 / 100 - 0.5) * 0.7
      const entry: CrushEntry = {
        container,
        timeline: gsap.timeline({
          delay,
          onUpdate: render,
          onComplete: () => { crushEntries.delete(entry); container.destroy({ children: true }); render() },
        }),
      }
      entry.timeline.to(container.scale, { x: 1.12, y: 1.12, duration: 0.055, ease: 'power1.out' }, 0)
      entry.timeline.to(container.scale, { x: 0.12, y: 0.12, duration: 0.18, ease: 'back.in(1.5)' }, 0.055)
      entry.timeline.to(container, { rotation: spin, alpha: 0, duration: 0.18, ease: 'power1.in' }, 0.055)
      crushEntries.add(entry)
    }
    const host: PresentationHost = {
      reconcile(snapshot: PresentationSnapshot) {
        backdrop.sync()
        const ids = new Set<number>()
        for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
        for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.art.destroy(); sprites.delete(id); spriteCells.delete(id) }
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
            return
          }
          const candy = snapshot.game.board[index]
          const occupied = candy !== null
          let marker: BoardMarker = 'none'
          if (entrances.has(index)) marker = 'portal-entrance'
          else if (exits.has(index)) marker = 'portal-exit'
          else if (dispensers.has(index) && !occupied) marker = 'dispenser'
          art.sync({
            playable: true,
            marker,
            jelly: snapshot.game.jelly[index] ?? 0,
            chocolate: snapshot.game.chocolate[index] ?? false,
            frosting: snapshot.game.frosting[index] ?? 0,
            overlay: snapshot.game.overlay[index] ?? 0,
            selected: snapshot.selected?.index === index && candy?.id === snapshot.selected.id,
            targeted: selectedBombColor !== null && !!candy && !candy.licorice && candy.special !== 'bomb' && candy.color === selectedBombColor,
            targetColor: selectedBombColor,
          })
        })
        snapshot.game.board.forEach((candy, index) => {
          if (!candy) return
          const { x, y } = center(index)
          let sprite = sprites.get(candy.id)
          if (!sprite) {
            const art = new OccupantArt()
            art.container.position.set(x, snapshot.moving.has(candy.id) ? y - cellSize : y)
            sprite = { art }
            sprites.set(candy.id, sprite)
            app.stage.addChild(art.container)
          }
          spriteCells.set(candy.id, index)
          sprite.art.sync(candy)
        })
        app.stage.setChildIndex(overLayer, app.stage.children.length - 1)
        app.stage.setChildIndex(crushLayer, app.stage.children.length - 1)
        for (const effect of effectLayers) app.stage.setChildIndex(effect, app.stage.children.length - 1)
        render()
      },
      snapOccupant(occupantId, cell) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return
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
        const timeline = gsap.timeline({ onUpdate: render, onComplete: () => { resetTransform(sprite.art); render(); onComplete() } })
        timeline.to(container, { x, y, duration, ease: 'power2.out' }, 0)
        if (distance >= cellSize * 0.75) {
          timeline.to(container.scale, { x: 1.05, y: 0.94, duration: 0.06, ease: 'power1.out' }, Math.max(0, duration - 0.04))
          timeline.to(container.scale, { x: 1, y: 1, duration: 0.13, ease: 'back.out(2.4)' }, duration + 0.02)
        }
        return animationHandle(timeline, () => { resetTransform(sprite.art) })
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const firstContainer = first.art.container, secondContainer = second.art.container
        const timeline = gsap.timeline({ onUpdate: render, onComplete: () => { resetTransform(first.art); resetTransform(second.art); render(); onComplete() } })
        if (event.accepted) {
          timeline.to(firstContainer, { x: firstOther.x, y: firstOther.y, duration: swapDuration, ease: 'power2.inOut' }, 0)
          timeline.to(secondContainer, { x: secondOther.x, y: secondOther.y, duration: swapDuration, ease: 'power2.inOut' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1.05, y: 1.05, duration: swapDuration * 0.45, ease: 'power1.out' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1, y: 1, duration: swapDuration * 0.55, ease: 'power1.inOut' }, swapDuration * 0.45)
          timeline.to(firstContainer, { rotation: -0.05, duration: swapDuration * 0.45, ease: 'power1.out' }, 0)
          timeline.to(secondContainer, { rotation: 0.05, duration: swapDuration * 0.45, ease: 'power1.out' }, 0)
          timeline.to([firstContainer, secondContainer], { rotation: 0, duration: swapDuration * 0.55, ease: 'power1.inOut' }, swapDuration * 0.45)
        } else {
          const dx = (firstOther.x - firstHome.x) * 0.22
          const dy = (firstOther.y - firstHome.y) * 0.22
          timeline.to(firstContainer, { x: firstHome.x + dx, y: firstHome.y + dy, duration: invalidNudge, ease: 'power2.out' }, 0)
          timeline.to(secondContainer, { x: secondHome.x - dx, y: secondHome.y - dy, duration: invalidNudge, ease: 'power2.out' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1.04, y: 0.96, duration: invalidNudge, ease: 'power1.out' }, 0)
          timeline.to(firstContainer, { x: firstHome.x, y: firstHome.y, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to(secondContainer, { x: secondHome.x, y: secondHome.y, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1, y: 1, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to(firstContainer, { rotation: -0.05, duration: invalidNudge, ease: 'power1.out' }, 0)
          timeline.to(secondContainer, { rotation: 0.05, duration: invalidNudge, ease: 'power1.out' }, 0)
          timeline.to([firstContainer, secondContainer], { rotation: 0, duration: invalidReturn, ease: 'power2.out' }, invalidNudge)
        }
        return animationHandle(timeline, () => { resetTransform(first.art); resetTransform(second.art) })
      },
      showEffect(event: PresentationEffectEvent, onComplete) {
        let effectDelay = 0
        if (event.kind === 'damage') {
          const fishImpact = event.cells.map(cell => fishImpacts.get(cell)).find((impact): impact is FishImpact => impact !== undefined)
          if (fishImpact) {
            effectDelay = fishImpact.delay
            for (const cell of event.cells) fishImpacts.delete(cell)
          }
          for (const occupantId of event.removedIds) {
            const cell = spriteCells.get(occupantId)
            const delayed = fishImpact && cell !== undefined && event.cells.includes(cell) && (fishImpact.occupantId === null || fishImpact.occupantId === occupantId)
            crushOccupant(occupantId, delayed ? effectDelay : 0)
          }
        } else if (event.special === 'fish' && event.target !== undefined) {
          let occupantId: number | null = null
          for (const [id, cell] of spriteCells) if (cell === event.target && sprites.has(id)) { occupantId = id; break }
          fishImpacts.set(event.target, { delay: FISH_TRAVEL_DURATION, occupantId })
        }
        let cleanup = () => {}
        const playback = createBoardEffect(event, { extent, center }, render, () => { cleanup(); onComplete() }, effectDelay)
        cleanup = () => { effectLayers.delete(playback.container); playback.container.destroy({ children: true }); render() }
        effectLayers.add(playback.container)
        app.stage.addChild(playback.container)
        return {
          pause: () => { playback.pause() },
          resume: () => { playback.resume() },
          cancel: () => { playback.cancel(); cleanup() },
        }
      },
      terminalPresented(attempt, status) {
        latestRef.current.onTerminalPresented(attempt, status)
      },
    }
    function referenceAt(index: number): OccupantReference | null {
      const { game, moving } = latestRef.current
      const candy = game.board[index]
      if (game.status !== 'playing' || !candy || candy.armed || moving.has(candy.id) || game.overlay[index]) return null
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
      }
      updateRef.current()
    })()
    return () => {
      lifecycle.disposed = true
      unsubscribeArt()
      if (driver) {
        if (getActivePresentationDriver() === driver) setActivePresentationDriver(null)
        driver.dispose()
      }
      updateRef.current = null
      for (const effect of effectLayers) effect.destroy({ children: true })
      effectLayers.clear()
      for (const entry of crushEntries) { entry.timeline.kill(); entry.container.destroy({ children: true }) }
      crushEntries.clear()
      for (const sprite of sprites.values()) sprite.art.destroy()
      sprites.clear()
      spriteCells.clear()
      fishImpacts.clear()
      if (initialized) app.destroy(true, { children: true })
      else { backdrop.destroy(); for (const art of cellArts) art.destroy() }
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
