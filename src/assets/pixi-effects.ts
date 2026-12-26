import { gsap } from 'gsap'
import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { PresentationEffectEvent } from '../domain/presentation'
import { getArtState } from './art-loader'
import type { ImageId } from './manifest'

export type EffectPoint = Readonly<{ x: number; y: number }>
export type EffectGeometry = Readonly<{ extent: number; center: (index: number) => EffectPoint }>
export type BoardEffectPlayback = Readonly<{ container: Container; pause: () => void; resume: () => void; cancel: () => void }>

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

export function createBoardEffect(event: PresentationEffectEvent, geometry: EffectGeometry, onUpdate: () => void, onComplete: () => void): BoardEffectPlayback {
  const container = new Container()
  const fallback = new Graphics()
  container.addChild(fallback)
  const textures = getArtState().textures
  const timeline = gsap.timeline({ onUpdate, onComplete: () => { onUpdate(); onComplete() } })
  const center = geometry.center
  const extent = geometry.extent

  const addSprite = (id: ImageId, x: number, y: number, width: number, height: number, alpha = 1): SpriteHandle | null => {
    const texture: Texture | undefined = textures.get(id)
    if (!texture) return null
    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5)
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
    const beam = addSprite('effect-beam', horizontal ? extent / 2 : anchorX, horizontal ? anchorY : extent / 2, extent * 1.08, 62, 0.95)
    if (beam) {
      if (!horizontal) beam.sprite.rotation = Math.PI / 2
      beam.sprite.scale.set(beam.baseScaleX * 0.06, beam.baseScaleY * 0.7)
      timeline.to(beam.sprite.scale, { x: beam.baseScaleX * 1.04, y: beam.baseScaleY, duration: 0.34, ease: 'power2.out' }, 0)
      timeline.to(beam.sprite, { alpha: 0, duration: 0.22, ease: 'power1.in' }, 0.16)
    } else {
      if (horizontal) fallback.rect(0, anchorY - 10, extent, 20).fill({ color: 0xffffff, alpha: 0.82 })
      else fallback.rect(anchorX - 10, 0, 20, extent).fill({ color: 0xffffff, alpha: 0.82 })
      timeline.to(fallback, { alpha: 0, duration: 0.3, ease: 'power1.out' }, 0.05)
    }
    addSparkle(anchorX, anchorY, 58, 0, horizontal ? 0 : Math.PI / 2)
    addSparkle(horizontal ? 32 : anchorX, horizontal ? anchorY : 32, 36, 0.08)
    addSparkle(horizontal ? extent - 32 : anchorX, horizontal ? anchorY : extent - 32, 36, 0.12)
  } else if (event.special === 'wrapped') {
    const { x, y } = center(event.anchor)
    const ring = addSprite('effect-shockwave', x, y, 96, 96, 0.95)
    if (ring) {
      ring.sprite.scale.set(ring.baseScaleX * 0.4, ring.baseScaleY * 0.4)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 2, y: ring.baseScaleY * 2, duration: 0.4, ease: 'power2.out' }, 0)
      timeline.to(ring.sprite, { alpha: 0, duration: 0.4, ease: 'power1.out' }, 0)
      const second = addSprite('effect-shockwave', x, y, 84, 84, 0.65)
      if (second) {
        second.sprite.scale.set(second.baseScaleX * 0.3, second.baseScaleY * 0.3)
        timeline.to(second.sprite.scale, { x: second.baseScaleX * 1.75, y: second.baseScaleY * 1.75, duration: 0.38, ease: 'power2.out' }, 0.1)
        timeline.to(second.sprite, { alpha: 0, duration: 0.38, ease: 'power1.out' }, 0.1)
      }
    } else {
      fallback.circle(x, y, 34).fill({ color: 0xffdc70, alpha: 0.55 }).stroke({ color: 0xffffff, width: 5 })
      timeline.to(fallback, { alpha: 0, duration: 0.25, ease: 'power1.out' }, 0)
    }
    for (let index = 0; index < 4; index++) {
      const angle = Math.PI / 4 + index * Math.PI / 2
      addSparkle(x + Math.cos(angle) * 26, y + Math.sin(angle) * 26, 34, 0.04 + index * 0.025, angle)
    }
  } else if (event.special === 'bomb') {
    const { x, y } = center(event.anchor)
    const ring = addSprite('effect-shockwave', x, y, 140, 140, 0.95)
    if (ring) {
      ring.sprite.scale.set(ring.baseScaleX * 0.35, ring.baseScaleY * 0.35)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 2.5, y: ring.baseScaleY * 2.5, duration: 0.52, ease: 'power2.out' }, 0)
      timeline.to(ring.sprite, { alpha: 0, duration: 0.52, ease: 'power1.out' }, 0)
      const second = addSprite('effect-shockwave', x, y, 112, 112, 0.7)
      if (second) {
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
    const fish = addSprite('effect-fish-trail', from.x, from.y, 46, 46, 1)
    if (fish) {
      const dx = to.x - from.x
      const dy = to.y - from.y
      if (dx !== 0 || dy !== 0) fish.sprite.rotation = Math.atan2(dy, dx)
      fish.sprite.scale.set(fish.baseScaleX * 0.8, fish.baseScaleY * 0.8)
      timeline.to(fish.sprite.scale, { x: fish.baseScaleX * 1.08, y: fish.baseScaleY * 1.08, duration: 0.2, ease: 'power1.out' }, 0.02)
      if (dx !== 0 || dy !== 0) timeline.to(fish.sprite, { x: to.x, y: to.y, duration: 0.38, ease: 'power2.inOut' }, 0.02)
      else timeline.to(fish.sprite, { y: from.y - 20, duration: 0.38, ease: 'power2.out' }, 0.02)
      timeline.to(fish.sprite, { alpha: 0, duration: 0.12, ease: 'power1.in' }, 0.3)
    } else {
      fallback.ellipse(from.x, from.y, 17, 10).fill(0xffffff).poly([from.x - 13, from.y, from.x - 23, from.y - 10, from.x - 23, from.y + 10]).fill(0xffffff)
      timeline.to(fallback, { x: to.x - from.x, y: to.y - from.y, alpha: 0, duration: 0.42, ease: 'power2.inOut' }, 0)
    }
    addSparkle(from.x, from.y, 44, 0, 0.2)
    addSparkle(to.x, to.y, 58, 0.28, 0)
  }

  if (timeline.duration() === 0) timeline.to(fallback, { alpha: 0, duration: 0.01 }, 0)
  return { container, pause: () => { timeline.pause() }, resume: () => { timeline.resume() }, cancel: () => { timeline.kill() } }
}
