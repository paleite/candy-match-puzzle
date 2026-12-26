import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Candy, Color } from '../domain/core'
import type { Special } from '../domain/specials'
import { type ArtState, getArtState } from './art-loader'
import type { ImageId } from './manifest'

const OCCUPANT_ART_SIZE = 48
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const SPECIAL_ART: Record<Special, ImageId> = {
  horizontal: 'special-horizontal',
  vertical: 'special-vertical',
  wrapped: 'special-wrapped',
  bomb: 'special-bomb',
  fish: 'special-fish',
}

export type CandyAppearance = Pick<Candy, 'color' | 'special' | 'licorice' | 'armed'>

export function resolveCandyArt(candy: CandyAppearance): readonly ImageId[] {
  const base: ImageId = candy.licorice ? 'candy-licorice' : `candy-${candy.color}`
  const ids: ImageId[] = [base]
  if (candy.special) ids.push(SPECIAL_ART[candy.special])
  if (candy.armed) ids.push('armed-marker')
  return ids
}

function drawProceduralCandy(graphic: Graphics, candy: CandyAppearance): void {
  graphic.clear().roundRect(-24, -24, 48, 48, 14).fill(candy.licorice ? 0x24202b : palette[candy.color])
  if (candy.licorice) graphic.circle(0, 0, 15).stroke({ color: 0x777777, width: 5 })
  if (candy.special === 'horizontal' || candy.special === 'vertical') {
    for (const offset of [-12, 0, 12]) {
      if (candy.special === 'horizontal') graphic.rect(-21, offset - 3, 42, 6).fill(0xffffff)
      else graphic.rect(offset - 3, -21, 6, 42).fill(0xffffff)
    }
  }
  if (candy.armed) graphic.circle(0, 0, 20).stroke({ color: 0xffdd44, width: 4 })
  if (candy.special === 'wrapped' || candy.armed) graphic.rect(-5, -24, 10, 48).fill(0xffffff).rect(-24, -5, 48, 10).fill(0xffffff)
  if (candy.special === 'bomb') graphic.circle(0, 0, 23).fill(0x51311e).circle(-8, -8, 4).fill(0xffdd44).circle(9, 6, 4).fill(0x55ccff)
  if (candy.special === 'fish') graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
}

export class OccupantArt {
  readonly container = new Container()
  private readonly fallback = new Graphics()
  private readonly sprites = [new Sprite(), new Sprite(), new Sprite()] as const
  private appearance = ''
  private artState: ArtState | null = null

  constructor() {
    for (const sprite of this.sprites) {
      sprite.anchor.set(0.5)
      sprite.visible = false
      this.container.addChild(sprite)
    }
    this.fallback.visible = false
    this.container.addChild(this.fallback)
  }

  sync(candy: CandyAppearance, state: ArtState = getArtState()): void {
    const appearance = `${candy.color}:${candy.special}:${candy.licorice}:${candy.armed}`
    if (appearance === this.appearance && state === this.artState) return
    this.appearance = appearance
    this.artState = state
    const textures = resolveCandyArt(candy).map(id => state.textures.get(id))
    const complete = textures.every((texture): texture is Texture => texture !== undefined)
    if (complete) {
      this.fallback.clear()
      this.fallback.visible = false
      this.sprites.forEach((sprite, index) => {
        const texture = textures[index]
        if (!texture) {
          sprite.visible = false
          return
        }
        sprite.texture = texture
        sprite.width = OCCUPANT_ART_SIZE
        sprite.height = OCCUPANT_ART_SIZE
        sprite.visible = true
      })
    } else {
      for (const sprite of this.sprites) sprite.visible = false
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
  readonly jelly: number
  readonly chocolate: boolean
  readonly frosting: number
  readonly overlay: number
  readonly selected: boolean
}

export const EMPTY_CELL_LAYERS: CellLayerState = { jelly: 0, chocolate: false, frosting: 0, overlay: 0, selected: false }

export class CellLayerArt {
  readonly under = new Container()
  readonly over = new Container()
  private readonly underFallback = new Graphics()
  private readonly overFallback = new Graphics()
  private readonly jellySprite = new Sprite()
  private readonly overSprites = {
    chocolate: new Sprite(),
    frosting: new Sprite(),
    overlay: new Sprite(),
    selection: new Sprite(),
  }
  private layersKey = ''
  private artState: ArtState | null = null

  constructor(x: number, y: number, private readonly cellSize: number) {
    this.under.position.set(x, y)
    this.over.position.set(x, y)
    const center = cellSize / 2
    this.prepareSprite(this.jellySprite, center)
    this.underFallback.visible = false
    this.under.addChild(this.underFallback, this.jellySprite)
    this.overFallback.visible = false
    this.over.addChild(this.overFallback)
    for (const sprite of Object.values(this.overSprites)) {
      this.prepareSprite(sprite, center)
      this.over.addChild(sprite)
    }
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
    const key = `${layers.jelly}:${layers.chocolate}:${layers.frosting}:${layers.overlay}:${layers.selected}`
    if (key === this.layersKey && state === this.artState) return
    this.layersKey = key
    this.artState = state
    this.underFallback.clear()
    if (layers.jelly > 0) {
      const textured = this.showSprite(this.jellySprite, state.textures.get('layer-jelly'), 0.6)
      this.underFallback.visible = !textured
      if (!textured) this.underFallback.roundRect(3, 3, this.cellSize - 6, this.cellSize - 6, 8).fill({ color: 0x7be6ef, alpha: 0.6 })
    } else {
      this.jellySprite.visible = false
      this.underFallback.visible = false
    }
    this.overFallback.clear()
    let overFallbackVisible = false
    if (layers.chocolate) {
      const textured = this.showSprite(this.overSprites.chocolate, state.textures.get('layer-chocolate'), 1)
      if (!textured) {
        this.overFallback.roundRect(6, 6, this.cellSize - 12, this.cellSize - 12, 6).fill(0x653a24)
        overFallbackVisible = true
      }
    } else this.overSprites.chocolate.visible = false
    if (layers.frosting > 0) {
      const textured = this.showSprite(this.overSprites.frosting, state.textures.get('layer-frosting'), Math.min(1, 0.55 + layers.frosting * 0.09))
      if (!textured) {
        this.overFallback.roundRect(6, 6, this.cellSize - 12, this.cellSize - 12, 9).fill(0xffefd9).stroke({ color: 0xb88b72, width: layers.frosting * 2 })
        overFallbackVisible = true
      }
    } else this.overSprites.frosting.visible = false
    if (layers.overlay > 0) {
      const textured = this.showSprite(this.overSprites.overlay, state.textures.get('layer-overlay'), Math.min(1, 0.4 + layers.overlay * 0.3))
      if (!textured) {
        this.overFallback.roundRect(5, 5, this.cellSize - 10, this.cellSize - 10, 8).stroke({ color: 0x9deaff, width: layers.overlay * 3 })
        overFallbackVisible = true
      }
    } else this.overSprites.overlay.visible = false
    if (layers.selected) {
      const textured = this.showSprite(this.overSprites.selection, state.textures.get('layer-selection'), 1)
      if (!textured) {
        this.overFallback.roundRect(2, 2, this.cellSize - 4, this.cellSize - 4, 8).stroke({ color: 0xffffff, width: 3 })
        overFallbackVisible = true
      }
    } else this.overSprites.selection.visible = false
    this.overFallback.visible = overFallbackVisible
  }

  destroy(): void {
    this.under.destroy({ children: true })
    this.over.destroy({ children: true })
  }
}
