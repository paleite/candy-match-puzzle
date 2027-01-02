import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Color, TemporaryWrapped } from '../domain/core'
import type { Special } from '../domain/specials'
import type { CandyModifier, MagicMixerElement } from '../levels/features'
import { type ArtState, getArtState } from './art-loader'
import type { ImageId } from './manifest'

const OCCUPANT_ART_SIZE = 56
const PENDING_WRAPPED_GLOW_SIZE = 64
const LICORICE_ART_SIZE = 54
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const paletteKeys: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']
const ORDER_ITEM_COLORS: Readonly<Record<number, Color>> = { 1: 'red', 2: 'blue', 3: 'yellow', 4: 'orange', 5: 'purple', 6: 'green' }
const MIXER_ELEMENT_COLORS: Readonly<Record<MagicMixerElement, number>> = { chocolate: 0x6b3a1e, frosting: 0xfff3e0, 'licorice-square': 0x2a2330 }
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

export type CandyAppearance = Readonly<{
  color?: Color
  ingredient?: 'gummi' | 'sprinks'
  special?: Special
  licorice?: boolean
  temporary?: TemporaryWrapped
  modifier?: CandyModifier
  bombCountdown?: number
}>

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
  if (candy.ingredient || candy.color === undefined) return []
  const color = candy.color
  if (candy.licorice) return [
    { id: candyColorArt(color, 'normal'), layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 },
    { id: 'blocker-licorice', layer: 'over', size: LICORICE_ART_SIZE, alpha: 1 },
  ]
  if (candy.temporary?.kind === 'wrapped') return [
    { id: 'effect-armed-glow', layer: 'back', size: PENDING_WRAPPED_GLOW_SIZE, alpha: 0.95 },
    { id: candyColorArt(color, 'wrapped'), layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 },
  ]
  if (candy.special === 'bomb') return [{ id: 'candy-color-bomb', layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 }]
  return [{ id: candyColorArt(color, candy.special ?? 'normal'), layer: 'base', size: OCCUPANT_ART_SIZE, alpha: 1 }]
}

function drawProceduralIngredient(graphic: Graphics, ingredient: 'gummi' | 'sprinks'): void {
  if (ingredient === 'gummi') {
    graphic.roundRect(-17, -8, 34, 30, 12).fill(0x6fd65a)
    graphic.circle(0, -13, 14).fill(0x86ea6d)
    graphic.circle(-11, -24, 6).fill(0x86ea6d)
    graphic.circle(11, -24, 6).fill(0x86ea6d)
    graphic.ellipse(0, 8, 12, 11).fill({ color: 0xfff3a8, alpha: 0.85 })
    graphic.circle(-5, -14, 2.4).fill(0x1f3a1c)
    graphic.circle(5, -14, 2.4).fill(0x1f3a1c)
    graphic.circle(0, -9, 2).fill(0x2b4a25)
    return
  }
  graphic.circle(0, 2, 21).fill(0xff86d0).stroke({ color: 0x9c3d7f, width: 2 })
  graphic.ellipse(0, 8, 12, 11).fill({ color: 0xffe0f3, alpha: 0.9 })
  graphic.circle(-8, -8, 6).fill(0xffb3e3)
  graphic.circle(8, -8, 6).fill(0xffb3e3)
  graphic.circle(-8, -8, 2.4).fill(0x3c1c34)
  graphic.circle(8, -8, 2.4).fill(0x3c1c34)
  graphic.roundRect(-1.5, -28, 3, 10, 1.5).fill(0x9c3d7f)
  graphic.circle(0, -29, 4).fill(0xffe066)
  graphic.circle(-9, 9, 2.5).fill(0x64d6ff)
  graphic.circle(2, 14, 2.5).fill(0xffe066)
  graphic.circle(10, 6, 2.5).fill(0x7bff9d)
}

