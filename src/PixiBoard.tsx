import { gsap } from 'gsap'
import { Application, Container, Graphics, Rectangle, Sprite } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { getArtState, preloadArt, subscribeArt } from './assets/art-loader'
import { BoardBackdrop, type BoardMarker, CellLayerArt, EMPTY_CELL_LAYERS, OccupantArt } from './assets/pixi-art'
import { createBoardEffect, FISH_TRAVEL_DURATION } from './assets/pixi-effects'
import { type Game, size } from './domain/core'
import { type OccupantReference, type SwapCommand, validateCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { bombTargetColor } from './domain/special-effects'
import { isPageSuspended } from './lifecycle/page-lifecycle'
import { type AnimationHandle, getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'
import { PRESENTATION_TIMING, stripeImpactSeconds } from './presentation/timing'

const cellSize = 64, extent = size * cellSize
const swapDuration = PRESENTATION_TIMING.swapSeconds
const invalidNudge = PRESENTATION_TIMING.invalidSwapNudgeSeconds, invalidReturn = PRESENTATION_TIMING.invalidSwapReturnSeconds
const dragThreshold = cellSize / 3
const cascadeStagger = PRESENTATION_TIMING.cascadeStaggerSeconds, cascadeMaxDelay = PRESENTATION_TIMING.cascadeMaxDelaySeconds
const hintIdleDelay = 2500
const emptyMoving: ReadonlySet<number> = new Set()
const crushColors: Readonly<Record<string, number>> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const compactEffects = typeof window !== 'undefined' && (window.matchMedia('(max-width: 600px)').matches || navigator.hardwareConcurrency <= 4)
type CrushEntry = Readonly<{ container: Container; timeline: gsap.core.Timeline; block?: symbol }>
type FishImpact = Readonly<{ delay: number; occupantId: number | null }>
type SpriteEntry = { art: OccupantArt; appearanceKey: string; spawn?: gsap.core.Timeline; held?: boolean; reveal?: gsap.core.Timeline; creationPending?: boolean; bubble?: Graphics; bubbleTween?: gsap.core.Tween; bubbleTimer?: number }
type QueuedCrush = Readonly<{ sprite: SpriteEntry; container: Container; occupantId: number; impact: number; block: symbol }>
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void }>

function findHint(game: Game): readonly [number, number] | null {
  if (game.status !== 'playing' || game.moves <= 0) return null
  for (let index = 0; index < game.board.length; index++) {
    const first = game.board[index]
    if (!first) continue
    const neighbors = [index % size < size - 1 ? index + 1 : -1, index + size < game.board.length ? index + size : -1]
    for (const second of neighbors) {
      if (second < 0) continue
      const other = game.board[second]
      if (!other) continue
      if (validateCommand(game, emptyMoving, { first: { index, id: first.id }, second: { index: second, id: other.id } }, size)) return [index, second]
    }
  }
  return null
}

export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), underLayer = new Container(), overLayer = new Container(), crushLayer = new Container()
    const backdrop = new BoardBackdrop(extent)
    const cellArts = Array.from({ length: size * size }, (_, index) => new CellLayerArt(index % size * cellSize, Math.floor(index / size) * cellSize, cellSize))
    const sprites = new Map<number, SpriteEntry>()
    const crushSprites = new Map<number, SpriteEntry>()
    const spriteCells = new Map<number, number>()
    const effectLayers = new Set<Container>()
    const crushEntries = new Set<CrushEntry>()
    const crushBlocks = new Set<symbol>()
    const pendingCreationDelays = new Map<number, number>()
    const pendingHiddenCrushes: QueuedCrush[] = []
    const heldAnimations = new Set<gsap.core.Timeline>()
    const heldMoveIds = new Set<number>()
    const fishImpacts = new Map<number, FishImpact>()
    const pendingConversions = new Set<number>()
    const lifecycle = { disposed: false }
    const motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    let reducedMotion = motionQuery?.matches ?? false
    let initialized = false
    let hasReconciled = false
    let driver: PresentationDriver | null = null
    let cascadeCursor = 0
    let hintCells: readonly number[] = []
    let hintPulse: gsap.core.Tween | null = null
    let hintTimer: number | null = null
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    let renderQueued = false
    const scheduleRender = (): void => {
      if (renderQueued) return
      renderQueued = true
      queueMicrotask(() => {
        renderQueued = false
        render()
      })
    }
    const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
    const resetTransform = (art: OccupantArt) => { art.container.scale.set(1, 1); art.container.rotation = 0; art.container.alpha = 1 }
    const landBounce = (sprite: SpriteEntry): void => {
      if (reducedMotion || lifecycle.disposed) return
      const { container } = sprite.art
      if (sprite.spawn || gsap.isTweening(container) || gsap.isTweening(container.scale)) return
      const timeline = gsap.timeline({
        onUpdate: scheduleRender,
        onComplete: () => { resetTransform(sprite.art); scheduleRender() },
      })
      timeline.to(container.scale, { x: 1.07, y: 0.9, duration: 0.045, ease: 'power1.out' }, 0)
      timeline.to(container.scale, { x: 1, y: 1, duration: 0.15, ease: 'back.out(2.8)' }, 0.045)
    }
    const clearBubbleTimer = (sprite: SpriteEntry): void => {
      if (sprite.bubbleTimer === undefined) return
      window.clearTimeout(sprite.bubbleTimer)
      sprite.bubbleTimer = undefined
    }
    const ensureBubble = (sprite: SpriteEntry): Graphics => {
      if (sprite.bubble && sprite.bubble.parent === sprite.art.container) return sprite.bubble
      const bubble = new Graphics()
      bubble.circle(0, 0, 28).fill({ color: 0xffffff, alpha: 0.06 })
      bubble.circle(0, 0, 28).stroke({ color: 0xffffff, width: 3.2, alpha: 0.85 })
      bubble.circle(0, 0, 25).stroke({ color: 0xd9f6ff, width: 1.2, alpha: 0.35 })
      bubble.ellipse(-9, -10, 8, 4.2).fill({ color: 0xffffff, alpha: 0.82 })
      bubble.ellipse(10, 11, 3.5, 2).fill({ color: 0xffffff, alpha: 0.42 })
      bubble.alpha = 0
      bubble.scale.set(0.86, 0.86)
      sprite.art.container.addChild(bubble)
      sprite.bubble = bubble
      return bubble
    }
    const cancelBubbleTween = (sprite: SpriteEntry): void => {
      if (!sprite.bubbleTween) return
      sprite.bubbleTween.kill()
      sprite.bubbleTween = undefined
    }
    const hideBubble = (sprite: SpriteEntry, duration = 0.08): void => {
      if (!sprite.bubble) return
      clearBubbleTimer(sprite)
      cancelBubbleTween(sprite)
      const bubble = sprite.bubble
      gsap.killTweensOf(bubble)
      if (reducedMotion || duration <= 0) {
        bubble.alpha = 0
        bubble.visible = false
        return
      }
      sprite.bubbleTween = gsap.to(bubble, {
        alpha: 0,
        duration,
        ease: 'power1.in',
        onUpdate: scheduleRender,
        onComplete: () => {
          sprite.bubbleTween = undefined
          if (sprite.bubble === bubble) bubble.visible = false
        },
      })
    }
    const showBubble = (sprite: SpriteEntry, occupantId?: number, persistent = false): void => {
      if (reducedMotion || lifecycle.disposed) return
      const bubble = ensureBubble(sprite)
      if (persistent && occupantId !== undefined) {
        clearBubbleTimer(sprite)
        sprite.bubbleTimer = window.setTimeout(() => {
          sprite.bubbleTimer = undefined
          if (lifecycle.disposed) return
          hideBubble(sprite, 0.09)
          if (sprites.get(occupantId) === sprite && !gsap.isTweening(sprite.art.container) && !gsap.isTweening(sprite.art.container.scale)) landBounce(sprite)
        }, 140)
      }
      if (bubble.visible && bubble.alpha > 0.2 && !sprite.bubbleTween) return
      const wasVisible = bubble.visible && bubble.alpha > 0.2
      cancelBubbleTween(sprite)
      gsap.killTweensOf(bubble)
      bubble.visible = true
      if (wasVisible) {
        bubble.alpha = 0.85
        bubble.scale.set(1, 1)
        return
      }
      bubble.alpha = 0
      bubble.scale.set(0.86, 0.86)
      sprite.bubbleTween = gsap.to(bubble, {
        alpha: 0.85,
        duration: 0.045,
        ease: 'power1.out',
        onUpdate: scheduleRender,
        onComplete: () => { sprite.bubbleTween = undefined },
      })
      gsap.to(bubble.scale, { x: 1, y: 1, duration: 0.07, ease: 'back.out(2)', onUpdate: scheduleRender })
    }
    const destroyBubble = (sprite: SpriteEntry): void => {
      clearBubbleTimer(sprite)
      cancelBubbleTween(sprite)
      if (!sprite.bubble) return
      gsap.killTweensOf(sprite.bubble)
      sprite.bubble.destroy()
      sprite.bubble = undefined
    }
    const animationHandle = (animation: gsap.core.Tween | gsap.core.Timeline, onCancel?: () => void): AnimationHandle => ({
      pause: () => { animation.pause() },
      resume: () => { animation.resume() },
      cancel: () => { animation.kill(); onCancel?.() },
    })
    const cancelSpawn = (sprite: SpriteEntry): void => {
      if (!sprite.spawn) return
      sprite.spawn.kill()
      sprite.spawn = undefined
    }
    const cancelReveal = (sprite: SpriteEntry, show = false): void => {
      if (sprite.reveal) {
        sprite.reveal.kill()
        sprite.reveal = undefined
      }
      sprite.creationPending = false
      if (show && sprite.art.container.parent) {
        sprite.art.container.visible = true
        resetTransform(sprite.art)
      }
    }
    const spawnPop = (sprite: SpriteEntry, special = false): void => {
      if (reducedMotion) return
      cancelSpawn(sprite)
      const { container } = sprite.art
      gsap.killTweensOf(container.scale)
      resetTransform(sprite.art)
      const base = special ? 0.48 : 0.55
      const peak = special ? 1.18 : 1.1
      const rise = special ? 0.07 : 0.08
      const dip = special ? 0.05 : 0.045
      const settle = special ? 0.085 : 0.075
      container.scale.set(base, base)
      const timeline = gsap.timeline({
        onUpdate: scheduleRender,
        onComplete: () => { sprite.spawn = undefined; resetTransform(sprite.art); scheduleRender() },
      })
      timeline.to(container.scale, { x: peak, y: peak, duration: rise, ease: 'back.out(2.2)' }, 0)
      timeline.to(container.scale, { x: 0.96, y: 0.96, duration: dip, ease: 'sine.inOut' }, rise)
      timeline.to(container.scale, { x: 1, y: 1, duration: settle, ease: 'back.out(1.8)' }, rise + dip)
      sprite.spawn = timeline
    }
    const revealCreatedSpecial = (sprite: SpriteEntry): void => {
      if (lifecycle.disposed) return
      sprite.reveal = undefined
      sprite.creationPending = false
      sprite.held = false
      const container = sprite.art.container
      if (!container.parent) return
      container.visible = true
      resetTransform(sprite.art)
      spawnPop(sprite, true)
      scheduleRender()
    }
    const scheduleCreationReveal = (sprite: SpriteEntry, delay: number): void => {
      cancelReveal(sprite)
      sprite.creationPending = true
      sprite.art.container.visible = false
      if (reducedMotion || delay <= 0) {
        revealCreatedSpecial(sprite)
        return
      }
      const timeline = gsap.timeline({ onUpdate: scheduleRender })
      timeline.call(() => revealCreatedSpecial(sprite), undefined, delay)
      sprite.reveal = timeline
    }
    const releaseCrushHold = (): void => {
      if (lifecycle.disposed || crushBlocks.size > 0) return
      for (const timeline of [...heldAnimations]) {
        heldAnimations.delete(timeline)
        timeline.play()
      }
      for (const [occupantId, sprite] of sprites) {
        if (!sprite.held) continue
        sprite.held = false
        if (sprite.creationPending) continue
        sprite.art.container.visible = true
        resetTransform(sprite.art)
        if (!heldMoveIds.has(occupantId)) {
          const parts = sprite.appearanceKey.split(':')
          spawnPop(sprite, (parts[1] ?? '') !== '' || parts[3] === 'true')
        }
      }
      for (const occupantId of heldMoveIds) {
        const sprite = sprites.get(occupantId)
        if (sprite && sprite.art.container.visible) showBubble(sprite, occupantId, true)
      }
      scheduleRender()
    }
    const killHintPulse = (): void => {
      if (!hintPulse) return
      hintPulse.kill()
      hintPulse = null
    }
    const startHintPulse = (): void => {
      killHintPulse()
      if (!hintCells.length) return
      if (reducedMotion) {
        for (const index of hintCells) cellArts[index]?.setHintPulse(0.7)
        render()
        return
      }
      const pulse = { value: 0 }
      hintPulse = gsap.to(pulse, {
        value: 1,
        duration: 0.55,
        ease: 'sine.inOut',
        repeat: -1,
        yoyo: true,
        onUpdate: () => {
          for (const index of hintCells) cellArts[index]?.setHintPulse(pulse.value)
          scheduleRender()
        },
      })
    }
    const hideHint = (): void => {
      killHintPulse()
      if (!hintCells.length) return
      for (const index of hintCells) cellArts[index]?.setHinted(false)
      hintCells = []
      render()
    }
    const showHint = (pair: readonly [number, number]): void => {
      killHintPulse()
      for (const index of hintCells) cellArts[index]?.setHinted(false)
      hintCells = [...pair]
      for (const index of hintCells) cellArts[index]?.setHinted(true)
      startHintPulse()
      render()
    }
    const scheduleHint = (): void => {
      if (hintTimer !== null) {
        window.clearTimeout(hintTimer)
        hintTimer = null
      }
      hideHint()
      const current = latestRef.current
      if (lifecycle.disposed || isPageSuspended() || current.game.status !== 'playing' || current.game.moves <= 0 || current.moving.size > 0 || current.selected) return
      hintTimer = window.setTimeout(() => {
        hintTimer = null
        const latest = latestRef.current
        if (lifecycle.disposed || isPageSuspended() || document.hidden || latest.game.status !== 'playing' || latest.game.moves <= 0 || latest.moving.size > 0 || latest.selected) return
        const pair = findHint(latest.game)
        if (pair) showHint(pair)
      }, hintIdleDelay)
    }
    const handleMotionChange = (event: MediaQueryListEvent): void => {
      reducedMotion = event.matches
      if (!reducedMotion) {
        if (hintCells.length) startHintPulse()
        return
      }
      for (const sprite of sprites.values()) {
        cancelReveal(sprite, true)
        destroyBubble(sprite)
        if (!sprite.spawn) continue
        cancelSpawn(sprite)
        resetTransform(sprite.art)
      }
      pendingCreationDelays.clear()
      for (const timeline of [...heldAnimations]) timeline.kill()
      heldAnimations.clear()
      heldMoveIds.clear()
      for (const queued of pendingHiddenCrushes.splice(0)) queued.container.destroy({ children: true })
      for (const entry of [...crushEntries]) {
        entry.timeline.kill()
        entry.container.destroy({ children: true })
        if (entry.block) crushBlocks.delete(entry.block)
        crushEntries.delete(entry)
      }
      crushSprites.clear()
      crushBlocks.clear()
      releaseCrushHold()
      fishImpacts.clear()
      pendingConversions.clear()
      killHintPulse()
      for (const index of hintCells) cellArts[index]?.setHintPulse(0.7)
      render()
    }
    motionQuery?.addEventListener('change', handleMotionChange)
    const spawnCrushDebris = (x: number, y: number, color: number, impact: number, occupantId: number): void => {
      if (lifecycle.disposed) return
      const container = new Container()
      container.position.set(x, y)
      const textures = getArtState().textures
      const debrisDuration = PRESENTATION_TIMING.crushDebrisSeconds
      const timeline = gsap.timeline({ onUpdate: scheduleRender })
      const starTexture = textures.get('effect-sparkle')
      const addStar = (starSize: number, delay: number, rotation: number): void => {
        if (starTexture) {
          const star = new Sprite(starTexture)
          star.anchor.set(0.5)
          const base = starSize / starTexture.width
          star.rotation = rotation
          star.scale.set(base * 0.3, base * 0.3)
          star.alpha = 0
          container.addChild(star)
          timeline.to(star, { alpha: 1, duration: 0.03, ease: 'power1.out' }, delay)
          timeline.to(star, { alpha: 0, duration: 0.25, ease: 'power1.in' }, delay + 0.04)
          timeline.to(star.scale, { x: base * 1.2, y: base * 1.2, duration: 0.11, ease: 'power2.out' }, delay)
          timeline.to(star.scale, { x: base * 0.45, y: base * 0.45, duration: 0.17, ease: 'power1.in' }, delay + 0.11)
        } else {
          const flash = new Graphics()
          flash.circle(0, 0, starSize * 0.28).fill({ color: 0xffffff, alpha: 1 })
          flash.alpha = 0.75
          container.addChild(flash)
          timeline.to(flash, { alpha: 0, duration: 0.18, ease: 'power1.out' }, delay)
        }
      }
      addStar(impact >= 1.3 ? 76 : 42, 0, 0)
      addStar(impact >= 1.3 ? 44 : 24, 0.015, Math.PI / 4)
      const fragmentTexture = textures.get('effect-fragment')
      const shardCount = compactEffects ? 4 : impact >= 1.3 ? 8 : 5
      for (let index = 0; index < shardCount; index++) {
        const angle = (((occupantId * 73 + index * 137) % 360) / 180 + 0.35) * Math.PI
        const distance = (24 + (occupantId * 31 + index * 53) % 26) * (impact >= 1.3 ? 1.25 : 1)
        const shardSize = (impact >= 1.3 ? 26 : 21) + (occupantId + index * 7) % 12
        const spin = (index % 2 === 0 ? 1 : -1) * (1.6 + (occupantId + index) % 5 * 0.35)
        const startRadius = 6
        const startX = Math.cos(angle) * startRadius
        const startY = Math.sin(angle) * startRadius
        const endX = Math.cos(angle) * distance
        const endY = Math.sin(angle) * distance + 20
        const delay = index * 0.005
        if (fragmentTexture) {
          const shard = new Sprite(fragmentTexture)
          shard.anchor.set(0.5)
          const base = shardSize / fragmentTexture.width
          shard.tint = color
          shard.position.set(startX, startY)
          shard.rotation = angle
          shard.scale.set(base * 1.35, base * 0.75)
          container.addChild(shard)
          timeline.to(shard, {
            x: endX,
            y: endY,
            rotation: angle + spin,
            duration: debrisDuration,
            ease: 'power2.out',
          }, delay)
          timeline.to(shard.scale, { x: base * 0.45, y: base * 0.35, duration: debrisDuration, ease: 'power1.in' }, delay)
          timeline.to(shard, { alpha: 0, duration: debrisDuration * 0.55, ease: 'power1.in' }, delay + debrisDuration * 0.45)
        } else {
          const radius = 5 + (occupantId + index * 7) % 4
          const shard = new Graphics()
          shard.poly([-radius, -radius * 0.5, radius * 0.7, -radius, radius, radius * 0.45, -radius * 0.25, radius * 0.9]).fill(color)
          shard.poly([-radius * 0.45, -radius * 0.35, radius * 0.25, -radius * 0.55, radius * 0.15, radius * 0.05]).fill({ color: 0xffffff, alpha: 0.55 })
          shard.position.set(startX, startY)
          shard.rotation = angle
          shard.scale.set(1.35, 0.7)
          container.addChild(shard)
          timeline.to(shard, { x: endX, y: endY, rotation: angle + spin, duration: debrisDuration, ease: 'power2.out' }, delay)
          timeline.to(shard.scale, { x: 0.35, y: 0.35, duration: debrisDuration, ease: 'power1.in' }, delay)
          timeline.to(shard, { alpha: 0, duration: debrisDuration * 0.55, ease: 'power1.in' }, delay + debrisDuration * 0.45)
        }
      }
      addStar(20, 0.06, Math.PI / 3)
      addStar(16, 0.12, -Math.PI / 5)
      const entry: CrushEntry = { container, timeline }
      timeline.eventCallback('onComplete', () => { crushEntries.delete(entry); container.destroy({ children: true }); scheduleRender() })
      crushEntries.add(entry)
      crushLayer.addChild(container)
    }
    function beginCrush(sprite: SpriteEntry, container: Container, occupantId: number, impact: number, block: symbol): void {
      if (lifecycle.disposed) return
      cancelSpawn(sprite)
      if (sprite.reveal) {
        sprite.reveal.kill()
        sprite.reveal = undefined
      }
      sprite.creationPending = false
      gsap.killTweensOf(container)
      gsap.killTweensOf(container.scale)
      container.visible = true
      resetTransform(sprite.art)
      const color = crushColors[sprite.appearanceKey.split(':')[0] ?? ''] ?? 0xffffff
      const spin = ((occupantId * 37) % 100 / 100 - 0.5) * 0.35 * impact
      const windup = PRESENTATION_TIMING.crushWindupSeconds
      const collapse = PRESENTATION_TIMING.crushCollapseSeconds
      const peak = 1.05 * Math.min(1.15, impact)
      const origin = { x: container.x, y: container.y }
      clearBubbleTimer(sprite)
      cancelBubbleTween(sprite)
      const showCrushBubble = impact <= 1.05
      const bubble = showCrushBubble ? ensureBubble(sprite) : null
      if (bubble) {
        gsap.killTweensOf(bubble)
        bubble.visible = true
        bubble.alpha = 0
        bubble.scale.set(0.86, 0.86)
      } else if (sprite.bubble) {
        gsap.killTweensOf(sprite.bubble)
        sprite.bubble.alpha = 0
        sprite.bubble.visible = false
      }
      const entry: CrushEntry = {
        container,
        block,
        timeline: gsap.timeline({
          onUpdate: scheduleRender,
          onComplete: () => {
            crushEntries.delete(entry)
            if (crushSprites.get(occupantId) === sprite) crushSprites.delete(occupantId)
            container.destroy({ children: true })
            crushBlocks.delete(block)
            if (!lifecycle.disposed) {
              const queued = pendingHiddenCrushes.splice(0)
              if (queued.length) {
                for (const item of queued) {
                  crushBlocks.add(item.block)
                  beginCrush(item.sprite, item.container, item.occupantId, item.impact, item.block)
                }
              } else {
                releaseCrushHold()
              }
            }
            scheduleRender()
          },
        }),
      }
      entry.timeline.to(container.scale, { x: peak, y: peak, duration: windup, ease: 'sine.out' }, 0)
      entry.timeline.to(container.scale, { x: 0.55, y: 0.55, duration: collapse, ease: 'power2.in' }, windup)
      entry.timeline.to(container, { alpha: 0, duration: collapse * 0.9, ease: 'power1.in' }, windup)
      entry.timeline.to(container, { rotation: spin, duration: windup + collapse, ease: 'power1.in' }, 0)
      if (bubble) {
        entry.timeline.to(bubble, { alpha: 0.82, duration: Math.min(0.045, windup * 0.5), ease: 'power1.out' }, 0)
        entry.timeline.to(bubble.scale, { x: 1, y: 1, duration: windup, ease: 'back.out(1.8)' }, 0)
        entry.timeline.to(bubble, { alpha: 0, duration: collapse, ease: 'power1.in' }, windup)
        entry.timeline.to(bubble.scale, { x: 1.16, y: 1.16, duration: collapse, ease: 'power2.out' }, windup)
      }
      entry.timeline.call(() => spawnCrushDebris(origin.x, origin.y, color, impact, occupantId), undefined, windup + collapse * 0.2)
      crushEntries.add(entry)
    }
    const crushOccupant = (occupantId: number, delay = 0, impact = 1): void => {
      const sprite = sprites.get(occupantId)
      if (!sprite) return
      sprites.delete(occupantId)
      spriteCells.delete(occupantId)
      crushSprites.set(occupantId, sprite)
      const container = sprite.art.container
      const block = Symbol()
      const creationPending = sprite.creationPending === true
      crushLayer.addChild(container)
      if (!creationPending && sprite.held && crushBlocks.size > 0) {
        sprite.held = false
        heldMoveIds.delete(occupantId)
        container.visible = false
        pendingHiddenCrushes.push({ sprite, container, occupantId, impact, block })
        return
      }
      sprite.held = false
      heldMoveIds.delete(occupantId)
      if (!creationPending) container.visible = true
      crushBlocks.add(block)
      const armed = sprite.appearanceKey.endsWith(':true')
      if (delay <= 0) {
        if (creationPending) revealCreatedSpecial(sprite)
        beginCrush(sprite, container, occupantId, impact, block)
        return
      }
      const wait = gsap.timeline({ onUpdate: scheduleRender })
      const placeholder: CrushEntry = { container, block, timeline: wait }
      if (armed) {
        cancelSpawn(sprite)
        gsap.killTweensOf(container)
        gsap.killTweensOf(container.scale)
        resetTransform(sprite.art)
        wait.to(container.scale, { x: 1.16, y: 1.16, duration: delay * 0.45, ease: 'sine.inOut' }, 0)
        wait.to(container.scale, { x: 1, y: 1, duration: delay * 0.55, ease: 'sine.inOut' }, delay * 0.45)
      }
      wait.call(() => {
        crushEntries.delete(placeholder)
        beginCrush(sprite, container, occupantId, impact, block)
      }, undefined, delay)
      crushEntries.add(placeholder)
    }
    const host: PresentationHost = {
      reconcile(snapshot: PresentationSnapshot) {
        const initialLoad = !hasReconciled
        backdrop.sync()
        const ids = new Set<number>()
        for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
        for (const [id, sprite] of sprites) if (!ids.has(id)) { cancelSpawn(sprite); cancelReveal(sprite); destroyBubble(sprite); sprite.art.destroy(); sprites.delete(id); spriteCells.delete(id) }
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
            turtle: snapshot.game.level.turtles[index] === true,
            overlay: snapshot.game.overlay[index] ?? 0,
            selected: snapshot.selected?.index === index && candy?.id === snapshot.selected.id,
            targeted: selectedBombColor !== null && !!candy && !candy.licorice && candy.special !== 'bomb' && candy.color === selectedBombColor,
            targetColor: selectedBombColor,
          })
        })
        snapshot.game.board.forEach((candy, index) => {
          if (!candy) return
          const { x, y } = center(index)
          const existing = sprites.get(candy.id)
          const conversionPending = pendingConversions.has(candy.id) && existing !== undefined
          const nextKey = conversionPending ? existing.appearanceKey : `${candy.color}:${candy.special ?? ''}:${candy.licorice ?? false}:${candy.armed ?? false}`
          const creationDelay = pendingCreationDelays.get(candy.id)
          if (creationDelay !== undefined) pendingCreationDelays.delete(candy.id)
          let sprite = existing
          if (!sprite) {
            const art = new OccupantArt()
            art.container.position.set(x, snapshot.moving.has(candy.id) ? y - cellSize : y)
            const holding = !initialLoad && crushBlocks.size > 0
            sprite = { art, appearanceKey: nextKey, held: holding }
            sprites.set(candy.id, sprite)
            app.stage.addChild(art.container)
            sprite.art.sync(candy)
            if (creationDelay !== undefined) {
              scheduleCreationReveal(sprite, creationDelay)
            } else if (holding) art.container.visible = false
            else if (!initialLoad && !snapshot.moving.has(candy.id)) spawnPop(sprite, candy.special !== undefined || candy.armed === true)
          } else {
            const container = sprite.art.container
            const upgraded = !conversionPending && !initialLoad && nextKey !== sprite.appearanceKey && (candy.special !== undefined || candy.armed === true) && !snapshot.moving.has(candy.id) && !sprite.spawn && !gsap.isTweening(container) && !gsap.isTweening(container.scale)
            if (!conversionPending) {
              sprite.art.sync(candy)
              sprite.appearanceKey = nextKey
            }
            if (upgraded) {
              if (crushBlocks.size > 0 && !sprite.held) {
                sprite.held = true
                container.visible = false
              } else if (!sprite.held) spawnPop(sprite, true)
            }
          }
          spriteCells.set(candy.id, index)
        })
        app.stage.setChildIndex(overLayer, app.stage.children.length - 1)
        app.stage.setChildIndex(crushLayer, app.stage.children.length - 1)
        for (const effect of effectLayers) app.stage.setChildIndex(effect, app.stage.children.length - 1)
        hasReconciled = true
        render()
      },
      snapOccupant(occupantId, cell) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return
        cancelSpawn(sprite)
        cancelReveal(sprite)
        destroyBubble(sprite)
        sprite.held = false
        heldMoveIds.delete(occupantId)
        sprite.art.container.visible = true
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
        cancelSpawn(sprite)
        resetTransform(sprite.art)
        const held = crushBlocks.size > 0
        const falling = y > container.y + 1
        if (falling && !held) showBubble(sprite, occupantId, true)
        const timeline = gsap.timeline({ paused: held, onUpdate: scheduleRender })
        timeline.to(container, { x, y, duration, ease: falling ? 'none' : 'power2.out' }, 0)
        if (held) {
          heldAnimations.add(timeline)
          heldMoveIds.add(occupantId)
        }
        timeline.eventCallback('onComplete', () => {
          heldAnimations.delete(timeline)
          heldMoveIds.delete(occupantId)
          resetTransform(sprite.art)
          scheduleRender()
          onComplete()
        })
        return {
          pause: () => { timeline.pause() },
          resume: () => { if (!heldAnimations.has(timeline)) timeline.resume() },
          cancel: () => {
            heldAnimations.delete(timeline)
            heldMoveIds.delete(occupantId)
            timeline.kill()
            resetTransform(sprite.art)
          },
        }
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        cancelSpawn(first)
        cancelSpawn(second)
        resetTransform(first.art)
        resetTransform(second.art)
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const firstContainer = first.art.container, secondContainer = second.art.container
        const swapBubbles = [first, second].map(sprite => {
          clearBubbleTimer(sprite)
          cancelBubbleTween(sprite)
          const bubble = ensureBubble(sprite)
          gsap.killTweensOf(bubble)
          bubble.visible = true
          bubble.alpha = 0
          bubble.scale.set(0.86, 0.86)
          return bubble
        })
        const timeline = gsap.timeline({
          onUpdate: scheduleRender,
          onComplete: () => {
            resetTransform(first.art)
            resetTransform(second.art)
            destroyBubble(first)
            destroyBubble(second)
            scheduleRender()
            onComplete()
          },
        })
        timeline.to(swapBubbles, { alpha: 0.86, duration: swapDuration * 0.25, ease: 'power1.out' }, 0)
        for (const bubble of swapBubbles) timeline.to(bubble.scale, { x: 1, y: 1, duration: swapDuration * 0.4, ease: 'back.out(2)' }, 0)
        timeline.to(swapBubbles, { alpha: 0, duration: swapDuration * 0.25, ease: 'power1.in' }, swapDuration * 0.75)
        if (event.accepted) {
          timeline.to(firstContainer, { x: firstOther.x, y: firstOther.y, duration: swapDuration, ease: 'power2.inOut' }, 0)
          timeline.to(secondContainer, { x: secondOther.x, y: secondOther.y, duration: swapDuration, ease: 'power2.inOut' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1.03, y: 1.03, duration: swapDuration * 0.4, ease: 'power1.out' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1, y: 1, duration: swapDuration * 0.6, ease: 'power1.inOut' }, swapDuration * 0.4)
        } else {
          const dx = (firstOther.x - firstHome.x) * 0.22
          const dy = (firstOther.y - firstHome.y) * 0.22
          timeline.to(firstContainer, { x: firstHome.x + dx, y: firstHome.y + dy, duration: invalidNudge, ease: 'power2.out' }, 0)
          timeline.to(secondContainer, { x: secondHome.x - dx, y: secondHome.y - dy, duration: invalidNudge, ease: 'power2.out' }, 0)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1.04, y: 0.96, duration: invalidNudge, ease: 'power1.out' }, 0)
          timeline.to(firstContainer, { x: firstHome.x, y: firstHome.y, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to(secondContainer, { x: secondHome.x, y: secondHome.y, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
          timeline.to([firstContainer.scale, secondContainer.scale], { x: 1, y: 1, duration: invalidReturn, ease: 'back.out(2.2)' }, invalidNudge)
        }
        return animationHandle(timeline, () => {
          resetTransform(first.art)
          resetTransform(second.art)
          destroyBubble(first)
          destroyBubble(second)
        })
      },
      showEffect(event: PresentationEffectEvent, onComplete, causalDelay = 0) {
        const isCreation = event.kind === 'creation'
        const cascadeDelay = isCreation ? 0 : Math.min(cascadeCursor * cascadeStagger, cascadeMaxDelay)
        if (!isCreation) cascadeCursor++
        // Explicit causal delays already encode combo/conversion order; do not stack the generic
        // in-update cascade stagger on top of them (it delayed Color Bomb conversions/activations).
        let effectDelay = causalDelay > 0 || event.kind === 'combo' ? causalDelay : cascadeDelay
        if (event.kind === 'creation') pendingCreationDelays.set(event.occupantId, effectDelay)
        if (event.kind === 'damage') {
          for (const cell of event.cells) {
            const impact = fishImpacts.get(cell)
            if (impact) effectDelay = Math.max(effectDelay, impact.delay)
          }
          const cause: Readonly<{ anchor: number; special: 'horizontal' | 'vertical' }> | null = event.cause && (event.cause.special === 'horizontal' || event.cause.special === 'vertical')
            ? { anchor: event.cause.anchor, special: event.cause.special }
            : null
          for (const occupantId of event.removedIds) {
            const cell = spriteCells.get(occupantId)
            const stripeOffset = cause && cell !== undefined ? stripeImpactSeconds(cause.anchor, cell, cause.special, size) : 0
            const baseDelay = effectDelay + stripeOffset
            const impact = cell === undefined ? undefined : fishImpacts.get(cell)
            const crushDelay = impact && (impact.occupantId === null || impact.occupantId === occupantId) ? Math.max(baseDelay, impact.delay) : baseDelay
            const impactScale = event.cause
              ? event.cause.special === 'bomb' ? 1.35 : event.cause.special === 'wrapped' ? 1.22 : 1.12
              : 1
            crushOccupant(occupantId, crushDelay, impactScale)
          }
          for (const cell of event.cells) fishImpacts.delete(cell)
        } else if (event.kind === 'special' && event.special === 'fish' && event.target !== undefined) {
          let occupantId: number | null = null
          for (const [id, cell] of spriteCells) if (cell === event.target && sprites.has(id)) { occupantId = id; break }
          fishImpacts.set(event.target, { delay: effectDelay + FISH_TRAVEL_DURATION, occupantId })
        }
        if (event.kind === 'conversion' && effectDelay > 0) pendingConversions.add(event.occupantId)
        let cleanup = () => {}
        const convertOccupant = (conversion: Extract<PresentationEffectEvent, { kind: 'conversion' }>): void => {
          pendingConversions.delete(conversion.occupantId)
          const sprite = crushSprites.get(conversion.occupantId) ?? sprites.get(conversion.occupantId)
          if (!sprite) return
          const container = sprite.art.container
          cancelSpawn(sprite)
          sprite.appearanceKey = `${conversion.color}:${conversion.special}:false:false`
          sprite.art.sync({ color: conversion.color, special: conversion.special })
          if (sprite.held || !container.parent) return
          resetTransform(sprite.art)
          container.visible = true
          spawnPop(sprite, true)
          scheduleRender()
        }
        const cellColor = new Map<number, number>()
        for (const [id, cell] of spriteCells) {
          const sprite = sprites.get(id) ?? crushSprites.get(id)
          if (!sprite) continue
          const hex = crushColors[sprite.appearanceKey.split(':')[0] ?? '']
          if (hex !== undefined) cellColor.set(cell, hex)
        }
        const playback = createBoardEffect(event, { extent, gridSize: size, center, colorAt: cell => cellColor.get(cell) }, scheduleRender, () => { cleanup(); onComplete() }, effectDelay, convertOccupant)
        cleanup = () => {
          if (event.kind === 'creation') pendingCreationDelays.delete(event.occupantId)
          if (event.kind === 'conversion') pendingConversions.delete(event.occupantId)
          effectLayers.delete(playback.container)
          playback.container.destroy({ children: true })
          scheduleRender()
        }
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
        cascadeCursor = 0
        created.update({ generation: current.attempt, log: current.presentation, snapshot: { game: current.game, moving: current.moving, selected: current.selected } })
        scheduleHint()
      }
      updateRef.current()
    })()
    return () => {
      lifecycle.disposed = true
      if (hintTimer !== null) {
        window.clearTimeout(hintTimer)
        hintTimer = null
      }
      killHintPulse()
      for (const index of hintCells) cellArts[index]?.setHinted(false)
      hintCells = []
      motionQuery?.removeEventListener('change', handleMotionChange)
      unsubscribeArt()
      if (driver) {
        if (getActivePresentationDriver() === driver) setActivePresentationDriver(null)
        driver.dispose()
      }
      updateRef.current = null
      for (const effect of effectLayers) effect.destroy({ children: true })
      effectLayers.clear()
      for (const timeline of heldAnimations) timeline.kill()
      heldAnimations.clear()
      heldMoveIds.clear()
      for (const queued of pendingHiddenCrushes.splice(0)) queued.container.destroy({ children: true })
      for (const entry of crushEntries) { entry.timeline.kill(); entry.container.destroy({ children: true }) }
      crushEntries.clear()
      crushSprites.clear()
      crushBlocks.clear()
      for (const sprite of sprites.values()) { cancelSpawn(sprite); cancelReveal(sprite); destroyBubble(sprite); sprite.art.destroy() }
      sprites.clear()
      spriteCells.clear()
      pendingCreationDelays.clear()
      fishImpacts.clear()
      pendingConversions.clear()
      if (initialized) app.destroy(true, { children: true })
      else { backdrop.destroy(); for (const art of cellArts) art.destroy() }
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
