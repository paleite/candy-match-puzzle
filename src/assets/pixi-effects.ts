import { gsap } from 'gsap'
import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Color } from '../domain/core'
import type { PresentationEffectEvent } from '../domain/presentation'
import { PRESENTATION_TIMING, stripeImpactSeconds } from '../presentation/timing'
import { getArtState } from './art-loader'
import type { ImageId } from './manifest'

export type EffectPoint = Readonly<{ x: number; y: number }>
export type EffectGeometry = Readonly<{ extent: number; gridSize: number; center: (index: number) => EffectPoint }>
export type BoardEffectPlayback = Readonly<{ container: Container; pause: () => void; resume: () => void; cancel: () => void }>

export const FISH_TRAVEL_DURATION = PRESENTATION_TIMING.fishTravelSeconds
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

export function createBoardEffect(event: PresentationEffectEvent, geometry: EffectGeometry, onUpdate: () => void, onComplete: () => void, effectDelay = 0, onConvert?: (event: Extract<PresentationEffectEvent, { kind: 'conversion' }>) => void): BoardEffectPlayback {
  const container = new Container()
  const fallback = new Graphics()
  container.addChild(fallback)
  const textures = getArtState().textures
  const timeline = gsap.timeline({ delay: effectDelay, onUpdate, onComplete: () => { onUpdate(); onComplete() } })
  const center = geometry.center
  const extent = geometry.extent
  const gridSize = geometry.gridSize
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
    sprite.alpha = alpha
    parent.addChild(sprite)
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

  const addCellFlash = (x: number, y: number, size: number, delay: number, tint?: number, lifetime = 0.2): void => {
    const flash = addSprite('effect-shockwave', x, y, size, size, 0.6)
    if (!flash) return
    if (tint !== undefined) flash.sprite.tint = tint
    flash.sprite.scale.set(flash.baseScaleX * 0.45, flash.baseScaleY * 0.45)
    timeline.to(flash.sprite.scale, { x: flash.baseScaleX * 1.2, y: flash.baseScaleY * 1.2, duration: lifetime, ease: 'power2.out' }, delay)
    timeline.to(flash.sprite, { alpha: 0, duration: lifetime, ease: 'power1.out' }, delay)
  }

  if (event.kind === 'damage') {
    const cause: Readonly<{ anchor: number; special: 'horizontal' | 'vertical' }> | null = event.cause && (event.cause.special === 'horizontal' || event.cause.special === 'vertical')
      ? { anchor: event.cause.anchor, special: event.cause.special }
      : null
    const cells = cause
      ? [...event.cells].sort((first, second) => stripeImpactSeconds(cause.anchor, first, cause.special, gridSize) - stripeImpactSeconds(cause.anchor, second, cause.special, gridSize))
      : event.cells
    const hasSparkle = textures.has('effect-sparkle')
    const hasFragment = textures.has('effect-fragment')
    if (!hasSparkle && !hasFragment) {
      for (const cell of cells) {
        const { x, y } = center(cell)
        fallback.circle(x, y, 22).fill({ color: 0xffffff, alpha: 0.65 })
      }
      timeline.to(fallback, { alpha: 0, duration: timing.damageSeconds, ease: 'power1.out' }, 0)
    }
    const maxDamageCells = compact ? 7 : 12
    cells.slice(0, maxDamageCells).forEach((cell, index) => {
      const { x, y } = center(cell)
      const ring = addSprite('effect-shockwave', x, y, 46, 46, 0.48)
      if (ring) {
        ring.sprite.scale.set(ring.baseScaleX * 0.35, ring.baseScaleY * 0.35)
        const delay = (cause ? stripeImpactSeconds(cause.anchor, cell, cause.special, gridSize) : 0) + index * 0.012
        const ringDuration = timing.damageSeconds * 0.52
        timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 1.35, y: ring.baseScaleY * 1.35, duration: ringDuration, ease: 'power2.out' }, delay)
        timeline.to(ring.sprite, { alpha: 0, duration: ringDuration, ease: 'power1.out' }, delay)
      }
      if (hasSparkle && (!compact || index % 2 === 0)) addSparkle(x, y, 40, (cause ? stripeImpactSeconds(cause.anchor, cell, cause.special, gridSize) : 0) + index * 0.012, (randomAt(event.sequence, cell, 0) - 0.5) * 0.7)
      if (hasFragment && (!compact || index < 4)) {
        const fragmentCount = compact ? 1 : 2
        for (let fragmentIndex = 0; fragmentIndex < fragmentCount; fragmentIndex++) {
          const angle = randomAt(event.sequence, cell, fragmentIndex * 3 + 1) * Math.PI * 2
          const distance = 17 + randomAt(event.sequence, cell, fragmentIndex * 3 + 2) * 18
          const fragment = addSprite('effect-fragment', x, y, 24, 24, 1)
          if (!fragment) continue
          fragment.sprite.rotation = randomAt(event.sequence, cell, fragmentIndex * 3 + 3) * Math.PI * 2
          const delay = (cause ? stripeImpactSeconds(cause.anchor, cell, cause.special, gridSize) : 0) + 0.02 + index * 0.018 + fragmentIndex * 0.03
          const spin = (randomAt(event.sequence, cell, fragmentIndex + 11) - 0.5) * 2.4
          timeline.to(fragment.sprite, { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance + 10, rotation: fragment.sprite.rotation + spin, alpha: 0, duration: timing.damageSeconds, ease: 'power2.out' }, delay)
          timeline.to(fragment.sprite.scale, { x: fragment.baseScaleX * 0.55, y: fragment.baseScaleY * 0.55, duration: timing.damageSeconds, ease: 'power1.in' }, delay)
        }
      }
    })
  } else if (event.kind === 'conversion') {
    const { x, y } = center(event.anchor)
    const conversionDuration = timing.bombConversionSeconds
    // The resident candy sprite permanently becomes the converted special in PixiBoard;
    // this effect only supplies the conversion flash/ring around that visible transformation.
    timeline.call(() => onConvert?.(event), undefined, 0)
    const ring = addSprite('effect-shockwave', x, y, 70, 70, 0.75)
    if (ring) {
      ring.sprite.scale.set(ring.baseScaleX * 0.3, ring.baseScaleY * 0.3)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * 1.25, y: ring.baseScaleY * 1.25, duration: conversionDuration * 0.88, ease: 'power2.out' }, 0)
      timeline.to(ring.sprite, { alpha: 0, duration: conversionDuration * 0.88, ease: 'power1.out' }, conversionDuration * 0.1)
      addCellFlash(x, y, 54, 0, COLOR_HEX[event.color], conversionDuration * 0.6)
    } else {
      fallback.circle(x, y, 28).fill({ color: 0xffdc70, alpha: 0.55 })
      timeline.to(fallback, { alpha: 0, duration: conversionDuration * 0.88, ease: 'power1.out' }, 0)
    }
  } else if (event.kind === 'combo') {
    const { x, y } = center(event.anchor)
    const cellExtent = extent / gridSize
    const merge = timing.wrappedStripeMergeSeconds
    const phaseGap = timing.wrappedStripePhaseStaggerSeconds
    const travel = timing.stripeTravelSeconds
    const wrappedColor = COLOR_HEX[event.color]
    const beamTint = COLOR_HEX[event.stripeColor]
    const giant = addSprite(`candy-${event.color}-wrapped` as ImageId, x, y, 98, 98, 1)
    if (giant) {
      giant.sprite.scale.set(giant.baseScaleX * 0.25, giant.baseScaleY * 0.25)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.18, y: giant.baseScaleY * 1.18, duration: merge * 0.5, ease: 'back.out(2.2)' }, 0)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.05, y: giant.baseScaleY * 1.05, duration: merge * 0.28, ease: 'sine.inOut' }, merge * 0.5)
      timeline.to(giant.sprite.scale, { x: giant.baseScaleX * 1.5, y: giant.baseScaleY * 1.5, duration: 0.16, ease: 'power2.out' }, merge * 0.82)
      timeline.to(giant.sprite, { alpha: 0, duration: 0.16, ease: 'power1.in' }, merge)
    } else {
      fallback.circle(x, y, 36).fill({ color: wrappedColor, alpha: 0.75 }).stroke({ color: 0xffffff, width: 5 })
      timeline.to(fallback, { alpha: 0, duration: merge, ease: 'power1.in' }, 0)
    }
    const halo = addSprite('effect-shockwave', x, y, 92, 92, 0.85)
    if (halo) {
      halo.sprite.tint = wrappedColor
      halo.sprite.scale.set(halo.baseScaleX * 0.45, halo.baseScaleY * 0.45)
      timeline.to(halo.sprite.scale, { x: halo.baseScaleX * 1.35, y: halo.baseScaleY * 1.35, duration: merge * 0.85, ease: 'power2.out' }, 0)
      timeline.to(halo.sprite, { alpha: 0, duration: merge * 0.72, ease: 'power1.out' }, merge * 0.25)
    }
    const burst = addSprite('effect-shockwave', x, y, 150, 150, 0.95)
    if (burst) {
      burst.sprite.tint = 0xffffff
      burst.sprite.scale.set(burst.baseScaleX * 0.2, burst.baseScaleY * 0.2)
      timeline.to(burst.sprite.scale, { x: burst.baseScaleX * 1.8, y: burst.baseScaleY * 1.8, duration: 0.34, ease: 'power2.out' }, merge)
      timeline.to(burst.sprite, { alpha: 0, duration: 0.34, ease: 'power1.out' }, merge)
    }
    const mergeFlare = addSprite('effect-sparkle', x, y, 150, 150, 0)
    if (mergeFlare) {
      mergeFlare.sprite.scale.set(mergeFlare.baseScaleX * 0.25, mergeFlare.baseScaleY * 0.25)
      timeline.to(mergeFlare.sprite.scale, { x: mergeFlare.baseScaleX * 1.2, y: mergeFlare.baseScaleY * 1.2, duration: 0.2, ease: 'power2.out' }, merge)
      timeline.to(mergeFlare.sprite, { alpha: 1, duration: 0.04, ease: 'power1.out' }, merge)
      timeline.to(mergeFlare.sprite, { alpha: 0, duration: 0.34, ease: 'power1.in' }, merge + 0.04)
    }
    for (let index = 0; index < 12; index++) {
      const angle = index * Math.PI / 6
      addSparkle(x + Math.cos(angle) * (30 + (index % 3) * 12), y + Math.sin(angle) * (30 + (index % 3) * 12), 38, merge + index * 0.01, angle)
    }
    const phases = event.stripe === 'horizontal'
      ? [{ orientation: 'horizontal' as const, lines: event.rows, start: merge }, { orientation: 'vertical' as const, lines: event.columns, start: merge + phaseGap }]
      : [{ orientation: 'vertical' as const, lines: event.columns, start: merge }, { orientation: 'horizontal' as const, lines: event.rows, start: merge + phaseGap }]
    for (const phase of phases) {
      const band = new Graphics()
      for (const line of phase.lines) {
        const horizontal = phase.orientation === 'horizontal'
        const lineCenter = (line + 0.5) * cellExtent
        const width = cellExtent * 0.86
        if (horizontal) {
          band.rect(0, lineCenter - width / 2, extent, width).fill({ color: beamTint, alpha: 0.36 })
          band.rect(0, lineCenter - 12, extent, 24).fill({ color: 0xffffff, alpha: 0.68 })
        } else {
          band.rect(lineCenter - width / 2, 0, width, extent).fill({ color: beamTint, alpha: 0.36 })
          band.rect(lineCenter - 12, 0, 24, extent).fill({ color: 0xffffff, alpha: 0.68 })
        }
      }
      container.addChild(band)
      band.alpha = 0
      timeline.to(band, { alpha: 1, duration: 0.1, ease: 'power1.out' }, phase.start)
      timeline.to(band, { alpha: 0, duration: travel, ease: 'power1.in' }, phase.start + travel * 0.35)
      for (const line of phase.lines) {
        const horizontal = phase.orientation === 'horizontal'
        const beamX = horizontal ? extent / 2 : (line + 0.5) * cellExtent
        const beamY = horizontal ? (line + 0.5) * cellExtent : extent / 2
        const beam = addSprite('effect-beam', beamX, beamY, extent, 82, 1)
        if (!beam) continue
        beam.sprite.tint = beamTint
        if (!horizontal) beam.sprite.rotation = Math.PI / 2
        beam.sprite.scale.set(beam.baseScaleX * 0.06, beam.baseScaleY * 0.55)
        timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: 0.14, ease: 'power2.out' }, phase.start)
        timeline.to(beam.sprite, { alpha: 0, duration: travel * 0.75, ease: 'power1.in' }, phase.start + travel * 0.25)
      }
    }
    timeline.to({}, { duration: 0.001 }, merge + phaseGap + travel)
  } else if (event.kind === 'creation') {
    const { x, y } = center(event.anchor)
    const isBomb = event.special === 'bomb'
    const duration = isBomb ? timing.bombCreationSeconds : timing.specialCreationSeconds
    const flash = duration * 0.44
    const tint = isBomb ? 0xffe27a : COLOR_HEX[event.color]
    const core = addSprite('effect-shockwave', x, y, isBomb ? 90 : 74, isBomb ? 90 : 74, 1)
    if (core) {
      core.sprite.tint = 0xffffff
      core.sprite.scale.set(core.baseScaleX * 0.25, core.baseScaleY * 0.25)
      timeline.to(core.sprite.scale, { x: core.baseScaleX * (isBomb ? 1.7 : 1.38), y: core.baseScaleY * (isBomb ? 1.7 : 1.38), duration: flash, ease: 'power2.out' }, 0)
      timeline.to(core.sprite, { alpha: 0, duration: flash, ease: 'power1.out' }, 0)
    } else {
      fallback.circle(x, y, isBomb ? 40 : 32).fill({ color: 0xffffff, alpha: 0.85 })
      timeline.to(fallback, { alpha: 0, duration: flash, ease: 'power1.out' }, 0)
    }
    const ring = addSprite('effect-shockwave', x, y, isBomb ? 128 : 100, isBomb ? 128 : 100, 0.9)
    if (ring) {
      ring.sprite.tint = tint
      ring.sprite.scale.set(ring.baseScaleX * 0.3, ring.baseScaleY * 0.3)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * (isBomb ? 1.85 : 1.45), y: ring.baseScaleY * (isBomb ? 1.85 : 1.45), duration: flash * 1.15, ease: 'power2.out' }, 0)
      timeline.to(ring.sprite, { alpha: 0, duration: flash * 1.15, ease: 'power1.out' }, 0)
    }
    const star = addSprite('effect-sparkle', x, y, isBomb ? 110 : 86, isBomb ? 110 : 86, 0)
    if (star) {
      star.sprite.scale.set(star.baseScaleX * 0.25, star.baseScaleY * 0.25)
      timeline.to(star.sprite.scale, { x: star.baseScaleX * 1.15, y: star.baseScaleY * 1.15, duration: flash * 1.05, ease: 'power2.out' }, 0)
      timeline.to(star.sprite, { alpha: 1, duration: flash * 0.25, ease: 'power1.out' }, 0)
      timeline.to(star.sprite, { alpha: 0, duration: flash * 0.75, ease: 'power1.in' }, flash * 0.25)
    }
    const sparkleCount = compact ? (isBomb ? 6 : 5) : (isBomb ? 12 : 8)
    const bombColors = [0xffffff, 0xffd13b, 0xff922f, 0xe83c53, 0x45b953, 0x3297ee, 0xa450d7]
    for (let index = 0; index < sparkleCount; index++) {
      const angle = index * Math.PI * 2 / sparkleCount + (randomAt(event.sequence, event.anchor, index + 3) - 0.5) * 0.4
      const distance = (isBomb ? 42 : 32) + randomAt(event.sequence, event.anchor, index + 13) * 18
      const sparkle = addSprite('effect-sparkle', x, y, 30 + randomAt(event.sequence, event.anchor, index + 23) * 18, 30 + randomAt(event.sequence, event.anchor, index + 23) * 18, 1)
      if (!sparkle) continue
      sparkle.sprite.tint = isBomb ? bombColors[index % bombColors.length]! : tint
      sparkle.sprite.scale.set(sparkle.baseScaleX * 0.2, sparkle.baseScaleY * 0.2)
      const delay = duration * 0.05 + index * 0.01
      timeline.to(sparkle.sprite, { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance, rotation: angle, alpha: 0, duration: duration * 0.85, ease: 'power2.out' }, delay)
      timeline.to(sparkle.sprite.scale, { x: sparkle.baseScaleX * 0.85, y: sparkle.baseScaleY * 0.85, duration: duration * 0.28, ease: 'power2.out' }, delay)
      timeline.to(sparkle.sprite.scale, { x: sparkle.baseScaleX * 0.12, y: sparkle.baseScaleY * 0.12, duration: duration * 0.57, ease: 'power1.in' }, delay + duration * 0.28)
    }
    if (isBomb) {
      const bitCount = compact ? 5 : 8
      for (let index = 0; index < bitCount; index++) {
        const angle = index * Math.PI * 2 / bitCount + randomAt(event.sequence, event.anchor, index + 41) * 0.5
        const distance = 30 + randomAt(event.sequence, event.anchor, index + 51) * 24
        const bit = new Graphics()
        bit.circle(0, 0, 5 + randomAt(event.sequence, event.anchor, index + 61) * 2).fill(bombColors[(index + 1) % bombColors.length])
        bit.position.set(x, y)
        container.addChild(bit)
        timeline.to(bit, { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance + 12, alpha: 0, duration: duration * 0.85, ease: 'power2.out' }, duration * 0.04 + index * 0.008)
      }
    }
  } else if (event.special === 'horizontal' || event.special === 'vertical') {
    const { x: anchorX, y: anchorY } = center(event.anchor)
    const horizontal = event.special === 'horizontal'
    const cellExtent = extent / gridSize
    const row = Math.floor(event.anchor / gridSize)
    const column = event.anchor % gridSize
    const cells = event.targetCells?.length
      ? event.targetCells
      : Array.from({ length: gridSize }, (_, offset) => horizontal ? row * gridSize + offset : offset * gridSize + column)
    const anchorLine = horizontal ? column : row
    let beamDrawn = false
    for (const direction of [-1, 1] as const) {
      const far = cells.reduce((current, cell) => {
        const line = horizontal ? cell % gridSize : Math.floor(cell / gridSize)
        if ((line - anchorLine) * direction <= 0) return current
        return direction > 0 ? Math.max(current, line) : Math.min(current, line)
      }, direction > 0 ? anchorLine : anchorLine)
      if (far === anchorLine) continue
      const distance = Math.abs(far - anchorLine)
      const length = (distance + 0.5) * cellExtent
      const beam = addSprite('effect-beam', anchorX, anchorY, length, 72, 0.95, direction > 0 ? 0 : 1, 0.5)
      if (!beam) continue
      beamDrawn = true
      if (!horizontal) beam.sprite.rotation = Math.PI / 2
      beam.sprite.scale.set(beam.baseScaleX * 0.04, beam.baseScaleY * 0.7)
      const armDelay = timing.stripeAnticipationSeconds
      const armDuration = timing.stripeTravelSeconds * Math.min(1, (distance + 0.5) / gridSize)
      timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: armDuration, ease: 'power2.out' }, armDelay)
      timeline.to(beam.sprite, { alpha: 0, duration: 0.12, ease: 'power1.in' }, armDelay + armDuration - 0.04)
    }
    if (!beamDrawn) {
      if (horizontal) fallback.rect(Math.min(...cells.map(cell => (cell % gridSize) * cellExtent)), anchorY - 10, (Math.max(...cells.map(cell => cell % gridSize)) - Math.min(...cells.map(cell => cell % gridSize)) + 1) * cellExtent, 20).fill({ color: 0xffffff, alpha: 0.82 })
      else fallback.rect(anchorX - 10, Math.min(...cells.map(cell => Math.floor(cell / gridSize) * cellExtent)), 20, (Math.max(...cells.map(cell => Math.floor(cell / gridSize))) - Math.min(...cells.map(cell => Math.floor(cell / gridSize))) + 1) * cellExtent).fill({ color: 0xffffff, alpha: 0.82 })
      timeline.to(fallback, { alpha: 0, duration: 0.24, ease: 'power1.out' }, timing.stripeAnticipationSeconds)
    }
    for (const [index, cell] of cells.entries()) {
      const point = center(cell)
      const delay = timing.stripeAnticipationSeconds + stripeImpactSeconds(event.anchor, cell, event.special, gridSize)
      addCellFlash(point.x, point.y, 44, delay)
      if (cell !== event.anchor && (!compact || index % 2 === 0)) addSparkle(point.x, point.y, 34, delay + 0.02, (randomAt(event.sequence, cell, 3) - 0.5) * 0.8)
    }
    addSparkle(anchorX, anchorY, 72, timing.stripeAnticipationSeconds * 0.5, horizontal ? 0 : Math.PI / 2)
  } else if (event.special === 'wrapped') {
    const { x, y } = center(event.anchor)
    const first = event.phase === 'first'
    const blastDuration = first ? timing.wrappedFirstBlastSeconds : timing.wrappedSecondBlastSeconds
    const ring = addSprite('effect-shockwave', x, y, first ? 150 : 170, first ? 150 : 170, first ? 0.9 : 1)
    if (ring) {
      ring.sprite.scale.set(ring.baseScaleX * 0.3, ring.baseScaleY * 0.3)
      timeline.to(ring.sprite.scale, { x: ring.baseScaleX * (first ? 1.5 : 2.35), y: ring.baseScaleY * (first ? 1.5 : 2.35), duration: blastDuration * 0.82, ease: 'power2.out' }, 0)
      timeline.to(ring.sprite, { alpha: 0, duration: blastDuration * 0.82, ease: 'power1.out' }, 0)
    } else {
      fallback.circle(x, y, first ? 40 : 48).fill({ color: 0xffdc70, alpha: 0.55 }).stroke({ color: 0xffffff, width: 5 })
      timeline.to(fallback, { alpha: 0, duration: blastDuration, ease: 'power1.out' }, 0)
    }
    const blastStar = addSprite('effect-sparkle', x, y, first ? 118 : 150, first ? 118 : 150, 0)
    if (blastStar) {
      blastStar.sprite.scale.set(blastStar.baseScaleX * 0.3, blastStar.baseScaleY * 0.3)
      timeline.to(blastStar.sprite.scale, { x: blastStar.baseScaleX * 1.1, y: blastStar.baseScaleY * 1.1, duration: blastDuration * 0.9, ease: 'power2.out' }, 0)
      timeline.to(blastStar.sprite, { alpha: 0.95, duration: blastDuration * 0.25, ease: 'power1.out' }, 0)
      timeline.to(blastStar.sprite, { alpha: 0, duration: blastDuration * 0.65, ease: 'power1.in' }, blastDuration * 0.25)
    }
    const flashDuration = Math.max(0.16, blastDuration * 0.78)
    for (const [order, cell] of event.targetCells.entries()) {
      const point = center(cell)
      addCellFlash(point.x, point.y, first ? 44 : 48, 0.012 + order * 0.008, undefined, flashDuration)
    }
    const wrapSparkles = compact ? 4 : 8
    for (let index = 0; index < wrapSparkles; index++) {
      const angle = index * Math.PI * 2 / wrapSparkles
      addSparkle(x + Math.cos(angle) * (28 + (index % 2) * 14), y + Math.sin(angle) * (28 + (index % 2) * 14), first ? 38 : 44, 0.02 + index * 0.014, angle)
    }
    if (!first) {
      for (let index = 0; index < 4; index++) {
        const angle = index * Math.PI / 2 + Math.PI / 4
        const arc = addSprite('effect-electric-arc', x + Math.cos(angle) * 30, y + Math.sin(angle) * 30, 62, 62, 0.9)
        if (!arc) continue
        arc.sprite.rotation = angle
        arc.sprite.scale.set(arc.baseScaleX * 0.55, arc.baseScaleY * 0.55)
        const delay = index * 0.02
        timeline.to(arc.sprite.scale, { x: arc.baseScaleX * 1.1, y: arc.baseScaleY * 1.1, duration: blastDuration * 0.82, ease: 'power2.out' }, delay)
        timeline.to(arc.sprite, { alpha: 0, duration: blastDuration * 0.82, ease: 'power1.in' }, delay)
      }
    }
  } else if (event.special === 'bomb') {
    const { x, y } = center(event.anchor)
    const tint = event.targetColor ? COLOR_HEX[event.targetColor] : undefined
    const targetCells = event.targetCells
    if (targetCells && targetCells.length > 0) {
      const maxVisuals = compact ? 12 : MAX_BOMB_TARGET_VISUALS
      const visuals = targetCells.length <= maxVisuals
        ? targetCells
        : Array.from({ length: maxVisuals }, (_, index) => targetCells[Math.min(targetCells.length - 1, Math.floor(index * targetCells.length / maxVisuals))]!)
      const seen = new Set<number>()
      visuals.forEach((cell, index) => {
        if (cell === event.anchor || seen.has(cell)) return
        seen.add(cell)
        const point = center(cell)
        const beamStart = timing.bombAnticipationSeconds + index * 0.012
        const ringStart = beamStart + timing.bombBeamSeconds
        const dx = point.x - x, dy = point.y - y
        const distance = Math.hypot(dx, dy)
        if (distance > 1) {
          const beam = addSprite('effect-beam', x, y, distance, 26, 0.95, 0, 0.5)
          if (beam) {
            if (tint !== undefined) beam.sprite.tint = tint
            beam.sprite.rotation = Math.atan2(dy, dx)
            beam.sprite.scale.set(beam.baseScaleX * 0.08, beam.baseScaleY * 0.65)
            timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: timing.bombBeamSeconds, ease: 'power2.out' }, beamStart)
            timeline.to(beam.sprite, { alpha: 0, duration: timing.bombBeamSeconds * 0.75, ease: 'power1.in' }, beamStart + timing.bombBeamSeconds * 0.62)
          }
        }
        const targetRing = addSprite('effect-shockwave', point.x, point.y, 62, 62, 0.95)
        if (targetRing) {
          if (tint !== undefined) targetRing.sprite.tint = tint
          targetRing.sprite.scale.set(targetRing.baseScaleX * 0.25, targetRing.baseScaleY * 0.25)
          timeline.to(targetRing.sprite.scale, { x: targetRing.baseScaleX * 1.25, y: targetRing.baseScaleY * 1.25, duration: 0.3, ease: 'power2.out' }, ringStart)
          timeline.to(targetRing.sprite, { alpha: 0, duration: 0.3, ease: 'power1.out' }, ringStart + 0.08)
        }
        addSparkle(point.x, point.y, 42, ringStart + 0.03)
        addCellFlash(point.x, point.y, 52, ringStart + 0.02, tint)
      })
      fallback.circle(x, y, 30).fill({ color: tint ?? 0xffffff, alpha: 0.45 })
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
      const flare = addSprite('effect-sparkle', x, y, 170, 170, 0)
      if (flare) {
        if (tint !== undefined) flare.sprite.tint = tint
        flare.sprite.scale.set(flare.baseScaleX * 0.25, flare.baseScaleY * 0.25)
        timeline.to(flare.sprite.scale, { x: flare.baseScaleX * 1.25, y: flare.baseScaleY * 1.25, duration: 0.28, ease: 'power2.out' }, 0)
        timeline.to(flare.sprite, { alpha: 1, duration: 0.05, ease: 'power1.out' }, 0)
        timeline.to(flare.sprite, { alpha: 0, duration: 0.28, ease: 'power1.in' }, 0.05)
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
    const fishGroup = new Container()
    fishGroup.position.set(from.x, from.y)
    container.addChild(fishGroup)
    const fishArt = (event.color ? `candy-${event.color}-fish` : 'special-fish') as ImageId
    const fish = addSprite(textures.has(fishArt) ? fishArt : 'special-fish', 0, 0, 58, 58, 1, 0.5, 0.5, fishGroup)
    if (!fish) {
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
    fishGroup.rotation = direction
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
        fishGroup.rotation = direction + Math.sin(t * Math.PI * 5) * 0.14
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
      const impactStart = FISH_TRAVEL_DURATION
      const cells = event.targetCells ?? []
      if (event.impact === 'wrapped') {
        const blast = addSprite('effect-shockwave', to.x, to.y, 140, 140, 0.95)
        if (blast) {
          blast.sprite.scale.set(blast.baseScaleX * 0.25, blast.baseScaleY * 0.25)
          timeline.to(blast.sprite.scale, { x: blast.baseScaleX * 2.4, y: blast.baseScaleY * 2.4, duration: 0.46, ease: 'power2.out' }, impactStart)
          timeline.to(blast.sprite, { alpha: 0, duration: 0.46, ease: 'power1.out' }, impactStart)
        } else {
          fallback.circle(to.x, to.y, 70).fill({ color: 0xffdc70, alpha: 0.55 }).stroke({ color: 0xffffff, width: 5 })
          timeline.to(fallback, { alpha: 0, duration: 0.46, ease: 'power1.out' }, impactStart)
        }
        for (const [index, cell] of cells.entries()) {
          const point = center(cell)
          addCellFlash(point.x, point.y, 42, impactStart + index * 0.008)
        }
        for (let index = 0; index < 6; index++) {
          const angle = index * Math.PI / 3
          addSparkle(to.x + Math.cos(angle) * (28 + (index % 2) * 12), to.y + Math.sin(angle) * (28 + (index % 2) * 12), 34, impactStart + index * 0.015, angle)
        }
      } else {
        const horizontal = event.impact === 'horizontal'
        const beam = addSprite('effect-beam', horizontal ? extent / 2 : to.x, horizontal ? to.y : extent / 2, extent, 72, 1)
        if (beam) {
          if (!horizontal) beam.sprite.rotation = Math.PI / 2
          beam.sprite.scale.set(beam.baseScaleX * 0.05, beam.baseScaleY * 0.55)
          timeline.to(beam.sprite.scale, { x: beam.baseScaleX, y: beam.baseScaleY, duration: 0.14, ease: 'power2.out' }, impactStart)
          timeline.to(beam.sprite, { alpha: 0, duration: timing.stripeTravelSeconds * 0.75, ease: 'power1.in' }, impactStart + 0.05)
        } else {
          if (horizontal) fallback.rect(0, to.y - 10, extent, 20).fill({ color: 0xffffff, alpha: 0.82 })
          else fallback.rect(to.x - 10, 0, 20, extent).fill({ color: 0xffffff, alpha: 0.82 })
          timeline.to(fallback, { alpha: 0, duration: timing.stripeTravelSeconds, ease: 'power1.out' }, impactStart)
        }
        for (const [index, cell] of cells.entries()) {
          const point = center(cell)
          addCellFlash(point.x, point.y, 34, impactStart + index * 0.012)
          if (!compact || index % 2 === 0) addSparkle(point.x, point.y, 26, impactStart + index * 0.012 + 0.02, (randomAt(event.sequence, cell, 3) - 0.5) * 0.8)
        }
      }
    }
    addSparkle(from.x, from.y, 44, 0, 0.2)
    addSparkle(to.x, to.y, 58, FISH_TRAVEL_DURATION, 0)
  }

  if (timeline.duration() === 0) timeline.to(fallback, { alpha: 0, duration: 0.01 }, 0)
  return { container, pause: () => { timeline.pause() }, resume: () => { timeline.resume() }, cancel: () => { timeline.kill() } }
}