function drawProceduralCandy(graphic: Graphics, candy: CandyAppearance): void {
  graphic.clear()
  if (candy.ingredient) {
    drawProceduralIngredient(graphic, candy.ingredient)
    return
  }
  const baseColor = candy.color === undefined ? 0x9a8fb8 : palette[candy.color]
  graphic.roundRect(-24, -24, 48, 48, 14).fill(candy.licorice ? 0x24202b : baseColor)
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

function drawModifierBadge(graphic: Graphics, modifier: CandyModifier): void {
  const ox = 15
  const oy = -17
  graphic.circle(ox, oy, 10).fill({ color: 0x1b1726, alpha: 0.55 })
  switch (modifier) {
    case 'lucky':
      graphic.circle(ox - 3.6, oy, 3.4).fill(0x58c95a)
      graphic.circle(ox + 3.6, oy, 3.4).fill(0x58c95a)
      graphic.circle(ox, oy - 3.6, 3.4).fill(0x58c95a)
      graphic.circle(ox, oy + 3.6, 3.4).fill(0x58c95a)
      graphic.circle(ox, oy, 2.2).fill(0xfff0a0)
      break
    case 'chameleon':
      for (const [index, colorKey] of paletteKeys.entries()) {
        const angle = index * Math.PI / 3
        graphic.circle(ox + Math.cos(angle) * 6.5, oy + Math.sin(angle) * 6.5, 2.4).fill(palette[colorKey])
      }
      break
    case 'mystery':
      graphic.poly([ox, oy - 8, ox + 6, oy, ox, oy + 8, ox - 6, oy]).fill(0xd9b3ff).stroke({ color: 0xffffff, width: 1.5 })
      graphic.circle(ox, oy, 2).fill(0xffffff)
      break
    case 'time':
      graphic.circle(ox, oy, 7.5).fill({ color: 0x2c2438, alpha: 0.9 }).stroke({ color: 0xffffff, width: 1.8 })
      graphic.rect(ox - 1, oy - 5, 2, 6).fill(0xffffff)
      graphic.rect(ox, oy - 1, 5, 2).fill(0xffffff)
      break
    case 'extra-moves':
      graphic.roundRect(ox - 7, oy - 2.5, 14, 5, 2).fill(0x63d65a).stroke({ color: 0x1d6b2a, width: 1.2 })
      graphic.roundRect(ox - 2.5, oy - 7, 5, 14, 2).fill(0x63d65a).stroke({ color: 0x1d6b2a, width: 1.2 })
      break
    case 'sugar-key':
      graphic.circle(ox - 2, oy, 5).stroke({ color: 0xffd65a, width: 2.5 })
      graphic.roundRect(ox + 2, oy - 1.5, 9, 3, 1.5).fill(0xffd65a)
      graphic.rect(ox + 8, oy - 5, 2.5, 3.5).fill(0xffd65a)
      graphic.rect(ox + 5, oy - 5, 2.5, 3).fill(0xffd65a)
      break
  }
}

function drawBombCountdownOverlay(graphic: Graphics, countdown: number): void {
  const urgency = Math.min(1, Math.max(0, 1 - (Math.max(1, countdown) - 1) / 12))
  const color = countdown <= 3 ? 0xff5a3c : 0xffd24a
  graphic.circle(0, 0, 22).stroke({ color, width: 2 + urgency * 2, alpha: 0.45 + urgency * 0.5 })
  if (countdown <= 5) graphic.circle(0, 0, 25).stroke({ color: 0xff7a45, width: 1.5, alpha: 0.35 + urgency * 0.3 })
  graphic.roundRect(6, -24, 3, 9, 1.5).fill(0x6b4a35)
  graphic.circle(8, -25, 3.2).fill({ color: 0xffe066, alpha: 0.95 })
  graphic.circle(8, -25, 1.6).fill(0xffffff)
  const dots = Math.min(4, Math.max(1, Math.ceil(countdown / 3)))
  for (let index = 0; index < dots; index++) graphic.circle(-8 + index * 5, 24, 2).fill({ color, alpha: 0.85 })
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
  private readonly decoration = new Graphics()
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
    this.decoration.visible = false
    this.container.addChild(this.fallback, this.decoration)
  }

  sync(candy: CandyAppearance, state: ArtState = getArtState()): void {
    const appearance = `${candy.color ?? ''}:${candy.special ?? ''}:${candy.licorice ?? false}:${candy.temporary?.kind ?? ''}:${candy.ingredient ?? ''}:${candy.modifier ?? ''}:${candy.bombCountdown ?? ''}`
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
    this.decoration.clear()
    this.decoration.visible = candy.bombCountdown !== undefined || !!candy.modifier
    if (candy.bombCountdown !== undefined) drawBombCountdownOverlay(this.decoration, candy.bombCountdown)
    if (candy.modifier) drawModifierBadge(this.decoration, candy.modifier)
  }

  destroy(): void {
    this.container.destroy({ children: true })
  }
}

export class BoardBackdrop {
  readonly container = new Container()
  private readonly sprite = new Sprite()
  private artState: ArtState | null = null

  constructor(private readonly width: number, private readonly height: number = width) {
    this.sprite.visible = false
    this.container.addChild(this.sprite)
  }

  sync(state: ArtState = getArtState()): void {
    if (state === this.artState) return
    this.artState = state
    const texture = state.textures.get('board-background')
    if (texture) {
      this.sprite.texture = texture
      this.sprite.width = this.width
      this.sprite.height = this.height
      this.sprite.visible = true
    } else {
      this.sprite.visible = false
    }
  }

