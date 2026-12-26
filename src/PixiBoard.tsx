import { gsap } from 'gsap'
import { Application, Graphics, Rectangle } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { type Color,type Game, size } from './domain/core'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { PresentationEvent } from './domain/resolution'
const cellSize = 64, extent = size * cellSize
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
type Props = { presentation: readonly PresentationEvent[]; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void }
export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), background = new Graphics(), blockers = new Graphics()
    const sprites = new Map<number, { graphic: Graphics; appearance: string; destination: number; tween?: gsap.core.Tween }>()
    const lifecycle = { disposed: false }; let initialized = false
    let lastPresentation: readonly PresentationEvent[] | undefined
    const pendingPresentation: PresentationEvent[] = []
    const effects = new Map<Graphics, gsap.core.Tween>()
    let swapTimeline: gsap.core.Timeline | undefined
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    function showEffect(event: Exclude<PresentationEvent, { kind: 'swap' }>) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const graphic = new Graphics()
      const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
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
      const tween = gsap.to(graphic, { ...destination, alpha: 0, duration, paused: document.hidden, onUpdate: render, onComplete: () => { effects.delete(graphic); graphic.destroy(); render() } })
      effects.set(graphic, tween)
    }
    function sync() {
      const { game, selected, moving, presentation } = latestRef.current
      if (presentation !== lastPresentation) {
        lastPresentation = presentation
        pendingPresentation.push(...presentation)
      }
      if (swapTimeline) return
      while (pendingPresentation.length) {
        const event = pendingPresentation.shift()!
        if (event.kind !== 'swap') { showEffect(event); continue }
        const swap = event
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const first = sprites.get(swap.command.first.id), second = sprites.get(swap.command.second.id)
          if (first && second) {
            first.tween?.kill(); second.tween?.kill()
            const firstPosition = { x: first.graphic.x, y: first.graphic.y }, secondPosition = { x: second.graphic.x, y: second.graphic.y }
            swapTimeline = gsap.timeline({ paused: document.hidden, onUpdate: render, onComplete: () => { first.destination = -1; second.destination = -1; swapTimeline = undefined; sync() } })
            swapTimeline.to(first.graphic, { ...secondPosition, duration: 0.12 }, 0).to(second.graphic, { ...firstPosition, duration: 0.12 }, 0)
            if (!swap.accepted) swapTimeline.to(first.graphic, { ...firstPosition, duration: 0.12 }, 0.12).to(second.graphic, { ...secondPosition, duration: 0.12 }, 0.12)
            return
          }
        }
      }
      background.clear(); blockers.clear()
      const ids = new Set(game.board.flatMap(candy => candy ? [candy.id] : []))
      for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.tween?.kill(); sprite.graphic.destroy(); sprites.delete(id) }
      game.level.topology.playable.forEach((playable, index) => {
        if (!playable) return
        const x = index % size * cellSize, y = Math.floor(index / size) * cellSize
        background.roundRect(x + 3, y + 3, 58, 58, 8).fill({ color: game.jelly[index] ? 0x7be6ef : 0xffffff, alpha: game.jelly[index] ? 0.6 : 0.15 })
        if (game.chocolate[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 6).fill(0x653a24)
        if (game.frosting[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 9).fill(0xffefd9).stroke({ color: 0xb88b72, width: game.frosting[index] * 2 })
        if (game.overlay[index]) blockers.roundRect(x + 5, y + 5, 54, 54, 8).stroke({ color: 0x9deaff, width: game.overlay[index] * 3 })
        if (selected?.index === index && game.board[index]?.id === selected.id) blockers.roundRect(x + 2, y + 2, 60, 60, 8).stroke({ color: 0xffffff, width: 3 })
      })
      game.board.forEach((candy, index) => {
        if (!candy) return
        const x = index % size * cellSize + 32, y = Math.floor(index / size) * cellSize + 32
        const appearance = `${candy.color}:${candy.special}:${candy.licorice}:${candy.armed}`
        let sprite = sprites.get(candy.id)
        if (!sprite) {
          const graphic = new Graphics(); graphic.position.set(x, moving.has(candy.id) ? y - cellSize : y)
          sprite = { graphic, appearance: '', destination: -1 }; sprites.set(candy.id, sprite); app.stage.addChild(graphic)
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
        if (sprite.destination !== index) {
          sprite.tween?.kill(); sprite.destination = index
          sprite.tween = gsap.to(graphic, { x, y, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.14, paused: document.hidden, onUpdate: render, onComplete: render })
        }
      })
      app.stage.setChildIndex(blockers, app.stage.children.length - 1)
      for (const graphic of effects.keys()) app.stage.setChildIndex(graphic, app.stage.children.length - 1)
      render()
    }
    function referenceAt(index: number): OccupantReference | null {
      const { game, moving } = latestRef.current, candy = game.board[index]
      if (game.status !== 'playing' || swapTimeline || !candy || candy.armed || moving.has(candy.id)) return null
      const sprite = sprites.get(candy.id)
      if (!sprite || Math.abs(sprite.graphic.x - (index % size * cellSize + 32)) > 2 || Math.abs(sprite.graphic.y - (Math.floor(index / size) * cellSize + 32)) > 2) return null
      return { index, id: candy.id }
    }
    function visibilityChanged() { if (document.hidden) swapTimeline?.pause(); else swapTimeline?.resume(); for (const tween of effects.values()) if (document.hidden) tween.pause(); else tween.resume(); for (const sprite of sprites.values()) if (document.hidden) sprite.tween?.pause(); else sprite.tween?.resume(); render() }
    document.addEventListener('visibilitychange', visibilityChanged)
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
      updateRef.current = sync; sync()
    })()
    return () => { lifecycle.disposed = true; swapTimeline?.kill(); for (const tween of effects.values()) tween.kill(); effects.clear(); document.removeEventListener('visibilitychange', visibilityChanged); updateRef.current = null; for (const sprite of sprites.values()) sprite.tween?.kill(); if (initialized) app.destroy(true, { children: true }) }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
