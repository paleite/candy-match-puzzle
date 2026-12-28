import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Color, TemporaryWrapped } from '../domain/core'
import type { Special } from '../domain/specials'
import { type ArtState, getArtState } from './art-loader'
import type { ImageId } from './manifest'

const OCCUPANT_ART_SIZE = 56
const PENDING_WRAPPED_GLOW_SIZE = 64
const LICORICE_ART_SIZE = 54
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const FROSTING_ART: readonly ImageId[] = ['blocker-frosting-1', 'blocker-frosting-2', 'blocker-frosting-3', 'blocker-frosting-4', 'blocker-frosting-5']
const OVERLAY_ART: readonly ImageId[] = ['overlay-lock-1', 'overlay-lock-2']
const TURTLE_INTACT_ART: ImageId = 'blocker-turtle-2'
const TURTLE_CRACKED_ART: ImageId = 'blocker-turtle-1'
export type BoardMarker = 'none' | 'dispenser' | 'portal-entrance' | 'portal-exit'
const MARKER_ART: Record<Exclude<BoardMarker, 'none'>, ImageId> = {
  dispenser: 'board-dispenser',
  'portal-entrance': 'board-portal-entrance',
  'portal-exit': 'board-portal-exit',
}

export type CandyAppearance = Readonly<{ color: Color; special?: Special; licorice?: boolean; temporary?: TemporaryWrapped }>

type CandySpriteLayer = Readonly<{
  id: ImageId
  layer: 'back' | 'base' | 'over'
  size: number
  alpha: number
}>

function candyColorArt(color: Color, variant: 'normal' | Exclude<Special, 'bomb'>): ImageId {
  return `candy-${color}-${variant}` as ImageId
}

export function resolveCandyLayers(candy: CandyAppearance): readonly CandySpriteLayer[] {
  if (candy.licorice) return [
    { id: candyColorArt(candy.color, 'normal'), layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 },
    { id: 'blocker-licorice', layer: 'over', size: LICORICE_ART_SIZE, alpha: 1 },
  ]
  if (candy.temporary?.kind === 'wrapped') return [
    { id: 'effect-armed-glow', layer: 'back', size: PENDING_WRAPPED_GLOW_SIZE, alpha: 0.95 },
    { id: candyColorArt(candy.color, 'wrapped'), layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 },
  ]
  if (candy.special === 'bomb') return [{ id: 'candy-color-bomb', layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 }]
  return [{ id: candyColorArt(candy.color, candy.special ?? 'normal'), layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 }]
}

function drawProceduralCandy(graphic: Graphics, candy: CandyAppearance): void {
  graphic.clear().roundRect(-24, -24, 48, 48, 14).fill(candy.licorice ? 0x24202b : palette[candy.color])
  if (candy.licorice) graphic.circle(0, 0, 15).stroke({ color: 0x777777, width: 5 })
  if (candy.temporary?.kind === 'wrapped') graphic.circle(0, 0, 25).stroke({ color: 0xffdd44, width: 4 })
  if (candy.special === 'horizontal' || candy.special === 'vertical') {
    for (const offset of [-12, 0, 12]) {
      if (candy.special === 'horizontal') graphic.rect(-21, offset - 3, 42, 6).fill(0xffffff)
      else graphic.rect(offset - 3, -21, 6, 42).fill(0xffffff)
    }
  }
  if (candy.special === 'wrapped' || candy.temporary?.kind === 'wrapped') graphic.rect(-5, -24, 10, 48).fill(0xffffff).rect(-24, -5, 48, 10).fill(0xffffff)
  if (candy.special === 'bomb') graphic.circle(0, 0, 23).fill(0x51311e).circle(-8, -8, 4).fill(0xffdd44).circle(9, 6, 4).fill(0x55ccff)
  if (candy.special === 'fish') graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
}

function configureSprite(sprite: Sprite, texture: Texture, size: number, alpha: number): void {
  sprite.texture = texture
  sprite.width = size
  sprite.height = size
  sprite.alpha = alpha
  sprite.rotation = 0
  sprite.visible = true
}