  destroy(): void {
    this.container.destroy({ children: true })
  }
}

export type CellFeatureOverlay = Readonly<{
  orderLockItem: number
  sugarChestLayers: number
  mixer: boolean
  mixerElements: readonly MagicMixerElement[]
  cannon: boolean
  cannonAmmo: Color | null
  gateDirection: 0 | 1 | 2 | 3 | null
  portalIndex: number
  skull: boolean
  cobraPath: boolean
  cobraSnake: boolean
  cobraBasket: boolean
  wrapperColor: Color | null
  gummyRopeLayers: number
  heavyLayeredLayers: number
  colorClusterColor: Color | null
  nestStrength: number
  cakeBombLayers: number
  fallingIcingLayers: number
  licoriceSquare: boolean
  licoriceLock: boolean
  marmaladeLayers: number
  frog: boolean
  frogFed: number
  frogStomach: number
  moonstruck: boolean
  owlMode: boolean
  rainbowRapids: 0 | 1 | 2
  rainbowColorIndex: number
  ingredientCollector: boolean
}>

export const EMPTY_CELL_FEATURE: CellFeatureOverlay = Object.freeze({
  orderLockItem: 0,
  sugarChestLayers: 0,
  mixer: false,
  mixerElements: [],
  cannon: false,
  cannonAmmo: null,
  gateDirection: null,
  portalIndex: -1,
  skull: false,
  cobraPath: false,
  cobraSnake: false,
  cobraBasket: false,
  wrapperColor: null,
  gummyRopeLayers: 0,
  heavyLayeredLayers: 0,
  colorClusterColor: null,
  nestStrength: 0,
  cakeBombLayers: 0,
  fallingIcingLayers: 0,
  licoriceSquare: false,
  licoriceLock: false,
  marmaladeLayers: 0,
  frog: false,
  frogFed: 0,
  frogStomach: 0,
  moonstruck: false,
  owlMode: false,
  rainbowRapids: 0,
  rainbowColorIndex: 0,
  ingredientCollector: false,
})

export function featureOverlayKey(feature: CellFeatureOverlay): string {
  if (feature === EMPTY_CELL_FEATURE) return ''
  return [
    feature.orderLockItem,
    feature.sugarChestLayers,
    feature.mixer ? feature.mixerElements.join(',') : '',
    feature.cannon ? feature.cannonAmmo ?? '-' : '',
    feature.gateDirection ?? '-',
    feature.portalIndex,
    feature.skull ? 'S' : '',
    feature.cobraPath ? 'p' : '',
    feature.cobraSnake ? 's' : '',
    feature.cobraBasket ? 'b' : '',
    feature.wrapperColor ?? '',
    feature.gummyRopeLayers,
    feature.heavyLayeredLayers,
    feature.colorClusterColor ?? '',
    feature.nestStrength,
    feature.cakeBombLayers,
    feature.fallingIcingLayers,
    feature.licoriceSquare ? 'q' : '',
    feature.licoriceLock ? 'L' : '',
    feature.marmaladeLayers,
    feature.frog ? `${feature.frogFed}/${feature.frogStomach}` : '',
    feature.moonstruck ? 'm' : '',
    feature.owlMode ? 'o' : '',
    feature.rainbowRapids,
    feature.rainbowColorIndex,
    feature.ingredientCollector ? 'c' : '',
  ].join('|')
}

function drawOrderLock(graphic: Graphics, item: number, cellSize: number): void {
  const center = cellSize / 2
  const thickness = 4
  const bracket = 13
  const corners: readonly Readonly<{ x: number; y: number; sx: number; sy: number }>[] = [
    { x: 4, y: 4, sx: 1, sy: 1 },
    { x: cellSize - 4, y: 4, sx: -1, sy: 1 },
    { x: 4, y: cellSize - 4, sx: 1, sy: -1 },
    { x: cellSize - 4, y: cellSize - 4, sx: -1, sy: -1 },
  ]
  for (const { x, y, sx, sy } of corners) {
    graphic.rect(sx > 0 ? x : x - bracket, sy > 0 ? y : y - thickness, bracket, thickness).fill({ color: 0x2f2a3a, alpha: 0.9 })
    graphic.rect(sx > 0 ? x : x - thickness, sy > 0 ? y : y - bracket, thickness, bracket).fill({ color: 0x2f2a3a, alpha: 0.9 })
  }
  graphic.roundRect(10, center - 3, cellSize - 20, 6, 3).fill({ color: 0x342f46, alpha: 0.85 })
  const itemColor = ORDER_ITEM_COLORS[item]
  graphic.circle(center, cellSize - 11, 5.5)
    .fill({ color: itemColor ? palette[itemColor] : 0xd0c7ff, alpha: 0.95 })
    .stroke({ color: 0xffffff, width: 1.5, alpha: 0.9 })
}

