import { useEffect, useRef } from 'react'
import { Application, Graphics, Rectangle } from 'pixi.js'
import { gsap } from 'gsap'
import { size, type Board, type Color } from './domain/core'
const cellSize = 64
const extent = size * cellSize
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
type Props = { board: Board; selected: number | null; frames: Board[]; revision: number; onPress: (index: number) => void; onPresented: (revision: number) => void }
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
    const selection = new Graphics()
    function render() { if (!disposed) app.render() }
    function draw(board: Board, animate: boolean) {
      const ids = new Set(board.flatMap(candy => candy ? [candy.id] : []))
      for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.destroy(); sprites.delete(id) }
      board.forEach((candy, index) => {
        if (!candy) return
        const x = (index % size) * cellSize + cellSize / 2
        const y = Math.floor(index / size) * cellSize + cellSize / 2
        let sprite = sprites.get(candy.id)
        if (!sprite) {
          sprite = new Graphics().roundRect(-24, -24, 48, 48, candy.color === 'green' ? 8 : 20).fill(palette[candy.color]).ellipse(-7, -13, 12, 5).fill({ color: 0xffffff, alpha: 0.4 })
          sprite.position.set(x, animate ? y - cellSize : y)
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
      if (!frames.length) { draw(current.board, false); return }
      let index = 0
      function advance() {
        if (disposed || activeRevision !== current.revision) return
        const frame = frames[index++]
        if (!frame) { timeline = null; draw(current.board, false); current.onPresented(current.revision); return }
        timeline = gsap.timeline({ paused: true, onUpdate: render, onComplete: advance })
        timeline.to({}, { duration: 0.14 }, 0)
        draw(frame, true)
        timeline.play()
      }
      advance()
    }
    void app.init({ width: extent, height: extent, background: 0x79577e, antialias: true, autoStart: false, sharedTicker: false }).then(() => {
      initialized = true
      if (disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas)
      app.canvas.style.width = '100%'
      app.canvas.style.display = 'block'
      const background = new Graphics()
      for (let index = 0; index < size * size; index++) background.roundRect(index % size * cellSize + 3, Math.floor(index / size) * cellSize + 3, 58, 58, 8).fill({ color: 0xffffff, alpha: 0.15 })
      app.stage.addChild(background, selection)
      app.stage.eventMode = 'static'
      app.stage.hitArea = new Rectangle(0, 0, extent, extent)
      app.stage.on('pointertap', event => {
        const { x, y } = event.global
        if (x >= 0 && y >= 0 && x < extent && y < extent) latest.current.onPress(Math.floor(y / cellSize) * size + Math.floor(x / cellSize))
      })
      update.current = sync
      sync()
    }).catch(error => { if (!disposed) element.textContent = 'Renderer initialization failed: ' + String(error) })
    return () => { disposed = true; update.current = null; timeline?.kill(); if (initialized) app.destroy(true, { children: true }) }
  }, [])
  return <div ref={host} aria-label="Candy game board" />
}
