import { gsap } from 'gsap'
import { Application, Graphics, Rectangle } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { type Color, type Game, size } from './domain/core'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { type AnimationHandle, getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'

const cellSize = 64, extent = size * cellSize
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void }>
export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), background = new Graphics(), blockers = new Graphics()
    const sprites = new Map<number, { graphic: Graphics; appearance: string }>()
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
        background.clear(); blockers.clear()
        const ids = new Set<number>()
        for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
        for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.graphic.destroy(); sprites.delete(id) }
        snapshot.game.level.topology.playable.forEach((playable, index) => {
          if (!playable) return
          const x = index % size * cellSize, y = Math.floor(index / size) * cellSize
          background.roundRect(x + 3, y + 3, 58, 58, 8).fill({ color: snapshot.game.jelly[index] ? 0x7be6ef : 0xffffff, alpha: snapshot.game.jelly[index] ? 0.6 : 0.15 })
          if (snapshot.game.chocolate[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 6).fill(0x653a24)
          if (snapshot.game.frosting[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 9).fill(0xffefd9).stroke({ color: 0xb88b72, width: (snapshot.game.frosting[index] ?? 0) * 2 })
          if (snapshot.game.overlay[index]) blockers.roundRect(x + 5, y + 5, 54, 54, 8).stroke({ color: 0x9deaff, width: (snapshot.game.overlay[index] ?? 0) * 3 })
          if (snapshot.selected?.index === index && snapshot.game.board[index]?.id === snapshot.selected.id) blockers.roundRect(x + 2, y + 2, 60, 60, 8).stroke({ color: 0xffffff, width: 3 })
        })
        snapshot.game.board.forEach((candy, index) => {
          if (!candy) return
          const x = index % size * cellSize + 32, y = Math.floor(index / size) * cellSize + 32
          const appearance = `${candy.color}:${candy.special}:${candy.licorice}:${candy.armed}`
          let sprite = sprites.get(candy.id)
          if (!sprite) {
            const graphic = new Graphics()
            graphic.position.set(x, snapshot.moving.has(candy.id) ? y - cellSize : y)
            sprite = { graphic, appearance: '' }
            sprites.set(candy.id, sprite)
            app.stage.addChild(graphic)
          }
          const graphic = sprite.graphic
          if (sprite.appearance !== appearance) {
            graphic.clear().roundRect(-24, -24, 48, 48, 14).fill(candy.licorice ? 0x24202b : palette[candy.color])
            if (candy.licorice) graphic.circle(0, 0, 15).stroke({ color: 0x777777, width: 5 })
            if (candy.special === 'horizontal' || candy.special === 'vertical') for (const offset of [-12, 0, 12]) { if (candy.special === 'horizontal') graphic.rect(-21, offset - 3, 42, 6).fill(0xffffff); else graphic.rect(offset - 3, -21, 6, 42).fill(0xffffff) }
            if (candy.armed) graphic.circle(0, 0, 20).stroke({ color: 0xffdd44, width: 4 })
            if (candy.special === 'wrapped' || candy.armed) graphic.rect(-5, -24, 10, 48).fill(0xffffff).rect(-24, -5, 48, 10).fill(0xffffff)
            if (candy.special === 'bomb') graphic.circle(0, 0, 23).fill(0x51311e).circle(-8, -8, 4).fill(0xffdd44).circle(9, 6, 4).fill(0x55ccff)
            if (candy.special === 'fish') graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
            sprite.appearance = appearance
          }
        })
        app.stage.setChildIndex(blockers, app.stage.children.length - 1)
        for (const graphic of effectGraphics) app.stage.setChildIndex(graphic, app.stage.children.length - 1)
        render()
      },
      snapOccupant(occupantId, cell) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return
        const { x, y } = center(cell)
        gsap.set(sprite.graphic, { x, y })
        render()
      },
      animateOccupant(occupantId, cell, duration, onComplete) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return null
        const { x, y } = center(cell)
        if (Math.abs(sprite.graphic.x - x) <= 0.5 && Math.abs(sprite.graphic.y - y) <= 0.5) return null
        const tween = gsap.to(sprite.graphic, { x, y, duration, onUpdate: render, onComplete: () => { render(); onComplete() } })
        return animationHandle(tween)
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const timeline = gsap.timeline({ onUpdate: render, onComplete: () => { render(); onComplete() } })
        timeline.to(first.graphic, { ...firstOther, duration: 0.12 }, 0).to(second.graphic, { ...secondOther, duration: 0.12 }, 0)
        if (!event.accepted) timeline.to(first.graphic, { ...firstHome, duration: 0.12 }, 0.12).to(second.graphic, { ...secondHome, duration: 0.12 }, 0.12)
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
    void (async () => {
      try { await app.init({ width: extent, height: extent, background: 0x79577e, antialias: true, autoStart: false, sharedTicker: false }) } catch (error) { if (!lifecycle.disposed) element.textContent = 'Renderer initialization failed: ' + String(error); return }
      initialized = true
      if (lifecycle.disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas); app.canvas.style.width = '100%'; app.canvas.style.touchAction = 'none'; app.canvas.style.display = 'block'
      app.stage.addChild(background, blockers); app.stage.eventMode = 'static'; app.stage.hitArea = new Rectangle(0, 0, extent, extent)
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
      if (driver) {
        if (getActivePresentationDriver() === driver) setActivePresentationDriver(null)
        driver.dispose()
      }
      updateRef.current = null
      for (const graphic of effectGraphics) graphic.destroy()
      effectGraphics.clear()
      for (const sprite of sprites.values()) sprite.graphic.destroy()
      sprites.clear()
      if (initialized) app.destroy(true, { children: true })
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