function drawSugarChest(graphic: Graphics, layers: number, cellSize: number): void {
  const center = cellSize / 2
  graphic.roundRect(11, 22, 42, 27, 5).fill(0x8b5a2e).stroke({ color: 0x462a12, width: 2 })
  graphic.roundRect(9, 17, 46, 13, 5).fill(0xa9703c).stroke({ color: 0x462a12, width: 2 })
  graphic.rect(center - 3, 18, 6, 30).fill({ color: 0xffd24a, alpha: 0.95 })
  graphic.circle(center, 32, 4.5).fill(0xffe680).stroke({ color: 0x6b4516, width: 1.5 })
  for (let index = 0; index < Math.min(layers, 4); index++) {
    graphic.roundRect(11, 36 + index * 3, 42, 2, 1).fill({ color: 0x5d3a1c, alpha: 0.6 })
  }
}

function drawMagicMixer(graphic: Graphics, elements: readonly MagicMixerElement[], cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center, center - 2, 19).fill({ color: 0x4e3f6e, alpha: 0.9 }).stroke({ color: 0xc4aee8, width: 2.5 })
  graphic.ellipse(center, center - 14, 16, 6).fill(0x6c5a90)
  for (let index = 0; index < 8; index++) {
    const angle = index * Math.PI / 4
    graphic.circle(center + Math.cos(angle) * 21, center - 2 + Math.sin(angle) * 21, 2.6).fill(0x9d86c8)
  }
  const pips = elements.slice(0, 4)
  pips.forEach((element, index) => {
    const x = center + (index - (pips.length - 1) / 2) * 9
    graphic.circle(x, center + 6, 3.6).fill(MIXER_ELEMENT_COLORS[element]).stroke({ color: 0xffffff, width: 1, alpha: 0.8 })
  })
}

function drawCannon(graphic: Graphics, ammo: Color | null, cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center, center + 10, 13).fill(0x474d63).stroke({ color: 0xcbd4f0, width: 2 })
  graphic.roundRect(center - 6, center - 18, 12, 24, 4).fill(0x33394d).stroke({ color: 0xcbd4f0, width: 2 })
  graphic.circle(center, center - 20, 6).stroke({ color: 0x33394d, width: 4 })
  if (ammo) graphic.circle(center, center + 10, 5.2).fill(palette[ammo]).stroke({ color: 0xffffff, width: 1.5 })
}

function drawGateArrow(graphic: Graphics, direction: 0 | 1 | 2 | 3, cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center, center, 20).fill({ color: 0x2d2740, alpha: 0.42 }).stroke({ color: 0xffd65a, width: 2.5 })
  const arrows: number[][] = [
    [center, center - 14, center - 11, center + 7, center + 11, center + 7],
    [center + 14, center, center - 7, center - 11, center - 7, center + 11],
    [center, center + 14, center - 11, center - 7, center + 11, center - 7],
    [center - 14, center, center + 7, center - 11, center + 7, center + 11],
  ]
  graphic.poly(arrows[direction] ?? arrows[0]!).fill({ color: 0xffd65a, alpha: 0.9 }).stroke({ color: 0x5a3d00, width: 1.5 })
}

function drawPortalRing(graphic: Graphics, index: number, cellSize: number): void {
  const center = cellSize / 2
  const normalized = ((index % paletteKeys.length) + paletteKeys.length) % paletteKeys.length
  const color = palette[paletteKeys[normalized] ?? 'blue']
  graphic.circle(center, center, 22).fill({ color, alpha: 0.16 }).stroke({ color, width: 5, alpha: 0.9 })
  graphic.circle(center, center, 14).stroke({ color: 0xffffff, width: 2, alpha: 0.65 })
  graphic.arc(center, center, 18, -0.6, 1.2).stroke({ color: 0xffffff, width: 2, alpha: 0.55 })
  graphic.arc(center, center, 18, Math.PI - 0.6, Math.PI + 1.2).stroke({ color, width: 2, alpha: 0.85 })
}