export class OccupantArt {
  readonly container = new Container()
  private readonly fallback = new Graphics()
  private readonly glowSprite = new Sprite()
  private readonly baseSprite = new Sprite()
  private readonly overlaySprite = new Sprite()
  private appearance = ''
  private artState: ArtState | null = null

  constructor() {
    for (const sprite of [this.glowSprite, this.baseSprite, this.overlaySprite]) {
      sprite.anchor.set(0.5)
      sprite.visible = false
      this.container.addChild(sprite)
    }
    this.fallback.visible = false
    this.container.addChild(this.fallback)
  }

  sync(candy: CandyAppearance, state: ArtState = getArtState()): void {
    const appearance = `${candy.color}:${candy.special ?? ''}:${candy.licorice ?? false}:${candy.temporary?.kind ?? ''}`
    if (appearance === this.appearance && state === this.artState) return
    this.appearance = appearance
    this.artState = state
    const layers = resolveCandyLayers(candy)
    const textures = layers.map(layer => state.textures.get(layer.id))
    const complete = layers.length > 0 && textures.every((texture): texture is Texture => texture !== undefined)
    if (complete) {
      this.fallback.clear()
      this.fallback.visible = false
      for (const sprite of [this.glowSprite, this.baseSprite, this.overlaySprite]) sprite.visible = false
      layers.forEach((layer, index) => {
        const texture = textures[index]
        if (!texture) return
        const sprite = layer.layer === 'back' ? this.glowSprite : layer.layer === 'base' ? this.baseSprite : this.overlaySprite
        configureSprite(sprite, texture, layer.size, layer.alpha)
      })
    } else {
      for (const sprite of [this.glowSprite, this.baseSprite, this.overlaySprite]) sprite.visible = false
      drawProceduralCandy(this.fallback, candy)
      this.fallback.visible = true
    }
  }

  destroy(): void {
    this.container.destroy({ children: true })
  }
}

export class BoardBackdrop {
  readonly container = new Container()
  private readonly sprite = new Sprite()
  private artState: ArtState | null = null

  constructor(private readonly extent: number) {
    this.sprite.visible = false
    this.container.addChild(this.sprite)
  }

  sync(state: ArtState = getArtState()): void {
    if (state === this.artState) return
    this.artState = state
    const texture = state.textures.get('board-background')
    if (texture) {
      this.sprite.texture = texture
      this.sprite.width = this.extent
      this.sprite.height = this.extent
      this.sprite.visible = true
    } else {
      this.sprite.visible = false
    }
  }

  destroy(): void {
    this.container.destroy({ children: true })
  }
}

export type CellLayerState = {
  readonly playable: boolean
  readonly marker: BoardMarker
  readonly jelly: number
  readonly chocolate: boolean
  readonly frosting: number
  readonly turtle: boolean
  readonly overlay: number
  readonly selected: boolean
  readonly targeted: boolean
  readonly targetColor: Color | null
}

export const EMPTY_CELL_LAYERS: CellLayerState = { playable: false, marker: 'none', jelly: 0, chocolate: false, frosting: 0, turtle: false, overlay: 0, selected: false, targeted: false, targetColor: null }

export class CellLayerArt {
  readonly under = new Container()
  readonly over = new Container()
  private readonly tileFallback = new Graphics()
  private readonly layerFallback = new Graphics()
  private readonly overFallback = new Graphics()
  private readonly hintRing = new Graphics()
  private readonly selectionRing = new Graphics()
  private readonly targetRing = new Graphics()
  private readonly tileSprite = new Sprite()
  private readonly markerSprite = new Sprite()
  private readonly jellySprite = new Sprite()
  private readonly overSprites = {
    chocolate: new Sprite(),
    frosting: new Sprite(),
    overlay: new Sprite(),
  }
  private layersKey = ''
  private artState: ArtState | null = null

