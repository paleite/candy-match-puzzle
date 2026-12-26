import { gsap } from 'gsap'
import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Color } from '../domain/core'
import type { PresentationEffectEvent } from '../domain/presentation'
import { getArtState } from './art-loader'
import type { ImageId } from './manifest'

export type EffectPoint = Readonly<{ x: number; y: number }>
export type EffectGeometry = Readonly<{ extent: number; gridSize: number; center: (index: number) => EffectPoint }>
export type BoardEffectPlayback = Readonly<{ container: Container; pause: () => void; resume: () => void; cancel: () => void }>

export const FISH_TRAVEL_DURATION = 0.48
const COLOR_HEX: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const MAX_BOMB_TARGET_VISUALS = 18

type SpriteHandle = Readonly<{ sprite: Sprite; baseScaleX: number; baseScaleY: number }>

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

export function createBoardEffect(event: PresentationEffectEvent, geometry: EffectGeometry, onUpdate: () => void, onComplete: () => void, effectDelay = 0): BoardEffectPlayback {
  const container = new Container()
  const fallback = new Graphics()
  container.addChild(fallback)
  const textures = getArtState().textures
  const timeline = gsap.timeline({ delay: effectDelay, onUpdate, onComplete: () => { onUpdate(); onComplete() } })
  const center = geometry.center
  const extent = geometry.extent
  const gridSize = geometry.gridSize

  const addSprite = (id: ImageId, x: number, y: number, width: number, height: number, alpha = 1, anchorX = 0.5, anchorY = 0.5): SpriteHandle | null => {
    const texture: Texture | undefined = textures.get(id)
    if (!texture) return null
    const sprite = new Sprite(texture)
    sprite.anchor.set(anchorX, anchorY)
    sprite.position.set(x, y)
    const baseScaleX = width / texture.width
    const baseScaleY = height / texture.height
    sprite.scale.set(baseScaleX, baseScaleY)
    sprite.alpha = alpha
    container.addChild(sprite)
    return { sprite, baseScaleX, baseScaleY }
  }

  const addSparkle = (x: number, y: number, size: number, delay: number, rotation = 0): void => {
    const sparkle = addSprite('effect-sparkle', x, y, size, size, 1)
    if (!sparkle) return
    sparkle.sprite.rotation = rotation
    sparkle.sprite.scale.set(sparkle.baseScaleX * 0.35, sparkle.baseScaleY * 0.35)
    timeline.to(sparkle.sprite.scale, { x: sparkle.baseScaleX * 1.15, y: sparkle.baseScaleY * 1.15, duration: 0.3, ease: 'power2.out' }, delay)
    timeline.to(sparkle.sprite, { alpha: 0, duration: 0.3, ease: 'power1.in' }, delay)
  }

  const addCellFlash = (x: number, y: number, size: number, delay: number, tint?: number): void => {
    const flash = addSprite('effect-shockwave', x, y, size, size, 0.6)
    if (!flash) return
    if (tint !== undefined) flash.sprite.tint = tint
    flash.sprite.scale.set(flash.baseScaleX * 0.45, flash.baseScaleY * 0.45)
    timeline.to(flash.sprite.scale, { x: flash.baseScaleX * 1.2, y: flash.baseScaleY * 1.2, duration: 0.2, ease: 'power2.out' }, delay)
    timeline.to(flash.sprite, { alpha: 0, duration: 0.2, ease: 'power1.out' }, delay)
  }

  if (event.kind === 'damage') {
    const cells = event.cells
    const hasSparkle = textures.has('effect-sparkle')
    const hasFragment = textures.has('effect-fragment')
    if (!hasSparkle && !hasFragment) {
      for (const cell of cells) {
        const { x, y } = center(cell)
        fallback.circle(x, y, 22).fill({ color: 0xffffff, alpha: 0.65 })
      }
      timeline.to(fallback, { alpha: 0, duration: 0.16, ease: 'power1.out' }, 0)
    }
    cells.slice(0, 12).forEach((cell, index) => {
      const { x, y } = center(cell)
      const ring = addSprite('effect-shockwave', x, y, 58, 58, 0.8)
      if (ring) {
        ring.sprite.scale.set(ring.baseScaleX * 0.35, ring.baseScaleY * 0.35)
        const delay = index * 0.018
        timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 1.45, y: ring.baseScaleY * 1.45, duration: 0.36, ease: 'power2.out' }, delay)
        timeline.to(ring.sprite, { alpha: 0, duration: 0.36, ease: 'power1.out' }, delay)
      }
      if (hasSparkle) addSparkle(x, y, 44, index * 0.018, (randomAt(event.sequence, cell, 0) - 0.5) * 0.7)
      if (hasFragment) {
        for (let fragmentIndex = 0; fragmentIndex < 2; fragmentIndex++) {
          const angle = randomAt(event.sequence, cell, fragmentIndex * 3 + 1) * Math.PI * 2
          const distance = 17 + randomAt(event.sequence, cell, fragmentIndex * 3 + 2) * 18
          const fragment = addSprite('effect-fragment', x, y, 24, 24, 1)
          if (!fragment) continue
          fragment.sprite.rotation = randomAt(event.sequence, cell, fragmentIndex * 3 + 3) * Math.PI * 2
          const delay = 0.02 + index * 0.018 + fragmentIndex * 0.03
          const spin = (randomAt(event.sequence, cell, fragmentIndex + 11) - 0.5) * 2.4
          timeline.to(fragment.sprite, { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance + 10, rotation: fragment.sprite.rotation + spin, alpha: 0, duration: 0.42, ease: 'power2.out' }, delay)
          timeline.to(fragment.sprite.scale, { x: fragment.baseScaleX * 0.55, y: fragment.baseScaleY * 0.55, duration: 0.42, ease: 'power1.in' }, delay)
        }
      }
    })
  } else if (event.special === 'horizontal' || event.special === 'vertical') {
    const { x: anchorX, y: anchorY } = center(event.anchor)
    const horizontal = event.special === 'horizontal'
    const travelDuration = 0.22
    const beam = addSprite('effect-beam', anchorX, anchorY, extent * 1.08, 62, 0.95)
    if (beam) {
      if (!horizontal) beam.sprite.rotation = Math.PI / 2
      beam.sprite.scale.set(beam.baseScaleX * 0.06, beam.baseScaleY * 0.62)
      timeline.to(beam.sprite, { x: horizontal ? extent / 2 : anchorX, y: horizontal ? anchorY : extent / 2, duration: travelDuration, ease: 'power2.out' }, 0)
      timeline.to(beam.sprite.scale, { x: beam.baseScaleX * 1.04, y: beam.baseScaleY, duration: travelDuration, ease: 'power2.out' }, 0)
      timeline.to(beam.sprite, { alpha: 0, duration: 0.18, ease: 'power1.in' }, travelDuration - 0.06)
    } else {
      if (horizontal) fallback.rect(0, anchorY - 10, extent, 20).fill({ color: 0xffffff, alpha: 0.82 })
      else fallback.rect(anchorX - 10, 0, 20, extent).fill({ color: 0xffffff, alpha: 0.82 })
      timeline.to(fallback, { alpha: 0, duration: 0.3, ease: 'power1.out' }, 0.05)
    }
    const cellExtent = extent / gridSize
    const row = Math.floor(event.anchor / gridSize)
    const column = event.anchor % gridSize
    const anchorLine = horizontal ? column : row
    const span = Math.max(1, gridSize - 1)
    for (let cell = 0; cell < gridSize; cell++) {
      const ratio = Math.min(1, Math.abs(cell - anchorLine) / span)
      const delay = 0.04 + ratio * 0.2
      const x = horizontal ? cell * cellExtent + cellExtent / 2 : anchorX
      const y = horizontal ? anchorY : cell * cellExtent + cellExtent / 2
      addCellFlash(x, y, 34, delay)
      if (cell !== anchorLine) addSparkle(x, y, 26, delay + 0.03, (randomAt(event.sequence, cell, 3) - 0.5) * 0.8)
    }
    addSparkle(anchorX, anchorY, 58, 0, horizontal ? 0 : Math.PI / 2)
  } else if (event.special === 'wrapped') {
    const { x, y } = center(event.anchor)
    const secondBeat = 0.2
    const firstRing = addSprite('effect-shockwave', x, y, 84, 84, 0.9)
    if (firstRing) {
      firstRing.sprite.scale.set(firstRing.baseScaleX * 0.3, firstRing.baseScaleY * 0.3)
      timeline.to(firstRing.sprite.scale, { x: firstRing.baseScaleX * 1.1, y: firstRing.baseScaleY * 1.1, duration: 0.16, ease: 'power2.out' }, 0)
      timeline.to(firstRing.sprite, { alpha: 0, duration: 0.16, ease: 'power1.in' }, 0.02)
    }
    const ring = addSprite('effect-shockwave', x, y, 126, 126, 0.95)
    if (ring) {
      ring.sprite.scale.set(ring.baseScaleX * 0.4, ring.baseScaleY * 0.4)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 2.4, y: ring.baseScaleY * 2.4, duration: 0.28, ease: 'power2.out' }, secondBeat)
      timeline.to(ring.sprite, { alpha: 0, duration: 0.28, ease: 'power1.out' }, secondBeat)
      const second = addSprite('effect-shockwave', x, y, 96, 96, 0.7)
      if (second) {
        second.sprite.scale.set(second.baseScaleX * 0.35, second.baseScaleY * 0.35)
        timeline.to(second.sprite.scale, { x: second.baseScaleX * 2, y: second.baseScaleY * 2, duration: 0.26, ease: 'power2.out' }, secondBeat + 0.04)
        timeline.to(second.sprite, { alpha: 0, duration: 0.26, ease: 'power1.out' }, secondBeat + 0.04)
      }
    } else {
      fallback.circle(x, y, 34).fill({ color: 0xffdc70, alpha: 0.55 }).stroke({ color: 0xffffff, width: 5 })
      timeline.to(fallback, { alpha: 0, duration: 0.4, ease: 'power1.out' }, secondBeat)
    }
    for (let index = 0; index < 4; index++) {
      const angle = Math.PI / 4 + index * Math.PI / 2
      addSparkle(x + Math.cos(angle) * 22, y + Math.sin(angle) * 22, 32, 0.02 + index * 0.02, angle)
    }
    for (let index = 0; index < 4; index++) {
      const angle = index * Math.PI / 2 + Math.PI / 4
      const arc = addSprite('effect-electric-arc', x + Math.cos(angle) * 30, y + Math.sin(angle) * 30, 62, 62, 0.9)
      if (!arc) continue
      arc.sprite.rotation = angle
      arc.sprite.scale.set(arc.baseScaleX * 0.55, arc.baseScaleY * 0.55)
      const delay = secondBeat + index * 0.03
      timeline.to(arc.sprite.scale, { x: arc.baseScaleX * 1.1, y: arc.baseScaleY * 1.1, duration: 0.22, ease: 'power2.out' }, delay)
      timeline.to(arc.sprite, { alpha: 0, duration: 0.22, ease: 'power1.in' }, delay)
    }
    const row = Math.floor(event.anchor / gridSize), column = event.anchor % gridSize
    let order = 0
    for (let rowOffset = -1; rowOffset <= 1; rowOffset++) {
      for (let columnOffset = -1; columnOffset <= 1; columnOffset++) {
        const nextRow = row + rowOffset, nextColumn = column + columnOffset
        if (nextRow < 0 || nextRow >= gridSize || nextColumn < 0 || nextColumn >= gridSize) continue
        const point = center(nextRow * gridSize + nextColumn)
        addCellFlash(point.x, point.y, 38, secondBeat + order * 0.012)
        order++
      }
    }
  } else if (event.special === 'bomb') {
    const { x, y } = center(event.anchor)
    const tint = event.targetColor ? COLOR_HEX[event.targetColor] : undefined
    const targetCells = event.targetCells
    if (tint !== undefined && event.targetColor && targetCells && targetCells.length > 0) {
      const visuals = targetCells.length <= MAX_BOMB_TARGET_VISUALS
        ? targetCells
        : Array.from({ length: MAX_BOMB_TARGET_VISUALS }, (_, index) => targetCells[Math.min(targetCells.length - 1, Math.floor(index * targetCells.length / MAX_BOMB_TARGET_VISUALS))]!)
      const seen = new Set<number>()
      visuals.forEach((cell, index) => {
        if (cell === event.anchor || seen.has(cell)) return
        seen.add(cell)
        const point = center(cell)
        const beamStart = 0.02 + index * 0.012
        const ringStart = beamStart + 0.12
        const dx = point.x - x, dy = point.y - y
        const distance = Math.hypot(dx, dy)
        if (distance > 1) {
          const beam = addSprite('effect-beam', x, y, distance, 18, 0.85, 0, 0.5)
          if (beam) {
            beam.sprite.tint = tint
            beam.sprite.rotation = Math.atan2(dy, dx)
            beam.sprite.scale.set(beam.baseScaleX * 0.08, beam.baseScaleY * 0.65)
            timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: 0.16, ease: 'power2.out' }, beamStart)
            timeline.to(beam.sprite, { alpha: 0, duration: 0.12, ease: 'power1.in' }, beamStart + 0.1)
          }
        }
        const targetRing = addSprite('effect-shockwave', point.x, point.y, 62, 62, 0.95)
        if (targetRing) {
          targetRing.sprite.tint = tint
          targetRing.sprite.scale.set(targetRing.baseScaleX * 0.25, targetRing.baseScaleY * 0.25)
          timeline.to(targetRing.sprite.scale, { x: targetRing.baseScaleX * 1.25, y: targetRing.baseScaleY * 1.25, duration: 0.3, ease: 'power2.out' }, ringStart)
          timeline.to(targetRing.sprite, { alpha: 0, duration: 0.3, ease: 'power1.out' }, ringStart + 0.08)
        }
        addSparkle(point.x, point.y, 34, ringStart + 0.03)
        addCellFlash(point.x, point.y, 44, ringStart + 0.02, tint)
      })
      fallback.circle(x, y, 30).fill({ color: tint, alpha: 0.45 })
      timeline.to(fallback, { alpha: 0, duration: 0.42, ease: 'power1.out' }, 0)
    }
    const ring = addSprite('effect-shockwave', x, y, 140, 140, 0.95)
    if (ring) {
      if (tint !== undefined) ring.sprite.tint = tint
      ring.sprite.scale.set(ring.baseScaleX * 0.35, ring.baseScaleY * 0.35)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 2.5, y: ring.baseScaleY * 2.5, duration: 0.52, ease: 'power2.out' }, 0)
      timeline.to(ring.sprite, { alpha: 0, duration: 0.52, ease: 'power1.out' }, 0)
      const second = addSprite('effect-shockwave', x, y, 112, 112, 0.7)
      if (second) {
        if (tint !== undefined) second.sprite.tint = tint
        second.sprite.scale.set(second.baseScaleX * 0.3, second.baseScaleY * 0.3)
        timeline.to(second.sprite.scale, { x: second.baseScaleX * 2, y: second.baseScaleY * 2, duration: 0.46, ease: 'power2.out' }, 0.08)
        timeline.to(second.sprite, { alpha: 0, duration: 0.46, ease: 'power1.out' }, 0.08)
      }
    } else {
      fallback.circle(x, y, 100).fill({ color: 0xffdc70, alpha: 0.5 }).stroke({ color: 0xffffff, width: 5 })
      timeline.to(fallback, { alpha: 0, duration: 0.28, ease: 'power1.out' }, 0)
    }
    for (let index = 0; index < 4; index++) {
      const angle = index * Math.PI / 2 + (randomAt(event.sequence, event.anchor, index) - 0.5) * 0.6
      const radius = 28 + randomAt(event.sequence, event.anchor, index + 7) * 16
      const arc = addSprite('effect-electric-arc', x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 58, 58, 0.95)
      if (!arc) continue
      arc.sprite.rotation = angle + (randomAt(event.sequence, event.anchor, index + 12) - 0.5) * 1.2
      arc.sprite.scale.set(arc.baseScaleX * 0.8, arc.baseScaleY * 0.8)
      const delay = 0.02 + index * 0.045
      timeline.to(arc.sprite.scale, { x: arc.baseScaleX * 1.25, y: arc.baseScaleY * 1.25, duration: 0.28, ease: 'power2.out' }, delay)
      timeline.to(arc.sprite, { alpha: 0, duration: 0.28, ease: 'power1.in' }, delay)
    }
    for (let index = 0; index < 6; index++) {
      const angle = randomAt(event.sequence, event.anchor, index + 21) * Math.PI * 2
      const radius = 22 + randomAt(event.sequence, event.anchor, index + 31) * 42
      addSparkle(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 32 + randomAt(event.sequence, event.anchor, index + 41) * 22, 0.03 + index * 0.02, angle)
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
    const targetPulse = addSprite('effect-shockwave', to.x, to.y, 64, 64, 0.9)
    if (targetPulse) {
      targetPulse.sprite.scale.set(targetPulse.baseScaleX * 0.35, targetPulse.baseScaleY * 0.35)
      timeline.to(targetPulse.sprite.scale, { x: targetPulse.baseScaleX * 0.95, y: targetPulse.baseScaleY * 0.95, duration: FISH_TRAVEL_DURATION * 0.7, ease: 'power1.out' }, 0)
      timeline.to(targetPulse.sprite, { alpha: 0.25, duration: FISH_TRAVEL_DURATION * 0.6, ease: 'power1.in' }, 0.08)
      timeline.to(targetPulse.sprite, { alpha: 0, duration: 0.16, ease: 'power1.out' }, FISH_TRAVEL_DURATION)
    }
    const fish = addSprite('special-fish', from.x, from.y, 56, 56, 1)
    if (fish) {
      const baseX = fish.baseScaleX
      const baseY = fish.baseScaleY
      fish.sprite.rotation = direction
      fish.sprite.scale.set(baseX * 0.86, baseY * 0.86)
      const travel = { t: 0 }
      timeline.to(travel, {
        t: 1,
        duration: FISH_TRAVEL_DURATION,
        ease: 'power1.inOut',
        onUpdate: () => {
          const t = travel.t, inverse = 1 - t
          fish.sprite.x = inverse * inverse * from.x + 2 * inverse * t * controlX + t * t * to.x
          fish.sprite.y = inverse * inverse * from.y + 2 * inverse * t * controlY + t * t * to.y
          fish.sprite.rotation = direction + Math.sin(t * Math.PI * 5) * 0.14
          fish.sprite.scale.set(baseX * (0.86 + 0.14 * Math.abs(Math.sin(t * Math.PI * 6))), baseY * (0.92 + 0.08 * Math.cos(t * Math.PI * 12)))
        },
      }, 0)
      for (let bubbleIndex = 0; bubbleIndex < 4; bubbleIndex++) {
        const t = 0.12 + bubbleIndex * 0.16
        const inverse = 1 - t
        const bubble = addSprite('effect-fish-trail', inverse * inverse * from.x + 2 * inverse * t * controlX + t * t * to.x, inverse * inverse * from.y + 2 * inverse * t * controlY + t * t * to.y, 22, 22, 0)
        if (!bubble) continue
        bubble.sprite.scale.set(bubble.baseScaleX * 0.4, bubble.baseScaleY * 0.4)
        timeline.to(bubble.sprite, { alpha: 0.85, duration: 0.08, ease: 'power1.out' }, t * FISH_TRAVEL_DURATION * 0.6)
        timeline.to(bubble.sprite.scale, { x: bubble.baseScaleX * 1.1, y: bubble.baseScaleY * 1.1, duration: 0.22, ease: 'power1.out' }, t * FISH_TRAVEL_DURATION * 0.6)
        timeline.to(bubble.sprite, { alpha: 0, duration: 0.22, ease: 'power1.in' }, t * FISH_TRAVEL_DURATION * 0.6 + 0.12)
      }
      timeline.to(fish.sprite, { alpha: 0, duration: 0.1, ease: 'power1.in' }, FISH_TRAVEL_DURATION - 0.04)
    } else {
      fallback.ellipse(from.x, from.y, 17, 10).fill(0xffffff).poly([from.x - 13, from.y, from.x - 23, from.y - 10, from.x - 23, from.y + 10]).fill(0xffffff)
      timeline.to(fallback, { x: to.x - from.x, y: to.y - from.y, alpha: 0, duration: FISH_TRAVEL_DURATION, ease: 'power1.inOut' }, 0)
    }
    addSparkle(from.x, from.y, 44, 0, 0.2)
    addSparkle(to.x, to.y, 58, FISH_TRAVEL_DURATION, 0)
  }

  if (timeline.duration() === 0) timeline.to(fallback, { alpha: 0, duration: 0.01 }, 0)
  return { container, pause: () => { timeline.pause() }, resume: () => { timeline.resume() }, cancel: () => { timeline.kill() } }
}
