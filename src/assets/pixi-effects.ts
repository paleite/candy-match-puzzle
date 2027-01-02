import { gsap } from 'gsap'
import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Color } from '../domain/core'
import type { PresentationEffectEvent } from '../domain/presentation'
import { PRESENTATION_TIMING, stripePropagationSeconds } from '../presentation/timing'
import { getArtState } from './art-loader'
import type { ImageId } from './manifest'

export type EffectPoint = Readonly<{ x: number; y: number }>
export type EffectGeometry = Readonly<{
  width?: number
  height?: number
  columns?: number
  rows?: number
  /** Legacy square-board geometry; normalized into pixel size and cell counts. */
  extent?: number
  gridSize?: number
  center: (index: number) => EffectPoint
  colorAt?: (cell: number) => number | undefined
}>
export type BoardEffectPlayback = Readonly<{ container: Container; pause: () => void; resume: () => void; cancel: () => void }>

export const FISH_TRAVEL_DURATION = PRESENTATION_TIMING.fishTravelSeconds
const COLOR_HEX: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const MAX_BOMB_TARGET_VISUALS = 18

// Sprites are always created at alpha 0 and explicitly revealed at their local
// start time so a delayed effect never leaks a stub, beam, fish or arc early.
type SpriteHandle = Readonly<{ sprite: Sprite; baseScaleX: number; baseScaleY: number; baseAlpha: number }>

function pseudoRandom(seed: number): number {
  let value = seed | 0
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b)
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b)
  value ^= value >>> 16
  return (value >>> 0) / 4294967296
}

function randomAt(sequence: number, cell: number, salt: number): number {
  return pseudoRandom((sequence + 1) * 374761393 + (cell + 1) * 668265263 + salt * 1274126177)
}