function drawSkull(graphic: Graphics, cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center, center - 5, 14).fill(0xf2efe4).stroke({ color: 0x8a8272, width: 2 })
  graphic.roundRect(center - 8, center + 6, 16, 10, 3).fill(0xe6e0cf).stroke({ color: 0x8a8272, width: 2 })
  graphic.circle(center - 6, center - 5, 4).fill(0x2b2533)
  graphic.circle(center + 6, center - 5, 4).fill(0x2b2533)
  graphic.poly([center, center + 1, center - 3, center + 5, center + 3, center + 5]).fill(0x2b2533)
  graphic.rect(center - 6, center + 10, 3, 5).fill(0x8a8272)
  graphic.rect(center - 1, center + 10, 3, 5).fill(0x8a8272)
  graphic.rect(center + 4, center + 10, 3, 5).fill(0x8a8272)
}

function drawCobraSnake(graphic: Graphics, cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center - 9, center + 8, 10).fill(0x3ea84c).stroke({ color: 0x1c5a25, width: 2 })
  graphic.circle(center + 5, center + 4, 10).fill(0x4bbd5a).stroke({ color: 0x1c5a25, width: 2 })
  graphic.circle(center + 4, center - 12, 10).fill(0x58cf66).stroke({ color: 0x1c5a25, width: 2 })
  graphic.circle(center + 1, center - 14, 2.4).fill(0xfff6c8)
  graphic.circle(center + 8, center - 14, 2.4).fill(0xfff6c8)
  graphic.circle(center + 1, center - 14, 1.1).fill(0x24160a)
  graphic.circle(center + 8, center - 14, 1.1).fill(0x24160a)
  graphic.roundRect(center + 3, center - 3, 3, 8, 1.5).fill(0xff5a5a)
}

function drawCobraBasket(graphic: Graphics, cellSize: number): void {
  const center = cellSize / 2
  graphic.poly([center - 18, center + 2, center + 18, center + 2, center + 14, center + 20, center - 14, center + 20])
    .fill(0xb9793a)
    .stroke({ color: 0x5e3a16, width: 2 })
  graphic.rect(center - 19, center - 2, 38, 6).fill(0xd29252).stroke({ color: 0x5e3a16, width: 2 })
  for (const offset of [-10, 0, 10]) graphic.rect(center + offset - 1, center + 5, 2, 15).fill({ color: 0x7c4d22, alpha: 0.8 })
  graphic.arc(center, center + 1, 12, Math.PI, 0).stroke({ color: 0x8b5a2b, width: 3 })
}

function drawWrapper(graphic: Graphics, color: Color, cellSize: number): void {
  const center = cellSize / 2
  const fill = palette[color]
  graphic.roundRect(5, 5, cellSize - 10, cellSize - 10, 8).stroke({ color: fill, width: 6, alpha: 0.95 })
  graphic.roundRect(8, 8, cellSize - 16, cellSize - 16, 6).stroke({ color: 0xffffff, width: 1.5, alpha: 0.5 })
  graphic.circle(center, 9, 3.5).fill(fill)
  graphic.circle(center, cellSize - 9, 3.5).fill(fill)
}

function drawGummyRope(graphic: Graphics, layers: number, cellSize: number): void {
  const width = 4 + Math.min(layers, 3)
  graphic.roundRect(5, 5, cellSize - 10, cellSize - 10, 9).stroke({ color: 0x3fa34a, width, alpha: 0.95 })
  for (let x = 12; x <= cellSize - 12; x += 10) {
    graphic.circle(x, 7, 2).fill({ color: 0x9be88f, alpha: 0.9 })
    graphic.circle(x, cellSize - 7, 2).fill({ color: 0x9be88f, alpha: 0.9 })
  }
}

function drawHeavyLayered(graphic: Graphics, layers: number, cellSize: number): void {
  graphic.roundRect(4, 4, cellSize - 8, cellSize - 8, 6).stroke({ color: 0x8b90a6, width: 3 + Math.min(layers, 4) * 1.5, alpha: 0.95 })
  graphic.roundRect(9, 9, cellSize - 18, cellSize - 18, 5).stroke({ color: 0xb9bfd4, width: 2, alpha: 0.75 })
  for (let index = 0; index < Math.min(layers, 4); index++) {
    const inset = 12 + index * 4
    graphic.roundRect(inset, inset, cellSize - inset * 2, cellSize - inset * 2, 4).stroke({ color: 0x666b80, width: 1.5, alpha: 0.6 })
  }
}

function drawColorCluster(graphic: Graphics, color: Color, cellSize: number): void {
  const center = cellSize / 2
  const fill = palette[color]
  graphic.circle(center, center, 12).fill({ color: fill, alpha: 0.9 }).stroke({ color: 0xffffff, width: 2 })
  for (const [dx, dy] of [[-16, -16], [16, -16], [-16, 16], [16, 16]] as const) {
    graphic.circle(center + dx, center + dy, 4.5).fill({ color: fill, alpha: 0.85 }).stroke({ color: 0xffffff, width: 1, alpha: 0.6 })
  }
}

