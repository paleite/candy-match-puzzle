export type ImageAssetSpec = {
  readonly file: string
  readonly width: number
  readonly height: number
  readonly purpose: string
}

export const IMAGE_ASSETS = {
  'candy-red': { file: 'images/candy-red.png', width: 128, height: 128, purpose: 'Red candy base' },
  'candy-blue': { file: 'images/candy-blue.png', width: 128, height: 128, purpose: 'Blue candy base' },
  'candy-green': { file: 'images/candy-green.png', width: 128, height: 128, purpose: 'Green candy base' },
  'candy-yellow': { file: 'images/candy-yellow.png', width: 128, height: 128, purpose: 'Yellow candy base' },
  'candy-purple': { file: 'images/candy-purple.png', width: 128, height: 128, purpose: 'Purple candy base' },
  'candy-orange': { file: 'images/candy-orange.png', width: 128, height: 128, purpose: 'Orange candy base' },
  'candy-licorice': { file: 'images/candy-licorice.png', width: 128, height: 128, purpose: 'Licorice-covered candy base' },
  'special-horizontal': { file: 'images/special-horizontal.png', width: 128, height: 128, purpose: 'Horizontal stripe overlay' },
  'special-vertical': { file: 'images/special-vertical.png', width: 128, height: 128, purpose: 'Vertical stripe overlay' },
  'special-wrapped': { file: 'images/special-wrapped.png', width: 128, height: 128, purpose: 'Wrapped special overlay' },
  'special-bomb': { file: 'images/special-bomb.png', width: 128, height: 128, purpose: 'Bomb special overlay' },
  'special-fish': { file: 'images/special-fish.png', width: 128, height: 128, purpose: 'Fish special overlay' },
  'armed-marker': { file: 'images/armed-marker.png', width: 128, height: 128, purpose: 'Armed wrapped marker' },
  'layer-jelly': { file: 'images/layer-jelly.png', width: 128, height: 128, purpose: 'Jelly layer tile' },
  'layer-chocolate': { file: 'images/layer-chocolate.png', width: 128, height: 128, purpose: 'Chocolate blocker tile' },
  'layer-frosting': { file: 'images/layer-frosting.png', width: 128, height: 128, purpose: 'Frosting layer tile' },
  'layer-overlay': { file: 'images/layer-overlay.png', width: 128, height: 128, purpose: 'Protective overlay tile' },
  'layer-selection': { file: 'images/layer-selection.png', width: 128, height: 128, purpose: 'Selection highlight tile' },
  'board-background': { file: 'images/board-background.png', width: 512, height: 512, purpose: 'Board surface art' },
  'ui-panel': { file: 'images/ui-panel.png', width: 512, height: 512, purpose: 'Victory panel background' },
  'ui-sound-on': { file: 'images/ui-sound-on.png', width: 64, height: 64, purpose: 'Sound enabled icon' },
  'ui-sound-off': { file: 'images/ui-sound-off.png', width: 64, height: 64, purpose: 'Sound muted icon' },
} as const satisfies Record<string, ImageAssetSpec>

export type ImageId = keyof typeof IMAGE_ASSETS

export type AudioCategory = 'music' | 'effects' | 'ui'

export type AudioAssetSpec = {
  readonly file: string
  readonly category: AudioCategory
  readonly loop: boolean
  readonly durationSeconds: number
  readonly purpose: string
}

export const AUDIO_ASSETS = {
  'music-gameplay': { file: 'audio/music-gameplay.mp3', category: 'music', loop: true, durationSeconds: 75, purpose: 'Gameplay music loop' },
  'sfx-swap': { file: 'audio/sfx-swap.mp3', category: 'effects', loop: false, durationSeconds: 0.15, purpose: 'Accepted swap' },
  'sfx-invalid-swap': { file: 'audio/sfx-invalid-swap.mp3', category: 'effects', loop: false, durationSeconds: 0.2, purpose: 'Rejected swap' },
  'sfx-match': { file: 'audio/sfx-match.mp3', category: 'effects', loop: false, durationSeconds: 0.3, purpose: 'Damage or match resolution' },
  'sfx-special-stripe': { file: 'audio/sfx-special-stripe.mp3', category: 'effects', loop: false, durationSeconds: 0.35, purpose: 'Stripe special activation' },
  'sfx-special-wrapped': { file: 'audio/sfx-special-wrapped.mp3', category: 'effects', loop: false, durationSeconds: 0.4, purpose: 'Wrapped special activation' },
  'sfx-special-bomb': { file: 'audio/sfx-special-bomb.mp3', category: 'effects', loop: false, durationSeconds: 0.7, purpose: 'Bomb special activation' },
  'sfx-special-fish': { file: 'audio/sfx-special-fish.mp3', category: 'effects', loop: false, durationSeconds: 0.45, purpose: 'Fish special activation' },
  'sfx-win': { file: 'audio/sfx-win.mp3', category: 'effects', loop: false, durationSeconds: 1.5, purpose: 'Attempt won' },
  'sfx-lose': { file: 'audio/sfx-lose.mp3', category: 'effects', loop: false, durationSeconds: 1.2, purpose: 'Attempt lost or failed' },
  'sfx-ui-click': { file: 'audio/sfx-ui-click.mp3', category: 'ui', loop: false, durationSeconds: 0.08, purpose: 'UI control activation' },
} as const satisfies Record<string, AudioAssetSpec>

export type SoundId = keyof typeof AUDIO_ASSETS
export type MusicId = { [K in SoundId]: (typeof AUDIO_ASSETS)[K]['category'] extends 'music' ? K : never }[SoundId]
export type EffectId = Exclude<SoundId, MusicId>

export function assetUrl(file: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
  return `${base}assets/${file}`
}

export function imageUrl(id: ImageId): string {
  return assetUrl(IMAGE_ASSETS[id].file)
}

export function audioUrl(id: SoundId): string {
  return assetUrl(AUDIO_ASSETS[id].file)
}
