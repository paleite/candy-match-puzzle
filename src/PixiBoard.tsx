import { gsap } from 'gsap'
import { Application, Container, Graphics, Rectangle } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { preloadArt, subscribeArt } from './assets/art-loader'
import { BoardBackdrop, CellLayerArt, EMPTY_CELL_LAYERS, OccupantArt } from './assets/pixi-art'
import { type Game, size } from './domain/core'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { isPageSuspended } from './lifecycle/page-lifecycle'
import { type AnimationHandle, getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'

const cellSize = 64, extent = size * cellSize
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void }>

export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), background = new Graphics(), underLayer = new Container(), overLayer = new Container()
    const backdrop = new BoardBackdrop(extent)
    const cellArts = Array.from({ length: size * size }, (_, index) => new CellLayerArt(index % size * cellSize, Math.floor(index / size) * cellSize, cellSize))
    const sprites = new Map<number, { art: OccupantArt }>()
    const effectGraphics = new Set<Graphics>()
    const lifecycle = { disposed: false }
    let initialized = false
    let driver: PresentationDriver | null = null
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
    const animationHandle = (animation: gsap.core.Tween | gsap.core.Timeline): AnimationHandle => ({
      pause: () => { animation.pause() },
      resume: () => { animation.resume() },
      cancel: () => { animation.kill() },
    })
    const host: PresentationHost = {
      reconcile(snapshot: PresentationSnapshot) {
        backdrop.sync()
        background.clear()
        const ids = new Set<number>()
        for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
        for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.art.destroy(); sprites.delete(id) }
        snapshot.game.level.topology.playable.forEach((playable, index) => {
          const art = cellArts[index]
          if (!art) return
          if (!playable) {
            art.sync(EMPTY_CELL_LAYERS)
            return
          }
          const x = index % size * cellSize, y = Math.floor(index / size) * cellSize
          background.roundRect(x + 3, y + 3, 58, 58, 8).fill({ color: 0xffffff, alpha: 0.15 })
          art.sync({
            jelly: snapshot.game.jelly[index] ?? 0,
            chocolate: snapshot.game.chocolate[index] ?? false,
            frosting: snapshot.game.frosting[index] ?? 0,
            overlay: snapshot.game.overlay[index] ?? 0,
            selected: snapshot.selected?.index === index && snapshot.game.board[index]?.id === snapshot.selected.id,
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
          sprite.art.sync(candy)
        })
        app.stage.setChildIndex(overLayer, app.stage.children.length - 1)
        for (const graphic of effectGraphics) app.stage.setChildIndex(graphic, app.stage.children.length - 1)
        render()
      },
      snapOccupant(occupantId, cell) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return
        const { x, y } = center(cell)
        gsap.set(sprite.art.container, { x, y })
        render()
      },
      animateOccupant(occupantId, cell, duration, onComplete) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return null
        const { x, y } = center(cell)
        if (Math.abs(sprite.art.container.x - x) <= 0.5 && Math.abs(sprite.art.container.y - y) <= 0.5) return null
        const tween = gsap.to(sprite.art.container, { x, y, duration, onUpdate: render, onComplete: () => { render(); onComplete() } })
        return animationHandle(tween)
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const timeline = gsap.timeline({ onUpdate: render, onComplete: () => { render(); onComplete() } })
        timeline.to(first.art.container, { ...firstOther, duration: 0.12 }, 0).to(second.art.container, { ...secondOther, duration: 0.12 }, 0)
        if (!event.accepted) timeline.to(first.art.container, { ...firstHome, duration: 0.12 }, 0.12).to(second.art.container, { ...secondHome, duration: 0.12 }, 0.12)
        return animationHandle(timeline)
      },
      showEffect(event: PresentationEffectEvent, onComplete) {
        const graphic = new Graphics()
        let duration = 0.22
        let destination: { x: number; y: number } | undefined
        if (event.kind === 'damage') {
          for (const index of event.cells) { const { x, y } = center(index); graphic.circle(x, y, 22).fill({ color: 0xffffff, alpha: 0.65 }) }
          duration = 0.1
        } else {
          const { x, y } = center(event.anchor)
          if (event.special === 'horizontal') graphic.rect(0, y - 9, extent, 18).fill(0xffffff)
          else if (event.special === 'vertical') graphic.rect(x - 9, 0, 18, extent).fill(0xffffff)
          else if (event.special === 'fish') {
            graphic.position.set(x, y)
            graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
            destination = center(event.target ?? event.anchor)
            duration = 0.45
          } else {
            graphic.circle(x, y, event.special === 'bomb' ? 100 : 86).fill({ color: 0xffdc70, alpha: 0.5 }).stroke({ color: 0xffffff, width: 5 })
            duration = 0.25
          }
        }
        app.stage.addChild(graphic)
        effectGraphics.add(graphic)
        const tween = gsap.to(graphic, { ...destination, alpha: 0, duration, onUpdate: render, onComplete: () => { effectGraphics.delete(graphic); graphic.destroy(); render(); onComplete() } })
        return {
          pause: () => { tween.pause() },
          resume: () => { tween.resume() },
          cancel: () => { tween.kill(); effectGraphics.delete(graphic); graphic.destroy(); render() },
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
      try { await app.init({ width: extent, height: extent, background: 0x79577e, antialias: true, autoStart: false, sharedTicker: false }) } catch (error) { if (!lifecycle.disposed) element.textContent = 'Renderer initialization failed: ' + String(error); return }
      initialized = true
      if (lifecycle.disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas); app.canvas.style.width = '100%'; app.canvas.style.touchAction = 'none'; app.canvas.style.display = 'block'
      app.stage.addChild(backdrop.container, background, underLayer, overLayer)
      for (const art of cellArts) { underLayer.addChild(art.under); overLayer.addChild(art.over) }
      app.stage.eventMode = 'static'; app.stage.hitArea = new Rectangle(0, 0, extent, extent)
      let origin: { x: number; y: number; reference: OccupantReference; pointerId: number } | null = null
      app.stage.on('pointerdown', event => {
        const { x, y } = event.global
        if (origin || x < 0 || y < 0 || x >= extent || y >= extent) return
        const reference = referenceAt(Math.floor(y / cellSize) * size + Math.floor(x / cellSize))
        if (reference) origin = { x, y, reference, pointerId: event.pointerId }
      })
      app.stage.on('pointerup', event => {
        if (!origin || origin.pointerId !== event.pointerId) return
        const start = origin; origin = null
        const dx = event.global.x - start.x, dy = event.global.y - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < cellSize / 3) { latestRef.current.onPress(start.reference); return }
        const horizontal = Math.abs(dx) >= Math.abs(dy), index = start.reference.index + (horizontal ? Math.sign(dx) : Math.sign(dy) * size)
        if (index < 0 || index >= size * size || (horizontal && Math.floor(index / size) !== Math.floor(start.reference.index / size))) return
        const second = referenceAt(index)
        if (second) latestRef.current.onSwap({ first: start.reference, second })
      })
      app.stage.on('pointerupoutside', () => { origin = null }); app.stage.on('pointercancel', () => { origin = null })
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
      for (const graphic of effectGraphics) graphic.destroy()
      effectGraphics.clear()
      for (const sprite of sprites.values()) sprite.art.destroy()
      sprites.clear()
      if (initialized) app.destroy(true, { children: true })
      else { backdrop.destroy(); for (const art of cellArts) art.destroy() }
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