function drawNest(graphic: Graphics, strength: number, cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center, center, 21).stroke({ color: 0x8b5a2b, width: 4 + Math.min(strength, 5), alpha: 0.95 })
  graphic.circle(center, center, 14).stroke({ color: 0xa9713c, width: 3, alpha: 0.85 })
  for (let index = 0; index < 6; index++) {
    const angle = index * Math.PI / 3
    graphic.circle(center + Math.cos(angle) * 17.5, center + Math.sin(angle) * 17.5, 2.2).fill(0xd39a5a)
  }
}

function drawCakeBomb(graphic: Graphics, layers: number, cellSize: number): void {
  const center = cellSize / 2
  graphic.roundRect(11, 30, 42, 18, 5).fill(0xffc4d6).stroke({ color: 0xbf637f, width: 2 })
  graphic.roundRect(15, 22, 34, 12, 5).fill(0xffe1ec).stroke({ color: 0xbf637f, width: 2 })
  for (let index = 0; index < Math.min(layers, 4); index++) {
    graphic.rect(14, 30 + index * 3, 36, 2).fill({ color: 0xc96a86, alpha: 0.6 })
  }
  graphic.roundRect(center - 2, 10, 4, 14, 2).fill(0xfff3b0).stroke({ color: 0xd6b25a, width: 1 })
  graphic.ellipse(center, 8, 3.6, 5.4).fill(0xffb347).stroke({ color: 0xff6a3c, width: 1.2 })
}

function drawFallingIcing(graphic: Graphics, layers: number, cellSize: number): void {
  const center = cellSize / 2
  const capped = Math.min(layers, 5)
  graphic.roundRect(5, 5, cellSize - 10, cellSize - 10, 10)
    .fill({ color: 0x9fe8f5, alpha: 0.24 + capped * 0.06 })
    .stroke({ color: 0xd8fbff, width: 2.5, alpha: 0.85 })
  for (let index = 0; index < Math.min(capped, 3); index++) {
    const inset = 9 + index * 5
    graphic.roundRect(inset, inset, cellSize - inset * 2, cellSize - inset * 2, 7).stroke({ color: 0xffffff, width: 1.5, alpha: 0.45 })
  }
  graphic.poly([center - 12, center + 6, center - 4, center - 12, center + 4, center + 2, center + 12, center - 8, center + 12, center + 14, center - 12, center + 14])
    .fill({ color: 0xd8fbff, alpha: 0.35 })
}

function drawLicoriceSquare(graphic: Graphics, cellSize: number): void {
  graphic.roundRect(4, 4, cellSize - 8, cellSize - 8, 8).fill({ color: 0x241d2c, alpha: 0.78 }).stroke({ color: 0x5f4d73, width: 2 })
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      const x = 13 + column * 19
      const y = 13 + row * 19
      graphic.poly([x, y - 5, x + 5, y, x, y + 5, x - 5, y]).fill({ color: 0x453a52, alpha: 0.9 })
    }
  }
}

function drawLicoriceLock(graphic: Graphics, cellSize: number): void {
  const center = cellSize / 2
  graphic.roundRect(8, center - 11, cellSize - 16, 8, 4).fill({ color: 0x2d2633, alpha: 0.95 }).stroke({ color: 0x7a738c, width: 1.5 })
  graphic.roundRect(8, center + 3, cellSize - 16, 8, 4).fill({ color: 0x2d2633, alpha: 0.95 }).stroke({ color: 0x7a738c, width: 1.5 })
  graphic.arc(center, center, 7, Math.PI, 0).stroke({ color: 0x9a92b0, width: 3 })
  graphic.roundRect(center - 8, center - 1, 16, 12, 3).fill(0x3a3344).stroke({ color: 0x9a92b0, width: 1.5 })
  graphic.circle(center, center + 5, 2).fill(0xd7cff0)
}

function drawMarmalade(graphic: Graphics, layers: number, cellSize: number): void {
  const center = cellSize / 2
  graphic.roundRect(4, 4, cellSize - 8, cellSize - 8, 9)
    .fill({ color: 0xffb13b, alpha: Math.min(0.5, 0.16 + 0.08 * Math.min(layers, 4)) })
    .stroke({ color: 0xd97b16, width: 2.5, alpha: 0.9 })
  graphic.circle(center - 10, center - 8, 5).fill({ color: 0xffe08a, alpha: 0.45 })
  graphic.circle(center + 11, center + 4, 6).fill({ color: 0xffe08a, alpha: 0.4 })
  graphic.circle(center - 4, center + 13, 3.5).fill({ color: 0xffd067, alpha: 0.45 })
}