export function createBoardEffect(
  event: PresentationEffectEvent,
  geometry: EffectGeometry,
  onUpdate: () => void,
  onComplete: () => void,
  effectDelay = 0,
  cellDelays?: ReadonlyMap<number, number>,
): BoardEffectPlayback {
  const container = new Container()
  container.visible = false
  const fallback = new Graphics()
  fallback.alpha = 0
  container.addChild(fallback)
  const textures = getArtState().textures
  const timeline = gsap.timeline({ delay: effectDelay, onUpdate, onComplete: () => { onUpdate(); onComplete() } })
  timeline.call(() => { container.visible = true }, undefined, 0)
  const center = geometry.center
  const colorAt = geometry.colorAt
  const columns = Math.max(1, geometry.columns ?? geometry.gridSize ?? 8)
  const rows = Math.max(1, geometry.rows ?? geometry.gridSize ?? columns)
  const boardWidth = geometry.width ?? geometry.extent ?? columns * 64
  const boardHeight = geometry.height ?? geometry.extent ?? rows * 64
  const boardSpan = Math.min(boardWidth, boardHeight)
  const cellExtentX = boardWidth / columns
  const cellExtentY = boardHeight / rows
  const cellExtent = Math.min(cellExtentX, cellExtentY)
  const timing = PRESENTATION_TIMING
  const compact = typeof window !== 'undefined' && (window.matchMedia('(max-width: 600px)').matches || navigator.hardwareConcurrency <= 4)

  const addSprite = (id: ImageId, x: number, y: number, width: number, height: number, alpha = 1, anchorX = 0.5, anchorY = 0.5, parent: Container = container): SpriteHandle | null => {
    const texture: Texture | undefined = textures.get(id)
    if (!texture) return null
    const sprite = new Sprite(texture)
    sprite.anchor.set(anchorX, anchorY)
    sprite.position.set(x, y)
    const baseScaleX = width / texture.width
    const baseScaleY = height / texture.height
    sprite.scale.set(baseScaleX, baseScaleY)
    sprite.alpha = 0
    parent.addChild(sprite)
    return { sprite, baseScaleX, baseScaleY, baseAlpha: alpha }
  }

  const showSprite = (handle: SpriteHandle, delay = 0, alpha = handle.baseAlpha): void => {
    timeline.set(handle.sprite, { alpha }, delay)
  }

  const showFallback = (delay: number, peak = 1, duration = 0.3, ease = 'power1.out'): void => {
    timeline.set(fallback, { alpha: peak }, delay)
    timeline.to(fallback, { alpha: 0, duration, ease }, delay)
  }

  const addStar = (x: number, y: number, size: number, delay: number, rotation = 0, lifetime = 0.24, tint?: number, peak = 1.15): void => {
    const star = addSprite('effect-sparkle', x, y, size, size, 0)
    if (!star) return
    if (tint !== undefined) star.sprite.tint = tint
    star.sprite.rotation = rotation
    star.sprite.scale.set(star.baseScaleX * 0.25, star.baseScaleY * 0.25)
    timeline.to(star.sprite, { alpha: 1, duration: lifetime * 0.16, ease: 'power1.out' }, delay)
    timeline.to(star.sprite.scale, { x: star.baseScaleX * peak, y: star.baseScaleY * peak, duration: lifetime * 0.45, ease: 'power2.out' }, delay)
    timeline.to(star.sprite, { alpha: 0, duration: lifetime * 0.62, ease: 'power1.in' }, delay + lifetime * 0.38)
    timeline.to(star.sprite.scale, { x: star.baseScaleX * 0.4, y: star.baseScaleY * 0.4, duration: lifetime * 0.55, ease: 'power1.in' }, delay + lifetime * 0.45)
  }

  const addSparkle = (x: number, y: number, size: number, delay: number, rotation = 0): void => {
    addStar(x, y, size, delay, rotation, 0.28)
  }

  const addBubble = (x: number, y: number, size: number, tint: number, delay: number, growDuration: number, holdDuration: number, popDuration: number, alpha = 0.78): void => {
    const radius = size * 0.5
    const bubble = new Graphics()
    bubble.circle(0, 0, radius).fill({ color: tint, alpha: 0.3 })
    bubble.circle(0, 0, radius).stroke({ color: 0xffffff, width: Math.max(2.4, size * 0.04), alpha: 0.85 })
    bubble.circle(0, 0, Math.max(2, radius - 3)).stroke({ color: tint, width: Math.max(1.4, size * 0.022), alpha: 0.5 })
    bubble.ellipse(-radius * 0.32, -radius * 0.36, radius * 0.32, radius * 0.17).fill({ color: 0xffffff, alpha: 0.82 })
    bubble.ellipse(radius * 0.34, radius * 0.4, radius * 0.12, radius * 0.07).fill({ color: 0xffffff, alpha: 0.45 })
    bubble.position.set(x, y)
    bubble.scale.set(0.45, 0.45)
    bubble.alpha = 0
    container.addChild(bubble)
    const grow = Math.max(0.05, growDuration)
    const pop = Math.max(0.06, popDuration)
    timeline.to(bubble, { alpha, duration: 0.045, ease: 'power1.out' }, delay)
    timeline.to(bubble.scale, { x: 1, y: 1, duration: grow, ease: 'back.out(1.6)' }, delay)
    timeline.to(bubble.scale, { x: 1.2, y: 1.2, duration: pop, ease: 'power2.out' }, delay + grow + holdDuration)
    timeline.to(bubble, { alpha: 0, duration: pop, ease: 'power1.in' }, delay + grow + holdDuration)
  }

  const addFragmentBurst = (x: number, y: number, colors: readonly number[], count: number, delay: number, spread: number, size: number, duration: number, seed: number): void => {
    const fragmentTexture = textures.get('effect-fragment')
    for (let index = 0; index < count; index++) {
      const angle = randomAt(seed, index, 7) * Math.PI * 2
      const distance = spread * (0.5 + randomAt(seed, index, 11) * 0.8)
      const spin = (randomAt(seed, index, 13) - 0.5) * 6
      const delayOffset = delay + randomAt(seed, index, 17) * 0.06
      const color = colors[index % colors.length] ?? 0xffffff
      const startX = x + Math.cos(angle) * 6
      const startY = y + Math.sin(angle) * 6
      const endX = x + Math.cos(angle) * distance
      const endY = y + Math.sin(angle) * distance + 20
      if (fragmentTexture) {
        const fragmentSize = size * (0.72 + randomAt(seed, index, 19) * 0.7)
        const fragment = addSprite('effect-fragment', startX, startY, fragmentSize, fragmentSize, 1)
        if (!fragment) continue
        fragment.sprite.tint = color
        fragment.sprite.rotation = angle + randomAt(seed, index, 23) * Math.PI
        fragment.sprite.scale.set(fragment.baseScaleX * 1.25, fragment.baseScaleY * 0.75)
        showSprite(fragment, delayOffset, 1)
        timeline.to(fragment.sprite, { x: endX, y: endY, rotation: fragment.sprite.rotation + spin, duration, ease: 'power2.out' }, delayOffset)
        timeline.to(fragment.sprite.scale, { x: fragment.baseScaleX * 0.45, y: fragment.baseScaleY * 0.35, duration, ease: 'power1.in' }, delayOffset)
        timeline.to(fragment.sprite, { alpha: 0, duration: duration * 0.55, ease: 'power1.in' }, delayOffset + duration * 0.45)
      } else {
        const chip = new Graphics()
        const radius = Math.max(3, size * 0.22)
        chip.poly([-radius, -radius * 0.5, radius * 0.7, -radius, radius, radius * 0.45, -radius * 0.25, radius * 0.9]).fill(color)
        chip.position.set(startX, startY)
        chip.rotation = angle
        chip.alpha = 0
        container.addChild(chip)
        timeline.set(chip, { alpha: 1 }, delayOffset)
        timeline.to(chip, { x: endX, y: endY, rotation: angle + spin, alpha: 0, duration, ease: 'power2.out' }, delayOffset)
      }
    }
  }

  const addBeamFlash = (x: number, y: number, width: number, height: number, rotation: number, delay: number, duration: number, alpha = 0.95, tint?: number): void => {
    const beam = addSprite('effect-beam', x, y, width, height, alpha)
    if (!beam) return
    if (tint !== undefined) beam.sprite.tint = tint
    beam.sprite.rotation = rotation
    beam.sprite.scale.set(beam.baseScaleX * 0.06, beam.baseScaleY * 0.7)
    showSprite(beam, delay, alpha)
    timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: duration * 0.34, ease: 'power2.out' }, delay)
    timeline.to(beam.sprite, { alpha: 0, duration: duration * 0.66, ease: 'power1.in' }, delay + duration * 0.34)
  }

  const addCellFlash = (x: number, y: number, size: number, delay: number, tint?: number, lifetime = 0.22): void => {
    addStar(x, y, size * 1.25, delay, 0, lifetime, tint)
    addStar(x, y, size * 0.65, delay + 0.01, Math.PI / 4, lifetime * 0.9, tint)
  }

  if (event.kind === 'booster') {
    if (event.booster === 'hammer') {
      const { x, y } = center(event.anchor)
      if (event.phase === 'activate') {
        const anticipation = timing.hammerAnticipationSeconds
        const ring = new Graphics()
        ring.circle(0, 0, 31).stroke({ color: 0xffdf8a, width: 3.4, alpha: 0.95 })
        ring.circle(0, 0, 25).stroke({ color: 0xffffff, width: 1.6, alpha: 0.55 })
        ring.position.set(x, y)
        ring.scale.set(1.32, 1.32)
        ring.alpha = 0
        container.addChild(ring)
        timeline.to(ring, { alpha: 0.95, duration: Math.min(0.07, anticipation * 0.4), ease: 'power1.out' }, 0)
        timeline.to(ring.scale, { x: 1, y: 1, duration: anticipation * 0.45, ease: 'back.out(2)' }, 0)
        timeline.to(ring, { alpha: 0, duration: Math.min(0.09, anticipation * 0.25), ease: 'power1.in' }, Math.max(0, anticipation - 0.09))

        const hammer = new Container()
        const head = new Graphics()
        head.roundRect(-24, -12, 48, 22, 6).fill(0x6b4a35).stroke({ color: 0x2f2119, width: 3 })
        head.roundRect(-24, -12, 12, 22, 4).fill(0x8f6a4d)
        const handle = new Graphics()
        handle.roundRect(-4, 6, 8, 46, 4).fill(0xd2a46e).stroke({ color: 0x5a3f2a, width: 2 })
        hammer.addChild(handle, head)
        hammer.position.set(x + 18, y - 128)
        hammer.rotation = -0.42
        hammer.alpha = 0
        container.addChild(hammer)
        timeline.to(hammer, { alpha: 1, duration: 0.06, ease: 'power1.out' }, 0)
        // Contact lands at hammerAnticipationSeconds; board damage/clear follows hammerRemovalDelaySeconds later.
        timeline.to(hammer, { x, y: y - 14, rotation: 0, duration: anticipation, ease: 'power2.in' }, 0)
        timeline.to(hammer, { rotation: 0.12, duration: 0.06, ease: 'power2.out' }, anticipation)
        timeline.to(hammer, { alpha: 0, duration: 0.08, ease: 'power1.in' }, anticipation + 0.02)
        addStar(x, y, 44, anticipation, Math.PI / 4, 0.16, 0xfff0c0, 0.8)
      } else if (event.phase === 'impact') {
        const recovery = Math.max(0.12, timing.hammerRecoverySeconds)
        const tint = 0xffe27a
        addStar(x, y, 190, 0, 0, recovery, 0xfff7e6, 1.3)
        addStar(x, y, 118, 0.01, Math.PI / 4, recovery * 0.9, tint, 1.2)
        addCellFlash(x, y, 58, 0, 0xffffff, recovery * 0.9)
        const shockwave = addSprite('effect-shockwave', x, y, 150, 150, 0.8)
        if (shockwave) {
          shockwave.sprite.scale.set(shockwave.baseScaleX * 0.25, shockwave.baseScaleY * 0.25)
          showSprite(shockwave, 0, 0.8)
          timeline.to(shockwave.sprite.scale, { x: shockwave.baseScaleX, y: shockwave.baseScaleY, duration: recovery * 0.85, ease: 'power2.out' }, 0)
          timeline.to(shockwave.sprite, { alpha: 0, duration: recovery * 0.65, ease: 'power1.in' }, recovery * 0.35)
        }
        addFragmentBurst(x, y, [tint, 0xffffff, 0x8f6a4d], compact ? 6 : 12, 0.01, 78, 23, recovery * 0.7, event.sequence + event.anchor)
        for (let index = 0; index < 6; index++) {
          const angle = index * Math.PI / 3 + 0.2
          const life = Math.max(0.08, Math.min(0.28, recovery - index * 0.012))
          addStar(x + Math.cos(angle) * (28 + (index % 2) * 12), y + Math.sin(angle) * (28 + (index % 2) * 12), 32, index * 0.012, angle, life, 0xffffff, 1.15)
        }
        timeline.to({}, { duration: recovery }, 0)
      } else {
        // Completion settle pulse so the hammer phase has an observable finish.
        const settle = Math.max(0.16, timing.hammerRecoverySeconds * 0.85)
        const ring = new Graphics()
        ring.circle(0, 0, 26).stroke({ color: 0xfff0c0, width: 3.2, alpha: 0.9 })
        ring.circle(0, 0, 18).stroke({ color: 0xffffff, width: 1.4, alpha: 0.6 })
        ring.position.set(x, y)
        ring.scale.set(0.6, 0.6)
        ring.alpha = 0
        container.addChild(ring)
        timeline.to(ring, { alpha: 0.9, duration: 0.05, ease: 'power1.out' }, 0)
        timeline.to(ring.scale, { x: 1.25, y: 1.25, duration: settle, ease: 'power2.out' }, 0)
        timeline.to(ring, { alpha: 0, duration: settle * 0.8, ease: 'power1.in' }, settle * 0.2)
        addStar(x, y, 70, 0, 0, settle, 0xfff7e6, 1.1)
        addSparkle(x, y, 36, 0.02, Math.PI / 4)
        timeline.to({}, { duration: settle }, 0)
      }
    } else if (event.booster === 'shuffle') {
      const cx = boardWidth / 2, cy = boardHeight / 2
      if (event.phase === 'activate') {
        const pulse = new Graphics()
        pulse.circle(0, 0, boardSpan * 0.44).stroke({ color: 0xfff0c0, width: 4, alpha: 0.85 })
        pulse.circle(0, 0, boardSpan * 0.34).stroke({ color: 0xffffff, width: 1.8, alpha: 0.5 })
        pulse.position.set(cx, cy)
        pulse.scale.set(1.45, 1.45)
        pulse.alpha = 0
        container.addChild(pulse)
        timeline.to(pulse, { alpha: 0.9, duration: 0.05, ease: 'power1.out' }, 0)
        timeline.to(pulse.scale, { x: 0.72, y: 0.72, duration: 0.18, ease: 'power2.in' }, 0)
        timeline.to(pulse, { alpha: 0, duration: 0.12, ease: 'power1.in' }, 0.09)
        const gather = compact ? 6 : 8
        for (let index = 0; index < gather; index++) {
          const angle = index * Math.PI * 2 / gather
          const life = 0.2
          addStar(cx + Math.cos(angle) * boardSpan * 0.31, cy + Math.sin(angle) * boardSpan * 0.31, 30, 0.02, angle, life, 0xfff4d0, 1.05)
        }
        timeline.to({}, { duration: 0.22 }, 0)
      } else if (event.phase === 'move') {
        const duration = timing.reshuffleSeconds
        const wave = addSprite('effect-shockwave', cx, cy, boardWidth * 0.96, boardHeight * 0.96, 0.42)
        if (wave) {
          wave.sprite.scale.set(wave.baseScaleX * 0.22, wave.baseScaleY * 0.22)
          wave.sprite.rotation = Math.PI / 4
          timeline.to(wave.sprite, { alpha: 0.42, duration: 0.12, ease: 'power1.out' }, 0)
          timeline.to(wave.sprite.scale, { x: wave.baseScaleX, y: wave.baseScaleY, duration, ease: 'power2.out' }, 0)
          timeline.to(wave.sprite, { rotation: Math.PI / 4 + 0.5, duration, ease: 'power1.out' }, 0)
          timeline.to(wave.sprite, { alpha: 0, duration: duration * 0.45, ease: 'power1.in' }, duration * 0.55)
        }
        const moves = event.moves.slice(0, compact ? 14 : 24)
        for (const [index, move] of moves.entries()) {
          const from = center(move.from), to = center(move.to)
          const delay = 0.02 + Math.min(duration * 0.4, index * 0.012)
          const life = Math.max(0.06, Math.min(0.28, duration - delay))
          addStar(from.x, from.y, 28, delay, index % 2 === 0 ? 0 : Math.PI / 4, life, 0xffffff, 1.15)
          const toDelay = Math.min(duration - 0.06, delay + duration * 0.45)
          const toLife = Math.max(0.05, Math.min(0.24, duration - toDelay))
          addStar(to.x, to.y, 38, toDelay, index % 3 === 0 ? Math.PI / 4 : 0, toLife, 0xfff4d0, 1.05)
        }
        const centerDelay = 0.03
        const centerLife = Math.max(0.08, Math.min(duration * 0.8, duration - centerDelay))
        addStar(cx, cy, 210, centerDelay, 0, centerLife, 0xfff0c0, 1.15)
        timeline.to({}, { duration }, 0)
      } else {
        // Completion settle pulse.
        const settle = 0.24
        const pulse = new Graphics()
        pulse.circle(0, 0, boardSpan * 0.42).stroke({ color: 0xfff4d8, width: 3.4, alpha: 0.9 })
        pulse.circle(0, 0, boardSpan * 0.3).stroke({ color: 0xffffff, width: 1.6, alpha: 0.55 })
        pulse.position.set(cx, cy)
        pulse.scale.set(0.72, 0.72)
        pulse.alpha = 0
        container.addChild(pulse)
        timeline.to(pulse, { alpha: 0.9, duration: 0.05, ease: 'power1.out' }, 0)
        timeline.to(pulse.scale, { x: 1.06, y: 1.06, duration: settle, ease: 'power2.out' }, 0)
        timeline.to(pulse, { alpha: 0, duration: settle * 0.8, ease: 'power1.in' }, settle * 0.2)
        addStar(cx, cy, 150, 0, 0, settle, 0xfff7e6, 1.1)
        addSparkle(cx, cy, 60, 0.02, Math.PI / 4)
        timeline.to({}, { duration: settle }, 0)
      }
    } else {
      const cx = boardWidth / 2, cy = boardHeight * 0.34
      addStar(cx, cy, 180, 0, 0, 0.34, 0xb7ff8a, 1.25)
      addStar(cx, cy, 110, 0.015, Math.PI / 4, 0.3, 0xffffff, 1.15)
      let burstEnd = 0
      for (let index = 0; index < event.amount; index++) {
        const plus = new Graphics()
        const size = 22
        plus.roundRect(-size, -7, size * 2, 14, 5).fill(0x63d65a).stroke({ color: 0x1d6b2a, width: 2.5 })
        plus.roundRect(-7, -size, 14, size * 2, 5).fill(0x63d65a).stroke({ color: 0x1d6b2a, width: 2.5 })
        plus.position.set(cx + (index - (event.amount - 1) / 2) * 46, cy)
        plus.scale.set(0.3, 0.3)
        plus.alpha = 0
        container.addChild(plus)
        const delay = index * 0.055
        timeline.to(plus, { alpha: 1, duration: 0.06, ease: 'power1.out' }, delay)
        timeline.to(plus.scale, { x: 1, y: 1, duration: 0.16, ease: 'back.out(2.4)' }, delay)
        timeline.to(plus, { alpha: 0, y: cy - 24, duration: 0.28, ease: 'power1.in' }, delay + 0.2)
        burstEnd = Math.max(burstEnd, delay + 0.48)
      }
      for (let index = 0; index < (compact ? 6 : 10); index++) {
        const angle = index * Math.PI * 2 / (compact ? 6 : 10)
        const delay = 0.02 + index * 0.014
        const life = Math.max(0.08, Math.min(0.28, burstEnd - delay))
        addStar(cx + Math.cos(angle) * (70 + (index % 3) * 18), cy + Math.sin(angle) * (34 + (index % 2) * 12), 30, delay, angle, life, 0xffffff, 1.15)
      }
      // Visible completion/settle pulse after the plus burst.
      const settleDuration = 0.18
      const settleAt = Math.max(Math.min(burstEnd, 0.5) - settleDuration, 0.3)
      const ring = new Graphics()
      ring.circle(0, 0, 34).stroke({ color: 0xb7ff8a, width: 3.4, alpha: 0.9 })
      ring.circle(0, 0, 24).stroke({ color: 0xffffff, width: 1.4, alpha: 0.55 })
      ring.position.set(cx, cy)
      ring.scale.set(0.65, 0.65)
      ring.alpha = 0
      container.addChild(ring)
      timeline.to(ring, { alpha: 0.9, duration: 0.05, ease: 'power1.out' }, settleAt)
      timeline.to(ring.scale, { x: 1.22, y: 1.22, duration: settleDuration, ease: 'power2.out' }, settleAt)
      timeline.to(ring, { alpha: 0, duration: settleDuration * 0.8, ease: 'power1.in' }, settleAt + settleDuration * 0.2)
      addStar(cx, cy, 100, settleAt, 0, settleDuration, 0xfff7e6, 1.1)
      const total = Math.max(burstEnd + 0.02, settleAt + settleDuration)
      timeline.to({}, { duration: total }, 0)
    }
  } else if (event.kind === 'damage') {
    const cells = event.cells
    const hasSparkle = textures.has('effect-sparkle')
    const hasFragment = textures.has('effect-fragment')
    if (!hasSparkle && !hasFragment) {
      for (const cell of cells) {
        const { x, y } = center(cell)
        fallback.circle(x, y, 22).fill({ color: 0xffffff, alpha: 0.65 })
      }
      showFallback(0, 1, timing.damageSeconds)
    }
    const maxDamageCells = compact ? 7 : 12
    cells.slice(0, maxDamageCells).forEach((cell) => {
      const { x, y } = center(cell)
      // Cell offsets are supplied by the driver (stripe propagation); no local stagger.
      const delay = cellDelays?.get(cell) ?? 0
      addStar(x, y, 24, delay + 0.015, Math.PI / 4 + (randomAt(event.sequence, cell, 2) - 0.5) * 0.9, timing.crushWindupSeconds, 0xffffff, 0.9)
      addStar(x, y, 32, delay + timing.crushWindupSeconds * 0.9, (randomAt(event.sequence, cell, 0) - 0.5) * 0.8, 0.24, 0xffffff)
      addStar(x, y, 18, delay + timing.crushWindupSeconds * 0.95, Math.PI / 4 + (randomAt(event.sequence, cell, 1) - 0.5) * 0.8, 0.2, 0xfff3c4)
      if (hasSparkle && (!compact || cells.indexOf(cell) % 2 === 0)) addSparkle(x, y, 22, delay + timing.crushWindupSeconds * 0.9, (randomAt(event.sequence, cell, 0) - 0.5) * 0.7)
      if (hasFragment && (!compact || cells.indexOf(cell) < 4)) addFragmentBurst(x, y, [colorAt?.(cell) ?? 0xfff5d8, 0xffffff], 1, delay + timing.crushWindupSeconds * 0.9, 30, 22, timing.damageSeconds, event.sequence + cell)
    })
  } else if (event.kind === 'conversion') {
    const { x, y } = center(event.anchor)
    const conversionDuration = timing.bombConversionSeconds
    // Feedback starts at the driver's conversion feedback milestone and finishes
    // within bombConversionSeconds. Appearance is applied by PixiBoard's pending art.
    const grow = conversionDuration * 0.35
    const pop = conversionDuration * 0.35
    addBubble(x, y, cellExtent * 0.92, 0xfff0b0, 0, grow, 0, pop, 0.85)
    addStar(x, y, 74, 0, 0, conversionDuration * 0.78, 0xffe27a)
    addStar(x, y, 44, 0.01, Math.PI / 4, conversionDuration * 0.68, 0xffffff)
    addCellFlash(x, y, 44, conversionDuration * 0.1, 0xffffff, conversionDuration * 0.55)
    addFragmentBurst(x, y, [COLOR_HEX[event.color], 0xffffff, 0xffe27a], compact ? 3 : 5, 0.02, 36, 17, conversionDuration * 0.55, event.sequence + event.anchor)
    if (!textures.has('effect-sparkle')) {
      fallback.circle(x, y, 28).fill({ color: 0xffdc70, alpha: 0.55 })
      showFallback(0, 1, conversionDuration * 0.88)
    }
  } else if (event.kind === 'combo') {
    const { x, y } = center(event.anchor)
    const merge = timing.wrappedStripeMergeSeconds
    const phaseGap = timing.wrappedStripePhaseStaggerSeconds
    const wrappedColor = COLOR_HEX[event.color]
    const beamTint = COLOR_HEX[event.stripeColor]
    const giant = addSprite(`candy-${event.color}-wrapped` as ImageId, x, y, 98, 98, 1)
    if (giant) {
      showSprite(giant, 0, 1)
      giant.sprite.scale.set(giant.baseScaleX * 0.25, giant.baseScaleY * 0.25)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.18, y: giant.baseScaleY * 1.18, duration: merge * 0.42, ease: 'back.out(2.2)' }, 0)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.08, y: giant.baseScaleY * 1.24, duration: merge * 0.14, ease: 'sine.inOut' }, merge * 0.42)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.22, y: giant.baseScaleY * 1.05, duration: merge * 0.14, ease: 'sine.inOut' }, merge * 0.56)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.14, y: giant.baseScaleY * 1.12, duration: merge * 0.12, ease: 'sine.inOut' }, merge * 0.7)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.5, y: giant.baseScaleY * 1.5, duration: 0.16, ease: 'power2.out' }, merge * 0.82)
      timeline.to(giant.sprite, { alpha: 0, duration: 0.16, ease: 'power1.in' }, merge)
      timeline.to(giant.sprite, { rotation: 0.09, duration: merge * 0.16, ease: 'sine.inOut' }, merge * 0.12)
      timeline.to(giant.sprite, { rotation: -0.09, duration: merge * 0.18, ease: 'sine.inOut' }, merge * 0.28)
      timeline.to(giant.sprite, { rotation: 0.06, duration: merge * 0.18, ease: 'sine.inOut' }, merge * 0.46)
      timeline.to(giant.sprite, { rotation: -0.05, duration: merge * 0.18, ease: 'sine.inOut' }, merge * 0.64)
      timeline.to(giant.sprite, { rotation: 0, duration: merge * 0.16, ease: 'sine.inOut' }, merge * 0.8)
      const stripeOverlay = new Graphics()
      stripeOverlay.roundRect(-34, -34, 68, 8, 4).fill({ color: 0x8a4a22, alpha: 0.36 })
      stripeOverlay.roundRect(-42, -10, 84, 8, 4).fill({ color: 0xffffff, alpha: 0.42 })
      stripeOverlay.roundRect(-34, 14, 68, 8, 4).fill({ color: 0x8a4a22, alpha: 0.36 })
      stripeOverlay.position.set(x, y)
      stripeOverlay.alpha = 0
      container.addChild(stripeOverlay)
      timeline.to(stripeOverlay, { alpha: 0.9, duration: merge * 0.3, ease: 'power1.out' }, 0)
      timeline.to(stripeOverlay.scale, { x: 1.24, y: 1.24, duration: merge * 0.5, ease: 'back.out(2)' }, 0)
      timeline.to(stripeOverlay, { alpha: 0, duration: 0.16, ease: 'power1.in' }, merge)
    } else {
      fallback.circle(x, y, 36).fill({ color: wrappedColor, alpha: 0.75 }).stroke({ color: 0xffffff, width: 5 })
      showFallback(0, 1, merge, 'power1.in')
    }
    addStar(x, y, 250, merge, 0, 0.38, 0xffffff, 1.35)
    addStar(x, y, 165, merge + 0.015, Math.PI / 4, 0.34, 0xffffff, 1.25)
    addBeamFlash(x, y, 300, 64, 0, merge, 0.32, 0.95, 0xfff4d8)
    addBeamFlash(x, y, 300, 54, Math.PI / 2, merge + 0.01, 0.32, 0.9, 0xfff4d8)
    addFragmentBurst(x, y, [wrappedColor, beamTint, 0xffffff, 0xffe27a], compact ? 12 : 22, merge, 94, 26, 0.55, event.sequence)
    for (let index = 0; index < 12; index++) {
      const angle = index * Math.PI / 6
      addSparkle(x + Math.cos(angle) * (30 + (index % 3) * 12), y + Math.sin(angle) * (30 + (index % 3) * 12), 38, merge + index * 0.01, angle)
    }
    const phases = event.stripe === 'horizontal'
      ? [{ orientation: 'horizontal' as const, lines: event.rows, start: merge }, { orientation: 'vertical' as const, lines: event.columns, start: merge + phaseGap }]
      : [{ orientation: 'vertical' as const, lines: event.columns, start: merge }, { orientation: 'horizontal' as const, lines: event.rows, start: merge + phaseGap }]
    let maxTravel = 0
    for (const phase of phases) {
      const horizontal = phase.orientation === 'horizontal'
      // Phase travel uses the same stripe propagation rate as impact scheduling.
      const travel = Math.max(0.14, stripePropagationSeconds(0, (horizontal ? columns : rows) - 1, phase.orientation, columns, timing, rows))
      maxTravel = Math.max(maxTravel, travel)
      const band = new Graphics()
      const bandCellExtent = horizontal ? cellExtentY : cellExtentX
      for (const line of phase.lines) {
        const lineCenter = (line + 0.5) * bandCellExtent
        const bandWidth = bandCellExtent * 0.86
        if (horizontal) {
          band.rect(0, lineCenter - bandWidth / 2, boardWidth, bandWidth).fill({ color: beamTint, alpha: 0.36 })
          band.rect(0, lineCenter - 12, boardWidth, 24).fill({ color: 0xffffff, alpha: 0.68 })
        } else {
          band.rect(lineCenter - bandWidth / 2, 0, bandWidth, boardHeight).fill({ color: beamTint, alpha: 0.36 })
          band.rect(lineCenter - 12, 0, 24, boardHeight).fill({ color: 0xffffff, alpha: 0.68 })
        }
      }
      container.addChild(band)
      band.alpha = 0
      timeline.to(band, { alpha: 1, duration: 0.1, ease: 'power1.out' }, phase.start)
      timeline.to(band, { alpha: 0, duration: travel * 0.65, ease: 'power1.in' }, phase.start + travel * 0.35)
      for (const line of phase.lines) {
        const beamX = horizontal ? boardWidth / 2 : (line + 0.5) * cellExtentX
        const beamY = horizontal ? (line + 0.5) * cellExtentY : boardHeight / 2
        const beamLength = horizontal ? boardWidth : boardHeight
        const beam = addSprite('effect-beam', beamX, beamY, beamLength, 86, 1)
        if (!beam) continue
        beam.sprite.tint = beamTint
        if (!horizontal) beam.sprite.rotation = Math.PI / 2
        beam.sprite.scale.set(beam.baseScaleX * 0.06, beam.baseScaleY * 0.55)
        showSprite(beam, phase.start, 1)
        timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: 0.14, ease: 'power2.out' }, phase.start)
        timeline.to(beam.sprite, { alpha: 0, duration: travel * 0.75, ease: 'power1.in' }, phase.start + travel * 0.25)
        const core = addSprite('effect-beam', beamX, beamY, beamLength, 42, 0.95)
        if (!core) continue
        if (!horizontal) core.sprite.rotation = Math.PI / 2
        core.sprite.scale.set(core.baseScaleX * 0.06, core.baseScaleY * 0.62)
        showSprite(core, phase.start, 0.95)
        timeline.to(core.sprite.scale, { x: core.baseScaleX, y: core.baseScaleY, duration: 0.14, ease: 'power2.out' }, phase.start)
        timeline.to(core.sprite, { alpha: 0, duration: travel * 0.75, ease: 'power1.in' }, phase.start + travel * 0.25)
      }
    }
    timeline.to({}, { duration: merge + phaseGap + maxTravel }, 0)
  } else if (event.kind === 'creation') {
    const { x, y } = center(event.anchor)
    const isBomb = event.special === 'bomb'
    const duration = isBomb ? timing.bombCreationSeconds : timing.specialCreationSeconds
    // Color Bomb creation bursts quickly; Wrapped materializes inside the orb longer.
    const burst = isBomb ? duration * 0.22 : duration * 0.5
    const remaining = Math.max(0.08, duration - burst)
    const tint = isBomb ? 0xffe27a : COLOR_HEX[event.color]
    const bombColors = [0xffffff, 0xffd13b, 0xff922f, 0xe83c53, 0x45b953, 0x3297ee, 0xa450d7]
    if (!textures.has('effect-sparkle')) {
      fallback.circle(x, y, isBomb ? 40 : 32).fill({ color: 0xffffff, alpha: 0.85 })
      showFallback(0, 1, burst)
    }
    // The special materializes inside a glowing orb, then the orb pops into a star/chunk burst.
    addBubble(x, y, isBomb ? 108 : 90, isBomb ? 0xfff0b8 : tint, 0, burst * 0.72, burst * 0.1, duration * 0.24, 0.86)
    addStar(x, y, isBomb ? 76 : 58, burst * 0.34, Math.PI / 4, burst * 0.8, 0xffffff, 0.85)
    const chunkColors = isBomb ? bombColors : [tint, 0xffffff, 0xfff0d0, tint]
    // Candy bits swirl inside the materializing orb before the main burst.
    addFragmentBurst(x, y, chunkColors, compact ? (isBomb ? 5 : 4) : (isBomb ? 9 : 6), burst * 0.78, 16, isBomb ? 25 : 21, 0.2, event.sequence + event.anchor + 7)
    addBeamFlash(x, y, isBomb ? 260 : 195, isBomb ? 64 : 50, 0, burst, remaining, 0.95, 0xfff3d2)
    addBeamFlash(x, y, isBomb ? 165 : 125, 42, Math.PI / 2, burst + 0.01, Math.max(0.06, remaining - 0.01), 0.7, 0xfff6e0)
    addStar(x, y, isBomb ? 150 : 112, burst, 0, Math.max(0.08, remaining), isBomb ? 0xfff2c0 : 0xffffff, 1.3)
    addStar(x, y, isBomb ? 86 : 64, burst + 0.015, Math.PI / 4, Math.max(0.08, remaining - 0.015), 0xffffff, 1.2)
    addFragmentBurst(x, y, chunkColors, compact ? (isBomb ? 10 : 7) : (isBomb ? 22 : 14), burst + 0.01, isBomb ? 92 : 68, isBomb ? 36 : 31, Math.max(0.08, remaining - 0.01), event.sequence + event.anchor)
    const sparkleCount = compact ? (isBomb ? 7 : 5) : (isBomb ? 14 : 9)
    for (let index = 0; index < sparkleCount; index++) {
      const angle = index * Math.PI * 2 / sparkleCount + (randomAt(event.sequence, event.anchor, index + 3) - 0.5) * 0.4
      const distance = (isBomb ? 48 : 38) + randomAt(event.sequence, event.anchor, index + 13) * 22
      const sparkleDelay = burst + duration * 0.04 + index * 0.01
      addStar(
        x + Math.cos(angle) * distance * 0.55,
        y + Math.sin(angle) * distance * 0.55,
        26 + randomAt(event.sequence, event.anchor, index + 23) * 18,
        sparkleDelay,
        angle,
        Math.max(0.04, duration - sparkleDelay),
        index % 3 === 0 ? (isBomb ? bombColors[(index + 1) % bombColors.length]! : tint) : 0xffffff,
        1.05,
      )
    }
  } else if (event.special === 'horizontal' || event.special === 'vertical') {
    const { x: anchorX, y: anchorY } = center(event.anchor)
    const horizontal = event.special === 'horizontal'
    const row = Math.floor(event.anchor / columns)
    const column = event.anchor % columns
    const cells = event.targetCells?.length
      ? event.targetCells
      : Array.from({ length: horizontal ? columns : rows }, (_, offset) => horizontal ? row * columns + offset : offset * columns + column)
    const anchorLine = horizontal ? column : row
    const beamTint = event.color ? COLOR_HEX[event.color] : 0xfff8e8
    const anticipation = timing.stripeAnticipationSeconds
    let beamDrawn = false
    for (const direction of [-1, 1] as const) {
      const far = cells.reduce((current, cell) => {
        const line = horizontal ? cell % columns : Math.floor(cell / columns)
        if ((line - anchorLine) * direction <= 0) return current
        return direction > 0 ? Math.max(current, line) : Math.min(current, line)
      }, anchorLine)
      if (far === anchorLine) continue
      const distance = Math.abs(far - anchorLine)
      const farCell = horizontal ? row * columns + (anchorLine + direction * distance) : (anchorLine + direction * distance) * columns + column
      const propagation = Math.max(0, stripePropagationSeconds(event.anchor, farCell, event.special, columns, timing, rows))
      const length = (distance + 0.5) * (horizontal ? cellExtentX : cellExtentY)
      const beam = addSprite('effect-beam', anchorX, anchorY, length, 88, 0.95, direction > 0 ? 0 : 1, 0.5)
      if (!beam) continue
      beamDrawn = true
      beam.sprite.tint = beamTint
      if (!horizontal) beam.sprite.rotation = Math.PI / 2
      beam.sprite.scale.set(beam.baseScaleX * 0.04, beam.baseScaleY * 0.7)
      showSprite(beam, anticipation, 0.95)
      timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: propagation, ease: 'power2.out' }, anticipation)
      timeline.to(beam.sprite, { alpha: 0, duration: 0.12, ease: 'power1.in' }, anticipation + propagation - 0.04)
      const core = addSprite('effect-beam', anchorX, anchorY, length, 44, 1, direction > 0 ? 0 : 1, 0.5)
      if (!core) continue
      if (!horizontal) core.sprite.rotation = Math.PI / 2
      core.sprite.scale.set(core.baseScaleX * 0.04, core.baseScaleY * 0.7)
      showSprite(core, anticipation, 1)
      timeline.to(core.sprite.scale, { x: core.baseScaleX, y: core.baseScaleY, duration: propagation, ease: 'power2.out' }, anticipation)
      timeline.to(core.sprite, { alpha: 0, duration: 0.12, ease: 'power1.in' }, anticipation + propagation - 0.04)
    }
    if (!beamDrawn) {
      if (horizontal) fallback.rect(Math.min(...cells.map(cell => (cell % columns) * cellExtentX)), anchorY - 10, (Math.max(...cells.map(cell => cell % columns)) - Math.min(...cells.map(cell => cell % columns)) + 1) * cellExtentX, 20).fill({ color: 0xffffff, alpha: 0.82 })
      else fallback.rect(anchorX - 10, Math.min(...cells.map(cell => Math.floor(cell / columns) * cellExtentY)), 20, (Math.max(...cells.map(cell => Math.floor(cell / columns))) - Math.min(...cells.map(cell => Math.floor(cell / columns))) + 1) * cellExtentY).fill({ color: 0xffffff, alpha: 0.82 })
      showFallback(anticipation, 1, 0.24)
    }
    for (const [index, cell] of cells.entries()) {
      const point = center(cell)
      const delay = anticipation + Math.max(0, stripePropagationSeconds(event.anchor, cell, event.special, columns, timing, rows))
      addCellFlash(point.x, point.y, 40, delay, 0xffffff, 0.24)
      if (!compact || index % 2 === 0) addFragmentBurst(point.x, point.y, [beamTint, 0xffffff], compact ? 1 : 2, delay + 0.025, 30, 16, 0.36, event.sequence + cell)
      if (cell !== event.anchor && (!compact || index % 2 === 0)) addSparkle(point.x, point.y, 34, delay + 0.02, (randomAt(event.sequence, cell, 3) - 0.5) * 0.8)
    }
    addStar(anchorX, anchorY, 112, anticipation * 0.5, horizontal ? 0 : Math.PI / 2, 0.28, 0xffffff, 1.25)
    addSparkle(anchorX, anchorY, 58, anticipation * 0.6, horizontal ? Math.PI / 4 : -Math.PI / 4)
  } else if (event.special === 'wrapped') {
    const { x, y } = center(event.anchor)
    const first = event.phase === 'first'
    const impactAt = first ? timing.wrappedFirstBlastImpactSeconds : timing.wrappedSecondBlastImpactSeconds
    const window = first ? timing.wrappedFirstBlastSeconds : timing.wrappedSecondBlastSeconds
    const blast = Math.max(0.1, window - impactAt)
    const baseColor = colorAt?.(event.anchor) ?? 0xffe1a8

    // Charging / armed anticipation before the blast (distinct for second phase).
    const charge = new Graphics()
    const chargeRadius = first ? 34 : 42
    charge.circle(0, 0, chargeRadius).stroke({ color: first ? 0xffe1a8 : 0xfff0c0, width: first ? 3 : 4.2, alpha: 0.9 })
    if (!first) charge.circle(0, 0, chargeRadius * 0.62).stroke({ color: 0xffffff, width: 2, alpha: 0.7 })
    charge.position.set(x, y)
    charge.scale.set(first ? 1.35 : 1.55, first ? 1.35 : 1.55)
    charge.alpha = 0
    container.addChild(charge)
    timeline.to(charge, { alpha: 0.92, duration: Math.max(0.02, impactAt * 0.45), ease: 'power1.out' }, 0)
    timeline.to(charge.scale, { x: first ? 0.72 : 0.6, y: first ? 0.72 : 0.6, duration: impactAt, ease: 'power2.in' }, 0)
    timeline.to(charge, { alpha: 0, duration: Math.max(0.02, impactAt * 0.25), ease: 'power1.in' }, Math.max(0, impactAt - impactAt * 0.25))

    if (!textures.has('effect-sparkle')) {
      fallback.circle(x, y, first ? 40 : 48).fill({ color: 0xffdc70, alpha: 0.55 }).stroke({ color: 0xffffff, width: 5 })
      showFallback(impactAt, 1, blast, 'power1.out')
    }
    addStar(x, y, first ? 205 : 255, impactAt, 0, blast * 0.95, 0xfff7e6, 1.32)
    addStar(x, y, first ? 135 : 175, impactAt + 0.015, Math.PI / 4, blast * 0.85, 0xffffff, 1.25)
    addBeamFlash(x, y, first ? 230 : 300, first ? 56 : 68, 0, impactAt, blast * 0.85, 0.95, 0xfff2cf)
    addBeamFlash(x, y, first ? 230 : 300, first ? 50 : 60, Math.PI / 2, impactAt + 0.01, blast * 0.85, 0.88, 0xfff2cf)
    addBeamFlash(x, y, first ? 185 : 235, first ? 42 : 52, Math.PI / 4, impactAt + 0.02, blast * 0.7, 0.72, 0xffffff)
    addBeamFlash(x, y, first ? 185 : 235, first ? 42 : 52, -Math.PI / 4, impactAt + 0.02, blast * 0.7, 0.72, 0xffffff)
    addFragmentBurst(x, y, [baseColor, 0xfff0c8, 0xffffff, baseColor], compact ? (first ? 8 : 11) : (first ? 15 : 21), impactAt + 0.02, first ? 82 : 104, first ? 24 : 27, blast * 1.4, event.sequence + event.anchor)
    const flashDuration = Math.max(0.12, blast * 0.78)
    for (const cell of event.targetCells) {
      const point = center(cell)
      // Second blast impact matches the damage cell delays exactly (no local drift).
      const delay = impactAt + (cellDelays?.get(cell) ?? 0)
      addCellFlash(point.x, point.y, first ? 40 : 44, delay, 0xffffff, flashDuration)
    }
    const wrapSparkles = compact ? 4 : 8
    for (let index = 0; index < wrapSparkles; index++) {
      const angle = index * Math.PI * 2 / wrapSparkles
      addSparkle(x + Math.cos(angle) * (28 + (index % 2) * 14), y + Math.sin(angle) * (28 + (index % 2) * 14), first ? 38 : 44, impactAt + index * 0.014, angle)
    }
    if (first) {
      // Armed pulse between the first blast and the second blast onset.
      const armedUntil = Math.max(window, timing.wrappedInterBlastAnticipationSeconds)
      const armedStart = Math.min(armedUntil - 0.08, impactAt + blast * 0.55)
      const armedDuration = Math.max(0.06, armedUntil - armedStart)
      const armedRing = new Graphics()
      armedRing.circle(0, 0, 26).stroke({ color: 0xfff0c0, width: 3, alpha: 0.9 })
      armedRing.position.set(x, y)
      armedRing.scale.set(0.82, 0.82)
      armedRing.alpha = 0
      container.addChild(armedRing)
      const fadeIn = Math.min(0.05, armedDuration * 0.25)
      const fadeOut = Math.max(0.04, armedDuration * 0.35)
      timeline.to(armedRing, { alpha: 0.85, duration: fadeIn, ease: 'power1.out' }, armedStart)
      timeline.to(armedRing.scale, { x: 1.12, y: 1.12, duration: armedDuration * 0.5, ease: 'sine.inOut' }, armedStart)
      timeline.to(armedRing.scale, { x: 0.92, y: 0.92, duration: armedDuration * 0.5, ease: 'sine.inOut' }, armedStart + armedDuration * 0.5)
      timeline.to(armedRing, { alpha: 0, duration: fadeOut, ease: 'power1.in' }, armedUntil - fadeOut)
      timeline.to({}, { duration: armedUntil }, 0)
    } else {
      for (let index = 0; index < 4; index++) {
        const angle = index * Math.PI / 2 + Math.PI / 4
        const arc = addSprite('effect-electric-arc', x + Math.cos(angle) * 30, y + Math.sin(angle) * 30, 62, 62, 0.9)
        if (!arc) continue
        arc.sprite.rotation = angle
        arc.sprite.scale.set(arc.baseScaleX * 0.55, arc.baseScaleY * 0.55)
        const delay = impactAt + index * 0.02
        showSprite(arc, delay, 0.9)
        timeline.to(arc.sprite.scale, { x: arc.baseScaleX * 1.1, y: arc.baseScaleY * 1.1, duration: blast * 0.82, ease: 'power2.out' }, delay)
        timeline.to(arc.sprite, { alpha: 0, duration: blast * 0.82, ease: 'power1.in' }, delay)
      }
      timeline.to({}, { duration: window }, 0)
    }
  } else if (event.special === 'bomb') {
    const { x, y } = center(event.anchor)
    const tint = event.targetColor ? COLOR_HEX[event.targetColor] : undefined
    const targetCells = event.targetCells
    const beamStart = timing.bombAnticipationSeconds
    const beamDuration = timing.bombBeamSeconds
    const ringStart = beamStart + beamDuration
    let fallbackDuration = 0
    if (targetCells && targetCells.length > 0) {
      const maxVisuals = compact ? 12 : MAX_BOMB_TARGET_VISUALS
      const visuals = targetCells.length <= maxVisuals
        ? targetCells
        : Array.from({ length: maxVisuals }, (_, index) => targetCells[Math.min(targetCells.length - 1, Math.floor(index * targetCells.length / maxVisuals))]!)
      const seen = new Set<number>()
      visuals.forEach(cell => {
        if (cell === event.anchor || seen.has(cell)) return
        seen.add(cell)
        const point = center(cell)
        // Beam start synchronized to bombAnticipationSeconds without per-index .012 drift.
        const beamStartAt = beamStart
        const ringAt = ringStart
        const dx = point.x - x, dy = point.y - y
        const distance = Math.hypot(dx, dy)
        if (distance > 1) {
          const beamAngle = Math.atan2(dy, dx)
          const beam = addSprite('effect-beam', x, y, distance, 38, 0.95, 0, 0.5)
          if (beam) {
            beam.sprite.tint = tint ?? 0xfff0c0
            beam.sprite.rotation = beamAngle
            beam.sprite.scale.set(beam.baseScaleX * 0.08, beam.baseScaleY * 0.65)
            showSprite(beam, beamStartAt, 0.95)
            timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: beamDuration, ease: 'power2.out' }, beamStartAt)
            timeline.to(beam.sprite, { alpha: 0, duration: beamDuration * 0.75, ease: 'power1.in' }, beamStartAt + beamDuration * 0.62)
          }
          const core = addSprite('effect-beam', x, y, distance, 18, 1, 0, 0.5)
          if (core) {
            core.sprite.rotation = beamAngle
            core.sprite.scale.set(core.baseScaleX * 0.08, core.baseScaleY * 0.65)
            showSprite(core, beamStartAt, 1)
            timeline.to(core.sprite.scale, { x: core.baseScaleX, y: core.baseScaleY, duration: beamDuration, ease: 'power2.out' }, beamStartAt)
            timeline.to(core.sprite, { alpha: 0, duration: beamDuration * 0.75, ease: 'power1.in' }, beamStartAt + beamDuration * 0.62)
          }
        }
        addCellFlash(point.x, point.y, 46, ringAt, 0xffffff, 0.25)
        addSparkle(point.x, point.y, 44, ringAt + 0.03)
        addFragmentBurst(point.x, point.y, [tint ?? 0xffe27a, 0xffffff], compact ? 1 : 2, ringAt + 0.02, 32, 17, 0.36, event.sequence + cell)
      })
      if (!textures.has('effect-sparkle')) {
        fallback.circle(x, y, 30).fill({ color: tint ?? 0xffffff, alpha: 0.45 })
        fallbackDuration = Math.max(fallbackDuration, 0.42)
      }
    }
    const centerTint = tint ?? 0xffe27a
    if (!textures.has('effect-sparkle')) {
      fallback.circle(x, y, 100).fill({ color: 0xffdc70, alpha: 0.5 }).stroke({ color: 0xffffff, width: 5 })
      fallbackDuration = Math.max(fallbackDuration, 0.28)
    }
    if (fallbackDuration > 0) showFallback(0, 1, fallbackDuration)
    addStar(x, y, 250, 0, 0, 0.5, 0xffffff, 1.35)
    addStar(x, y, 185, 0.01, Math.PI / 4, 0.46, centerTint, 1.25)
    addStar(x, y, 112, 0.03, -Math.PI / 4, 0.38, 0xffffff, 1.15)
    addBeamFlash(x, y, boardWidth * 0.9, 88, 0, 0, 0.42, 0.95, 0xfff4d0)
    addBeamFlash(x, y, boardHeight * 0.82, 70, Math.PI / 2, 0.01, 0.42, 0.85, 0xfff4d0)
    addFragmentBurst(x, y, [0xffffff, 0xffd13b, 0xff922f, 0xe83c53, 0x45b953, 0x3297ee, 0xa450d7], compact ? 10 : 18, 0.02, 105, 25, 0.55, event.sequence + event.anchor)
    for (let index = 0; index < 4; index++) {
      const angle = index * Math.PI / 2 + (randomAt(event.sequence, event.anchor, index) - 0.5) * 0.6
      const radius = 28 + randomAt(event.sequence, event.anchor, index + 7) * 16
      const arc = addSprite('effect-electric-arc', x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 58, 58, 0.95)
      if (!arc) continue
      arc.sprite.rotation = angle + (randomAt(event.sequence, event.anchor, index + 12) - 0.5) * 1.2
      arc.sprite.scale.set(arc.baseScaleX * 0.8, arc.baseScaleY * 0.8)
      const delay = ringStart + index * 0.03
      showSprite(arc, delay, 0.95)
      timeline.to(arc.sprite.scale, { x: arc.baseScaleX * 1.25, y: arc.baseScaleY * 1.25, duration: 0.28, ease: 'power2.out' }, delay)
      timeline.to(arc.sprite, { alpha: 0, duration: 0.28, ease: 'power1.in' }, delay)
    }
    for (let index = 0; index < 6; index++) {
      const angle = randomAt(event.sequence, event.anchor, index + 21) * Math.PI * 2
      const radius = 22 + randomAt(event.sequence, event.anchor, index + 31) * 42
      addSparkle(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 32 + randomAt(event.sequence, event.anchor, index + 41) * 22, ringStart + index * 0.02, angle)
    }
  } else {
    const from = center(event.anchor)
    const to = event.target === undefined ? from : center(event.target)
    const dx = to.x - from.x
    const dy = to.y - from.y
    const distance = Math.hypot(dx, dy)
    const direction = distance > 0 ? Math.atan2(dy, dx) : -Math.PI / 2
    const bend = distance > 0 ? Math.min(28, distance * 0.18) : 0
    const controlX = (from.x + to.x) / 2 - Math.sin(direction) * bend
    const controlY = (from.y + to.y) / 2 + Math.cos(direction) * bend
    const impactStart = FISH_TRAVEL_DURATION
    addStar(to.x, to.y, 48, impactStart, 0, FISH_TRAVEL_DURATION * 0.85, 0xffffff, 0.95)
    const fishGroup = new Container()
    fishGroup.position.set(from.x, from.y)
    container.addChild(fishGroup)
    const fishArt = (event.color ? `candy-${event.color}-fish` : 'special-fish') as ImageId
    const hasColoredFish = Boolean(event.color) && textures.has(fishArt)
    // Colored fish artwork faces left; special-fish and the fallback graphic face right.
    const fishFacingOffset = hasColoredFish ? Math.PI : 0
    const fish = addSprite(textures.has(fishArt) ? fishArt : 'special-fish', 0, 0, 58, 58, 1, 0.5, 0.5, fishGroup)
    if (fish) showSprite(fish, 0, 1)
    else {
      const shape = new Graphics()
      shape.ellipse(0, 0, 19, 11).fill(0xffffff).poly([-14, 0, -26, -11, -26, 11]).fill(0xffffff)
      fishGroup.addChild(shape)
    }
    if (event.impact) {
      const decoration = new Graphics()
      if (event.impact === 'wrapped') {
        decoration.roundRect(-4, -21, 8, 42, 4).fill({ color: 0xffffff, alpha: 0.95 })
        decoration.roundRect(-21, -4, 42, 8, 4).fill({ color: 0xffffff, alpha: 0.95 })
        decoration.circle(0, 0, 25).stroke({ color: 0xffe58a, width: 3, alpha: 0.9 })
      } else {
        const horizontal = event.impact === 'horizontal'
        const bars = horizontal
          ? [[-10, 30, 5], [-3.5, 40, 5], [3.5, 40, 5], [10, 30, 5]]
          : [[-10, 22, 5], [-3.5, 32, 5], [3.5, 32, 5], [10, 22, 5]]
        for (const [offset, length, thickness] of bars) {
          if (offset === undefined || length === undefined || thickness === undefined) continue
          if (horizontal) decoration.roundRect(-length / 2, offset - thickness / 2, length, thickness, thickness / 2).fill({ color: 0xffffff, alpha: 0.92 })
          else decoration.roundRect(offset - thickness / 2, -length / 2, thickness, length, thickness / 2).fill({ color: 0xffffff, alpha: 0.92 })
        }
      }
      fishGroup.addChild(decoration)
    }
    fishGroup.rotation = direction + fishFacingOffset
    fishGroup.scale.set(0.86, 0.86)
    const travel = { t: 0 }
    timeline.to(travel, {
      t: 1,
      duration: FISH_TRAVEL_DURATION,
      ease: 'power1.inOut',
      onUpdate: () => {
        const t = travel.t, inverse = 1 - t
        fishGroup.x = inverse * inverse * from.x + 2 * inverse * t * controlX + t * t * to.x
        fishGroup.y = inverse * inverse * from.y + 2 * inverse * t * controlY + t * t * to.y
        fishGroup.rotation = direction + fishFacingOffset + Math.sin(t * Math.PI * 5) * 0.14
        fishGroup.scale.set(0.86 + 0.14 * Math.abs(Math.sin(t * Math.PI * 6)), 0.92 + 0.08 * Math.cos(t * Math.PI * 12))
      },
    }, 0)
    const bubbleCount = compact ? 2 : 4
    for (let bubbleIndex = 0; bubbleIndex < bubbleCount; bubbleIndex++) {
      const t = 0.12 + bubbleIndex * (0.64 / bubbleCount)
      const inverse = 1 - t
      const bubble = addSprite('effect-fish-trail', inverse * inverse * from.x + 2 * inverse * t * controlX + t * t * to.x, inverse * inverse * from.y + 2 * inverse * t * controlY + t * t * to.y, 22, 22, 0)
      if (!bubble) continue
      bubble.sprite.scale.set(bubble.baseScaleX * 0.4, bubble.baseScaleY * 0.4)
      timeline.to(bubble.sprite, { alpha: 0.85, duration: 0.08, ease: 'power1.out' }, t * FISH_TRAVEL_DURATION * 0.6)
      timeline.to(bubble.sprite.scale, { x: bubble.baseScaleX * 1.1, y: bubble.baseScaleY * 1.1, duration: 0.22, ease: 'power1.out' }, t * FISH_TRAVEL_DURATION * 0.6)
      timeline.to(bubble.sprite, { alpha: 0, duration: 0.22, ease: 'power1.in' }, t * FISH_TRAVEL_DURATION * 0.6 + 0.12)
    }
    timeline.to(fishGroup, { alpha: 0, duration: 0.1, ease: 'power1.in' }, FISH_TRAVEL_DURATION - 0.04)
    if (event.impact) {
      const cells = event.targetCells ?? []
      if (event.impact === 'wrapped') {
        if (!textures.has('effect-sparkle')) {
          fallback.circle(to.x, to.y, 70).fill({ color: 0xffdc70, alpha: 0.55 }).stroke({ color: 0xffffff, width: 5 })
          showFallback(impactStart, 1, 0.46)
        }
        addStar(to.x, to.y, 255, impactStart, 0, 0.44, 0xfff7e6, 1.3)
        addStar(to.x, to.y, 170, impactStart + 0.015, Math.PI / 4, 0.4, 0xffffff, 1.2)
        addBeamFlash(to.x, to.y, 300, 64, 0, impactStart, 0.36, 0.95, 0xfff2cf)
        addBeamFlash(to.x, to.y, 300, 58, Math.PI / 2, impactStart + 0.01, 0.36, 0.9, 0xfff2cf)
        addFragmentBurst(to.x, to.y, [0xffe1a8, 0xffffff, 0xfff0c8, 0xcfe8ff], compact ? 10 : 18, impactStart + 0.02, 96, 26, 0.5, event.sequence + (event.target ?? event.anchor))
        for (const cell of cells) {
          const point = center(cell)
          addCellFlash(point.x, point.y, 42, impactStart, 0xffffff, 0.26)
        }
        for (let index = 0; index < 8; index++) {
          const angle = index * Math.PI / 4
          addSparkle(to.x + Math.cos(angle) * (28 + (index % 2) * 14), to.y + Math.sin(angle) * (28 + (index % 2) * 14), 38, impactStart + index * 0.015, angle)
        }
      } else {
        const axis = event.impact
        const target = event.target ?? event.anchor
        const coordinate = (cell: number) => axis === 'horizontal' ? cell % columns : Math.floor(cell / columns)
        // Each ray grows from the landing point, stopping at its own last affected cell.
        for (const sign of [-1, 1]) {
          const reach = Math.max(0, ...cells.map(cell => sign * (coordinate(cell) - coordinate(target))))
          if (!reach) continue
          const end = target + sign * reach * (axis === 'horizontal' ? 1 : columns)
          const rayDuration = stripePropagationSeconds(target, end, axis, columns, timing, rows)
          const length = reach * (axis === 'horizontal' ? cellExtentX : cellExtentY)
          const ray = new Graphics()
          ray.position.set(to.x, to.y)
          ray.rotation = axis === 'vertical' ? Math.PI / 2 : 0
          for (const [width, color, alpha] of [[22, 0x68ddff, 0.3], [12, 0x90eeff, 0.7], [5, 0xffffff, 1]] as const) {
            ray.rect(0, -width / 2, length, width).fill({ color, alpha })
          }
          ray.circle(length, 0, 7).fill(0xffffff)
          ray.scale.x = 0
          container.addChild(ray)
          timeline.to(ray.scale, { x: sign, duration: rayDuration, ease: 'none' }, impactStart)
          timeline.to(ray, { alpha: 0, duration: timing.stripeTailSeconds, ease: 'power2.out' }, impactStart + rayDuration)
        }
        for (const [index, cell] of cells.entries()) {
          const point = center(cell)
          const arrival = impactStart + stripePropagationSeconds(target, cell, axis, columns, timing, rows)
          addCellFlash(point.x, point.y, 38, arrival, 0xffffff, 0.24)
          if (!compact || index % 2 === 0) addFragmentBurst(point.x, point.y, [0xfff2cf, 0xffffff], 1, arrival + 0.02, 28, 16, 0.34, event.sequence + cell)
          if (!compact || index % 2 === 0) addSparkle(point.x, point.y, 28, arrival + 0.02, (randomAt(event.sequence, cell, 3) - 0.5) * 0.8)
        }
      }
    }
    addSparkle(from.x, from.y, 44, 0, 0.2)
    addSparkle(to.x, to.y, 58, FISH_TRAVEL_DURATION, 0)
  }

  if (timeline.duration() === 0) timeline.to({}, { duration: 0.01 }, 0)
  return { container, pause: () => { timeline.pause() }, resume: () => { timeline.resume() }, cancel: () => { timeline.kill() } }
}
