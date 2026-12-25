import { useEffect, useRef } from 'react'
import { Application, Graphics, Rectangle } from 'pixi.js'
import { gsap } from 'gsap'
import { size, type Board, type Color } from './domain/core'
const cellSize = 64
const extent = size * cellSize
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
type Props = { playable: readonly boolean[]; jelly: readonly number[]; frosting: readonly number[]; chocolate: readonly boolean[]; overlay: readonly number[]; board: Board; selected: number | null; frames: Board[]; revision: number; onPress: (index: number) => void; onSwap: (first: number, second: number) => void; onPresented: (revision: number) => void }
export function PixiBoard(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  const update = useRef<(() => void) | null>(null)
  useEffect(() => { latest.current = props; update.current?.() }, [props])
  useEffect(() => {
    const element = host.current
    if (!element) return
    const app = new Application()
    let disposed = false
    let initialized = false
    let timeline: gsap.core.Timeline | null = null
    let activeRevision = -1
    const sprites = new Map<number, Graphics>()
    const appearances = new Map<number, string>()
    const selection = new Graphics()
    const background = new Graphics()
    const blockers = new Graphics()
    function drawLayers() {
      background.clear(); blockers.clear()
      const current = latest.current
      current.playable.forEach((playable, index) => {
        if (!playable) return
        const x = index % size * cellSize, y = Math.floor(index / size) * cellSize
        background.roundRect(x + 3, y + 3, 58, 58, 8).fill({ color: current.jelly[index] ? 0x7be6ef : 0xffffff, alpha: current.jelly[index] ? 0.35 + current.jelly[index]! * 0.2 : 0.15 })
        if (current.chocolate[index]) {
          blockers.roundRect(x + 6, y + 6, 52, 52, 6).fill(0x653a24)
          for (const dx of [10, 34]) for (const dy of [10, 34]) blockers.roundRect(x + dx, y + dy, 20, 20, 3).fill(0x98603c)
        }
        if (current.frosting[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 9).fill(0xffefd9).roundRect(x + 10, y + 10, 44, 44, 6).stroke({ color: 0xb88b72, width: current.frosting[index]! * 2 })
        if (current.overlay[index]) blockers.roundRect(x + 5, y + 5, 54, 54, 8).stroke({ color: 0x9deaff, width: current.overlay[index]! * 3 })
      })
      app.stage.setChildIndex(blockers, app.stage.children.length - 1)
    }
    function render() { if (!disposed) app.render() }
    function draw(board: Board, animate: boolean) {
      const ids = new Set(board.flatMap(candy => candy ? [candy.id] : []))
      for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.destroy(); sprites.delete(id); appearances.delete(id) }
      board.forEach((candy, index) => {
        if (!candy) return
        const x = (index % size) * cellSize + cellSize / 2
        const y = Math.floor(index / size) * cellSize + cellSize / 2
        let sprite = sprites.get(candy.id)
        const appearance = candy.color + ':' + (candy.special ?? '')
        const previousPosition = sprite ? { x: sprite.x, y: sprite.y } : null
        if (sprite && appearances.get(candy.id) !== appearance) { sprite.destroy(); sprite = undefined }
        if (!sprite) {
          sprite = new Graphics().roundRect(-24, -24, 48, 48, candy.color === 'green' ? 8 : 20).fill(palette[candy.color]).ellipse(-7, -13, 12, 5).fill({ color: 0xffffff, alpha: 0.4 })
          if (candy.special === 'horizontal') for (const offset of [-12, 0, 12]) sprite.rect(-21, offset - 3, 42, 6).fill(0xffffff)
          if (candy.special === 'vertical') for (const offset of [-12, 0, 12]) sprite.rect(offset - 3, -21, 6, 42).fill(0xffffff)
          if (candy.special === 'wrapped') sprite.rect(-5, -24, 10, 48).fill(0xffffff).rect(-24, -5, 48, 10).fill(0xffffff)
          if (candy.special === 'bomb') sprite.circle(0, 0, 23).fill(0x51311e).circle(-8, -8, 4).fill(0xffdd44).circle(9, 6, 4).fill(0x55ccff).circle(-5, 12, 4).fill(0xff5577)
          if (candy.special === 'fish') sprite.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff).circle(9, -2, 2).fill(0x333333)
          sprite.position.set(previousPosition?.x ?? x, previousPosition?.y ?? (animate ? y - cellSize : y))
          appearances.set(candy.id, appearance)
          app.stage.addChild(sprite)
          sprites.set(candy.id, sprite)
        }
        if (animate && timeline) timeline.to(sprite, { x, y, duration: 0.14, ease: 'power2.out' }, 0)
        else sprite.position.set(x, y)
      })
      render()
    }
    function sync() {
      const current = latest.current
      selection.clear()
      if (current.selected !== null) selection.roundRect(current.selected % size * cellSize + 2, Math.floor(current.selected / size) * cellSize + 2, 60, 60, 8).stroke({ color: 0xffffff, width: 3 })
      if (current.revision === activeRevision) { render(); return }
      activeRevision = current.revision
      timeline?.kill()
      const frames = current.frames
      if (!frames.length) { draw(current.board, false); drawLayers(); render(); return }
      let index = 0
      function advance() {
        if (disposed || activeRevision !== current.revision) return
        const frame = frames[index++]
        if (!frame) { timeline = null; draw(current.board, false); drawLayers(); render(); current.onPresented(current.revision); return }
        timeline = gsap.timeline({ paused: true, onUpdate: render, onComplete: advance })
        timeline.to({}, { duration: 0.14 }, 0)
        draw(frame, true)
        if (!document.hidden) timeline.play()
      }
      advance()
    }
    function visibilityChanged() { if (document.hidden) timeline?.pause(); else { timeline?.resume(); if (initialized) render() } }
    document.addEventListener('visibilitychange', visibilityChanged)
    void app.init({ width: extent, height: extent, background: 0x79577e, antialias: true, autoStart: false, sharedTicker: false }).then(() => {
      initialized = true
      if (disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas)
      app.canvas.style.width = '100%'
      app.canvas.style.display = 'block'
      app.stage.addChild(background, selection, blockers)
      drawLayers()
      app.stage.eventMode = 'static'
      app.stage.hitArea = new Rectangle(0, 0, extent, extent)
      let origin: { x: number; y: number; index: number } | null = null
      app.canvas.style.touchAction = 'none'
      app.stage.on('pointerdown', event => {
        const { x, y } = event.global
        if (x >= 0 && y >= 0 && x < extent && y < extent) origin = { x, y, index: Math.floor(y / cellSize) * size + Math.floor(x / cellSize) }
      })
      app.stage.on('pointerup', event => {
        const start = origin
        origin = null
        if (!start) return
        const dx = event.global.x - start.x, dy = event.global.y - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < cellSize / 3) { latest.current.onPress(start.index); return }
        const horizontal = Math.abs(dx) >= Math.abs(dy)
        const target = start.index + (horizontal ? Math.sign(dx) : Math.sign(dy) * size)
        if (target >= 0 && target < size * size && (!horizontal || Math.floor(target / size) === Math.floor(start.index / size))) latest.current.onSwap(start.index, target)
      })
      app.stage.on('pointerupoutside', () => { origin = null })
      app.stage.on('pointercancel', () => { origin = null })
      update.current = sync
      sync()
    }).catch(error => { if (!disposed) element.textContent = 'Renderer initialization failed: ' + String(error) })
    return () => { disposed = true; document.removeEventListener('visibilitychange', visibilityChanged); update.current = null; timeline?.kill(); if (initialized) app.destroy(true, { children: true }) }
  }, [])
  return <div ref={host} aria-label="Candy game board" />
}