function drawFrog(graphic: Graphics, fed: number, stomach: number, cellSize: number): void {
  const center = cellSize / 2
  graphic.circle(center, center + 2, 20).fill(0x63c95a).stroke({ color: 0x2c6e2c, width: 2.5 })
  graphic.circle(center - 10, center - 12, 8).fill(0x8ee07c).stroke({ color: 0x2c6e2c, width: 2 })
  graphic.circle(center + 10, center - 12, 8).fill(0x8ee07c).stroke({ color: 0x2c6e2c, width: 2 })
  graphic.circle(center - 10, center - 12, 3.5).fill(0xffffff)
  graphic.circle(center + 10, center - 12, 3.5).fill(0xffffff)
  graphic.circle(center - 10, center - 12, 1.8).fill(0x1f3a1c)
  graphic.circle(center + 10, center - 12, 1.8).fill(0x1f3a1c)
  graphic.arc(center, center + 2, 9, 0.2, Math.PI - 0.2).stroke({ color: 0x2c6e2c, width: 2.5 })
  const total = Math.min(6, Math.max(1, stomach))
  for (let index = 0; index < total; index++) {
    const x = center + (index - (total - 1) / 2) * 8
    graphic.circle(x, cellSize - 11, 3)
      .fill({ color: index < fed ? 0xffe066 : 0x2c6e2c, alpha: index < fed ? 0.95 : 0.5 })
      .stroke({ color: 0xffffff, width: 1, alpha: 0.7 })
  }
}

function drawOwlEyes(graphic: Graphics, cellSize: number): void {
  const center = cellSize / 2
  const y = 14
  graphic.circle(center - 10, y, 8).fill({ color: 0x2c2438, alpha: 0.55 }).stroke({ color: 0xf2e6c8, width: 2 })
  graphic.circle(center + 10, y, 8).fill({ color: 0x2c2438, alpha: 0.55 }).stroke({ color: 0xf2e6c8, width: 2 })
  graphic.circle(center - 10, y, 3.5).fill(0xffd65a)
  graphic.circle(center + 10, y, 3.5).fill(0xffd65a)
  graphic.circle(center - 10, y, 1.8).fill(0x1c1624)
  graphic.circle(center + 10, y, 1.8).fill(0x1c1624)
  graphic.poly([center, y + 4, center - 4, y + 11, center + 4, y + 11]).fill(0xffb347)
}

function drawIngredientCollector(graphic: Graphics, cellSize: number): void {
  const center = cellSize / 2
  graphic.roundRect(12, cellSize - 18, cellSize - 24, 8, 3).fill(0x5aa8e8).stroke({ color: 0xd6efff, width: 2 })
  graphic.poly([center - 11, cellSize - 28, center, cellSize - 18, center + 11, cellSize - 28, center + 11, cellSize - 23, center, cellSize - 13, center - 11, cellSize - 23])
    .fill({ color: 0x8fd0ff, alpha: 0.9 })
    .stroke({ color: 0xffffff, width: 1, alpha: 0.7 })
}

function drawFeatureUnder(graphic: Graphics, feature: CellFeatureOverlay, cellSize: number): void {
  const center = cellSize / 2
  if (feature.moonstruck) {
    graphic.roundRect(2, 2, cellSize - 4, cellSize - 4, 10).fill({ color: 0x7b4bd6, alpha: 0.28 }).stroke({ color: 0xb894ff, width: 2, alpha: 0.55 })
  }
  if (feature.rainbowRapids > 0) {
    const normalized = ((feature.rainbowColorIndex % paletteKeys.length) + paletteKeys.length) % paletteKeys.length
    const color = palette[paletteKeys[normalized] ?? 'blue']
    const cleared = feature.rainbowRapids === 2
    graphic.roundRect(4, 4, cellSize - 8, cellSize - 8, 10)
      .fill({ color, alpha: cleared ? 0.5 : 0.26 })
      .stroke({ color: cleared ? 0xffffff : color, width: cleared ? 3 : 2, alpha: cleared ? 0.85 : 0.5 })
    if (cleared) graphic.circle(center, center, 6).fill({ color: 0xffffff, alpha: 0.5 })
  }
  if (feature.cobraPath) {
    graphic.roundRect(6, 6, cellSize - 12, cellSize - 12, 10).fill({ color: 0x4fc45a, alpha: 0.2 }).stroke({ color: 0x7be07f, width: 2, alpha: 0.45 })
  }
}