  constructor(x: number, y: number, private readonly cellSize: number) {
    this.under.position.set(x, y)
    this.over.position.set(x, y)
    const center = cellSize / 2
    for (const sprite of [this.tileSprite, this.markerSprite, this.jellySprite, ...Object.values(this.overSprites)]) this.prepareSprite(sprite, center)
    this.tileFallback.visible = false
    this.layerFallback.visible = false
    this.overFallback.visible = false
    this.selectionRing.visible = false
    this.targetRing.visible = false
    this.hintRing.visible = false
    this.hintRing.position.set(center, center)
    this.hintRing.circle(0, 0, this.cellSize * 0.43).fill({ color: 0xffe98a, alpha: 0.14 }).stroke({ color: 0xfff8d1, width: 4, alpha: 0.95 })
    this.hintRing.circle(0, 0, this.cellSize * 0.34).stroke({ color: 0xffdd66, width: 2, alpha: 0.55 })
    this.under.addChild(this.tileFallback, this.tileSprite, this.markerSprite, this.jellySprite, this.layerFallback, this.hintRing, this.targetRing, this.selectionRing)
    this.over.addChild(this.overFallback)
    for (const sprite of Object.values(this.overSprites)) this.over.addChild(sprite)
  }

  private prepareSprite(sprite: Sprite, center: number): void {
    sprite.anchor.set(0.5)
    sprite.position.set(center, center)
    sprite.width = this.cellSize
    sprite.height = this.cellSize
    sprite.visible = false
  }

  private showSprite(sprite: Sprite, texture: Texture | undefined, alpha: number): boolean {
    if (!texture) {
      sprite.visible = false
      return false
    }
    sprite.texture = texture
    sprite.width = this.cellSize
    sprite.height = this.cellSize
    sprite.alpha = alpha
    sprite.visible = true
    return true
  }

  sync(layers: CellLayerState, state: ArtState = getArtState()): void {
    const key = `${layers.playable}:${layers.marker}:${layers.jelly}:${layers.chocolate}:${layers.frosting}:${layers.turtle}:${layers.overlay}:${layers.selected}:${layers.targeted}:${layers.targetColor ?? ''}`
    if (key === this.layersKey && state === this.artState) return
    this.layersKey = key
    this.artState = state
    this.tileFallback.clear()
    this.layerFallback.clear()
    this.selectionRing.clear()
    this.targetRing.clear()
    this.tileFallback.visible = false
    this.layerFallback.visible = false
    this.selectionRing.visible = false
    this.targetRing.visible = false
    let tileFallbackVisible = false
    let layerFallbackVisible = false
    if (!layers.playable) {
      this.tileSprite.visible = false
      this.markerSprite.visible = false
      this.jellySprite.visible = false
      this.overSprites.chocolate.visible = false
      this.overSprites.frosting.visible = false
      this.overSprites.overlay.visible = false
      this.overFallback.clear()
      this.overFallback.visible = false
      return
    }
    if (!this.showSprite(this.tileSprite, state.textures.get('board-tile'), 1)) {
      this.tileFallback.roundRect(3, 3, this.cellSize - 6, this.cellSize - 6, 10).fill({ color: 0xffffff, alpha: 0.16 }).stroke({ color: 0xffffff, width: 1, alpha: 0.25 })
      tileFallbackVisible = true
    }
    if (layers.marker !== 'none') {
      const markerTexture = state.textures.get(MARKER_ART[layers.marker])
      if (!this.showSprite(this.markerSprite, markerTexture, 1)) {
        if (layers.marker === 'dispenser') {
          this.layerFallback.arc(this.cellSize / 2, this.cellSize / 2 + 4, 18, Math.PI, 0).stroke({ color: 0xff8fc8, width: 4 })
          this.layerFallback.poly([this.cellSize / 2 - 6, this.cellSize / 2 + 8, this.cellSize / 2 + 6, this.cellSize / 2 + 8, this.cellSize / 2, this.cellSize / 2 + 18]).fill(0xf0cf74)
        } else {
          this.layerFallback.circle(this.cellSize / 2, this.cellSize / 2, 22).stroke({ color: layers.marker === 'portal-entrance' ? 0x9deaff : 0xffc4e8, width: 4 })
        }
        layerFallbackVisible = true
      }
    } else this.markerSprite.visible = false
    if (layers.jelly > 0) {
      const jellyTexture = state.textures.get(layers.jelly >= 2 ? 'underlay-jelly-2' : 'underlay-jelly-1')
      if (!this.showSprite(this.jellySprite, jellyTexture, 1)) {
        this.layerFallback.roundRect(3, 3, this.cellSize - 6, this.cellSize - 6, 8).fill({ color: 0x7be6ef, alpha: 0.55 })
        layerFallbackVisible = true
      }
    } else this.jellySprite.visible = false
    this.tileFallback.visible = tileFallbackVisible
    this.layerFallback.visible = layerFallbackVisible
    this.overFallback.clear()
    let overFallbackVisible = false
    if (layers.chocolate) {
      const textured = this.showSprite(this.overSprites.chocolate, state.textures.get('blocker-chocolate'), 1)
      if (!textured) {
        this.overFallback.roundRect(6, 6, this.cellSize - 12, this.cellSize - 12, 6).fill(0x653a24)
        overFallbackVisible = true
      }
    } else this.overSprites.chocolate.visible = false
    if (layers.frosting > 0) {
      const index = Math.min(FROSTING_ART.length, Math.max(1, layers.frosting)) - 1
      const artId = layers.turtle ? layers.frosting >= 2 ? TURTLE_INTACT_ART : TURTLE_CRACKED_ART : FROSTING_ART[index]!
      const textured = this.showSprite(this.overSprites.frosting, state.textures.get(artId), 1)
      if (!textured) {
        if (layers.turtle) {
          this.overFallback.circle(this.cellSize / 2, this.cellSize / 2, 24).fill(0xf1ede3)
          this.overFallback.ellipse(this.cellSize / 2, this.cellSize / 2, 20, 22).fill(layers.frosting >= 2 ? 0xc4cb4d : 0x8b9233)
        } else {
          this.overFallback.roundRect(6, 6, this.cellSize - 12, this.cellSize - 12, 9).fill(0xffefd9).stroke({ color: 0xb88b72, width: layers.frosting * 2 })
        }
        overFallbackVisible = true
      }
    } else this.overSprites.frosting.visible = false
    if (layers.overlay > 0) {
      const index = Math.min(OVERLAY_ART.length, Math.max(1, layers.overlay)) - 1
      const textured = this.showSprite(this.overSprites.overlay, state.textures.get(OVERLAY_ART[index]!), 1)
      if (!textured) {
        this.overFallback.roundRect(5, 5, this.cellSize - 10, this.cellSize - 10, 8).stroke({ color: 0x9deaff, width: layers.overlay * 3 })
        overFallbackVisible = true
      }
    } else this.overSprites.overlay.visible = false
    this.overFallback.visible = overFallbackVisible
    const center = this.cellSize / 2
    if (layers.targeted && layers.targetColor) {
      const color = palette[layers.targetColor]
      this.targetRing.circle(center, center, this.cellSize * 0.42).fill({ color, alpha: 0.22 }).stroke({ color, alpha: 0.95, width: 3 })
      this.targetRing.visible = true
    }
    if (layers.selected) {
      // Candy Crush uses a circular ring behind the selected candy, not an overhead tile square.
      this.selectionRing.circle(center, center, this.cellSize * 0.37).stroke({ color: 0xd9fbff, width: 4, alpha: 0.95 })
      this.selectionRing.circle(center, center, this.cellSize * 0.31).stroke({ color: 0x8fe7ff, width: 2, alpha: 0.5 })
      this.selectionRing.visible = true
    }
  }

  setHinted(hinted: boolean): void {
    if (this.hintRing.visible === hinted) return
    this.hintRing.visible = hinted
    if (!hinted) {
      this.hintRing.alpha = 1
      this.hintRing.scale.set(1, 1)
    }
  }

  setHintPulse(value: number): void {
    if (!this.hintRing.visible) return
    const clamped = Math.min(1, Math.max(0, value))
    this.hintRing.alpha = 0.55 + 0.45 * clamped
    const scale = 0.92 + 0.09 * clamped
    this.hintRing.scale.set(scale, scale)
  }

  destroy(): void {
    this.under.destroy({ children: true })
    this.over.destroy({ children: true })
  }
}