function drawFeatureOver(graphic: Graphics, feature: CellFeatureOverlay, cellSize: number): void {
  if (feature.marmaladeLayers > 0) drawMarmalade(graphic, feature.marmaladeLayers, cellSize)
  if (feature.fallingIcingLayers > 0) drawFallingIcing(graphic, feature.fallingIcingLayers, cellSize)
  if (feature.wrapperColor) drawWrapper(graphic, feature.wrapperColor, cellSize)
  if (feature.gummyRopeLayers > 0) drawGummyRope(graphic, feature.gummyRopeLayers, cellSize)
  if (feature.heavyLayeredLayers > 0) drawHeavyLayered(graphic, feature.heavyLayeredLayers, cellSize)
  if (feature.nestStrength > 0) drawNest(graphic, feature.nestStrength, cellSize)
  if (feature.colorClusterColor) drawColorCluster(graphic, feature.colorClusterColor, cellSize)
  if (feature.licoriceSquare) drawLicoriceSquare(graphic, cellSize)
  if (feature.cakeBombLayers > 0) drawCakeBomb(graphic, feature.cakeBombLayers, cellSize)
  if (feature.sugarChestLayers > 0) drawSugarChest(graphic, feature.sugarChestLayers, cellSize)
  if (feature.mixer) drawMagicMixer(graphic, feature.mixerElements, cellSize)
  if (feature.frog) drawFrog(graphic, feature.frogFed, feature.frogStomach, cellSize)
  if (feature.cobraBasket) drawCobraBasket(graphic, cellSize)
  if (feature.cobraSnake) drawCobraSnake(graphic, cellSize)
  if (feature.skull) drawSkull(graphic, cellSize)
  if (feature.cannon) drawCannon(graphic, feature.cannonAmmo, cellSize)
  if (feature.gateDirection !== null) drawGateArrow(graphic, feature.gateDirection, cellSize)
  if (feature.portalIndex >= 0) drawPortalRing(graphic, feature.portalIndex, cellSize)
  if (feature.owlMode) drawOwlEyes(graphic, cellSize)
  if (feature.licoriceLock) drawLicoriceLock(graphic, cellSize)
  if (feature.orderLockItem > 0) drawOrderLock(graphic, feature.orderLockItem, cellSize)
  if (feature.ingredientCollector) drawIngredientCollector(graphic, cellSize)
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
  readonly feature: CellFeatureOverlay
  readonly featureKey: string
}

export const EMPTY_CELL_LAYERS: CellLayerState = {
  playable: false,
  marker: 'none',
  jelly: 0,
  chocolate: false,
  frosting: 0,
  turtle: false,
  overlay: 0,
  selected: false,
  targeted: false,
  targetColor: null,
  feature: EMPTY_CELL_FEATURE,
  featureKey: '',
}

export class CellLayerArt {
  readonly under = new Container()
  readonly over = new Container()
  private readonly tileFallback = new Graphics()
  private readonly layerFallback = new Graphics()
  private readonly featureUnder = new Graphics()
  private readonly featureOver = new Graphics()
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
    this.featureUnder.visible = false
    this.featureOver.visible = false
    this.overFallback.visible = false
    this.selectionRing.visible = false
    this.targetRing.visible = false
    this.hintRing.visible = false
    this.hintRing.position.set(center, center)
    this.hintRing.circle(0, 0, this.cellSize * 0.43).fill({ color: 0xffe98a, alpha: 0.14 }).stroke({ color: 0xfff8d1, width: 4, alpha: 0.95 })
    this.hintRing.circle(0, 0, this.cellSize * 0.34).stroke({ color: 0xffdd66, width: 2, alpha: 0.55 })
    this.under.addChild(this.tileFallback, this.tileSprite, this.markerSprite, this.jellySprite, this.featureUnder, this.layerFallback, this.hintRing, this.targetRing, this.selectionRing)
    this.over.addChild(this.featureOver, this.overFallback)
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
    const key = `${layers.playable}:${layers.marker}:${layers.jelly}:${layers.chocolate}:${layers.frosting}:${layers.turtle}:${layers.overlay}:${layers.selected}:${layers.targeted}:${layers.targetColor ?? ''}:${layers.featureKey}`
    if (key === this.layersKey && state === this.artState) return
    this.layersKey = key
    this.artState = state
    this.tileFallback.clear()
    this.layerFallback.clear()
    this.featureUnder.clear()
    this.featureOver.clear()
    this.selectionRing.clear()
    this.targetRing.clear()
    this.tileFallback.visible = false
    this.layerFallback.visible = false
    this.featureUnder.visible = false
    this.featureOver.visible = false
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
    if (layers.featureKey) {
      this.featureUnder.visible = true
      this.featureOver.visible = true
      drawFeatureUnder(this.featureUnder, layers.feature, this.cellSize)
      drawFeatureOver(this.featureOver, layers.feature, this.cellSize)
    }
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
