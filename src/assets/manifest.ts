import { type ArtTier, getArtTier } from './resolution'

export type ImageAssetSpec = {
  readonly file: string
  readonly width: number
  readonly height: number
  readonly purpose: string
}

export const IMAGE_ASSETS = {
  'candy-red-normal': { file: 'images/candy-red-normal.png', width: 256, height: 256, purpose: 'Red candy base' },
  'candy-orange-normal': { file: 'images/candy-orange-normal.png', width: 256, height: 256, purpose: 'Orange candy base' },
  'candy-yellow-normal': { file: 'images/candy-yellow-normal.png', width: 256, height: 256, purpose: 'Yellow candy base' },
  'candy-green-normal': { file: 'images/candy-green-normal.png', width: 256, height: 256, purpose: 'Green candy base' },
  'candy-blue-normal': { file: 'images/candy-blue-normal.png', width: 256, height: 256, purpose: 'Blue candy base' },
  'candy-purple-normal': { file: 'images/candy-purple-normal.png', width: 256, height: 256, purpose: 'Purple candy base' },
  'candy-red-horizontal': { file: 'images/candy-red-horizontal.png', width: 256, height: 256, purpose: 'Red horizontal striped candy' },
  'candy-orange-horizontal': { file: 'images/candy-orange-horizontal.png', width: 256, height: 256, purpose: 'Orange horizontal striped candy' },
  'candy-yellow-horizontal': { file: 'images/candy-yellow-horizontal.png', width: 256, height: 256, purpose: 'Yellow horizontal striped candy' },
  'candy-green-horizontal': { file: 'images/candy-green-horizontal.png', width: 256, height: 256, purpose: 'Green horizontal striped candy' },
  'candy-blue-horizontal': { file: 'images/candy-blue-horizontal.png', width: 256, height: 256, purpose: 'Blue horizontal striped candy' },
  'candy-purple-horizontal': { file: 'images/candy-purple-horizontal.png', width: 256, height: 256, purpose: 'Purple horizontal striped candy' },
  'candy-red-vertical': { file: 'images/candy-red-vertical.png', width: 256, height: 256, purpose: 'Red vertical striped candy' },
  'candy-orange-vertical': { file: 'images/candy-orange-vertical.png', width: 256, height: 256, purpose: 'Orange vertical striped candy' },
  'candy-yellow-vertical': { file: 'images/candy-yellow-vertical.png', width: 256, height: 256, purpose: 'Yellow vertical striped candy' },
  'candy-green-vertical': { file: 'images/candy-green-vertical.png', width: 256, height: 256, purpose: 'Green vertical striped candy' },
  'candy-blue-vertical': { file: 'images/candy-blue-vertical.png', width: 256, height: 256, purpose: 'Blue vertical striped candy' },
  'candy-purple-vertical': { file: 'images/candy-purple-vertical.png', width: 256, height: 256, purpose: 'Purple vertical striped candy' },
  'candy-red-wrapped': { file: 'images/candy-red-wrapped.png', width: 256, height: 256, purpose: 'Red wrapped candy' },
  'candy-orange-wrapped': { file: 'images/candy-orange-wrapped.png', width: 256, height: 256, purpose: 'Orange wrapped candy' },
  'candy-yellow-wrapped': { file: 'images/candy-yellow-wrapped.png', width: 256, height: 256, purpose: 'Yellow wrapped candy' },
  'candy-green-wrapped': { file: 'images/candy-green-wrapped.png', width: 256, height: 256, purpose: 'Green wrapped candy' },
  'candy-blue-wrapped': { file: 'images/candy-blue-wrapped.png', width: 256, height: 256, purpose: 'Blue wrapped candy' },
  'candy-purple-wrapped': { file: 'images/candy-purple-wrapped.png', width: 256, height: 256, purpose: 'Purple wrapped candy' },
  'candy-red-fish': { file: 'images/candy-red-fish.png', width: 256, height: 256, purpose: 'Red fish special' },
  'candy-orange-fish': { file: 'images/candy-orange-fish.png', width: 256, height: 256, purpose: 'Orange fish special' },
  'candy-yellow-fish': { file: 'images/candy-yellow-fish.png', width: 256, height: 256, purpose: 'Yellow fish special' },
  'candy-green-fish': { file: 'images/candy-green-fish.png', width: 256, height: 256, purpose: 'Green fish special' },
  'candy-blue-fish': { file: 'images/candy-blue-fish.png', width: 256, height: 256, purpose: 'Blue fish special' },
  'candy-purple-fish': { file: 'images/candy-purple-fish.png', width: 256, height: 256, purpose: 'Purple fish special' },
  'candy-color-bomb': { file: 'images/candy-color-bomb.png', width: 256, height: 256, purpose: 'Color bomb special' },
  'blocker-frosting-1': { file: 'images/blocker-frosting-1.png', width: 256, height: 256, purpose: 'Frosting blocker layer 1' },
  'blocker-frosting-2': { file: 'images/blocker-frosting-2.png', width: 256, height: 256, purpose: 'Frosting blocker layer 2' },
  'blocker-frosting-3': { file: 'images/blocker-frosting-3.png', width: 256, height: 256, purpose: 'Frosting blocker layer 3' },
  'blocker-frosting-4': { file: 'images/blocker-frosting-4.png', width: 256, height: 256, purpose: 'Frosting blocker layer 4' },
  'blocker-frosting-5': { file: 'images/blocker-frosting-5.png', width: 256, height: 256, purpose: 'Frosting blocker layer 5' },
  'blocker-turtle-1': { file: 'images/blocker-turtle-1.png', width: 256, height: 256, purpose: 'Cracked turtle-shell blocker' },
  'blocker-turtle-2': { file: 'images/blocker-turtle-2.png', width: 256, height: 256, purpose: 'Intact turtle-shell blocker' },
  'underlay-jelly-1': { file: 'images/underlay-jelly-1.png', width: 256, height: 256, purpose: 'Single jelly underlay' },
  'underlay-jelly-2': { file: 'images/underlay-jelly-2.png', width: 256, height: 256, purpose: 'Double jelly underlay' },
  'blocker-chocolate': { file: 'images/blocker-chocolate.png', width: 256, height: 256, purpose: 'Chocolate blocker tile' },
  'blocker-licorice': { file: 'images/blocker-licorice.png', width: 256, height: 256, purpose: 'Licorice swirl overlay' },
  'overlay-lock-1': { file: 'images/overlay-lock-1.png', width: 256, height: 256, purpose: 'Single protective lock overlay' },
  'overlay-lock-2': { file: 'images/overlay-lock-2.png', width: 256, height: 256, purpose: 'Double protective lock overlay' },
  'board-tile': { file: 'images/board-tile.png', width: 256, height: 256, purpose: 'Board cell tile' },
  'board-selection': { file: 'images/board-selection.png', width: 256, height: 256, purpose: 'Selected cell highlight' },
  'board-dispenser': { file: 'images/board-dispenser.png', width: 256, height: 256, purpose: 'Dispenser cell marker' },
  'board-portal-entrance': { file: 'images/board-portal-entrance.png', width: 256, height: 256, purpose: 'Portal entrance marker' },
  'board-portal-exit': { file: 'images/board-portal-exit.png', width: 256, height: 256, purpose: 'Portal exit marker' },
  'booster-hammer': { file: 'images/booster-hammer.png', width: 256, height: 256, purpose: 'Hammer booster icon' },
  'booster-free-switch': { file: 'images/booster-free-switch.png', width: 256, height: 256, purpose: 'Free switch booster icon' },
  'booster-stripe-brush': { file: 'images/booster-stripe-brush.png', width: 256, height: 256, purpose: 'Stripe brush booster icon' },
  'booster-extra-moves': { file: 'images/booster-extra-moves.png', width: 256, height: 256, purpose: 'Extra moves booster icon' },
  'booster-start-color-bomb': { file: 'images/booster-start-color-bomb.png', width: 256, height: 256, purpose: 'Starting color bomb booster icon' },
  'booster-start-striped-wrapped': { file: 'images/booster-start-striped-wrapped.png', width: 256, height: 256, purpose: 'Starting striped and wrapped booster icon' },
  'effect-sparkle': { file: 'images/effect-sparkle.png', width: 256, height: 256, purpose: 'Sparkle effect particle' },
  'effect-fragment': { file: 'images/effect-fragment.png', width: 256, height: 256, purpose: 'Candy fragment effect particle' },
  'effect-beam': { file: 'images/effect-beam.png', width: 256, height: 256, purpose: 'Directional beam effect' },
  'effect-shockwave': { file: 'images/effect-shockwave.png', width: 256, height: 256, purpose: 'Radial shockwave effect' },
  'effect-electric-arc': { file: 'images/effect-electric-arc.png', width: 256, height: 256, purpose: 'Electric arc effect' },
  'effect-fish-trail': { file: 'images/effect-fish-trail.png', width: 256, height: 256, purpose: 'Fish travel trail effect' },
  'special-fish': { file: 'images/special-fish.png', width: 128, height: 128, purpose: 'Swimming fish special sprite' },
  'effect-armed-glow': { file: 'images/effect-armed-glow.png', width: 256, height: 256, purpose: 'Armed wrapped candy glow' },
  'ui-star-filled': { file: 'images/ui-star-filled.png', width: 256, height: 256, purpose: 'Filled score star' },
  'ui-star-empty': { file: 'images/ui-star-empty.png', width: 256, height: 256, purpose: 'Empty score star' },
  'ui-level-locked': { file: 'images/ui-level-locked.png', width: 256, height: 256, purpose: 'Locked level marker' },
  'ui-level-available': { file: 'images/ui-level-available.png', width: 256, height: 256, purpose: 'Available level marker' },
  'ui-level-completed': { file: 'images/ui-level-completed.png', width: 256, height: 256, purpose: 'Completed level marker' },
  'ui-victory': { file: 'images/ui-victory.png', width: 256, height: 256, purpose: 'Victory illustration' },
  'ui-failure': { file: 'images/ui-failure.png', width: 256, height: 256, purpose: 'Failure illustration' },
  'board-background': { file: 'images/board-background.png', width: 512, height: 512, purpose: 'Board surface backing' },
  'ui-panel': { file: 'images/ui-panel.png', width: 512, height: 512, purpose: 'Victory panel background' },
  'ui-sound-on': { file: 'images/ui-sound-on.png', width: 64, height: 64, purpose: 'Sound enabled icon' },
  'ui-sound-off': { file: 'images/ui-sound-off.png', width: 64, height: 64, purpose: 'Sound muted icon' },
} as const satisfies Record<string, ImageAssetSpec>

export type ImageId = keyof typeof IMAGE_ASSETS

/**
 * Artwork that is displayed larger than a half-size derivative could serve at 2x CSS
 * pixels, so it has no `images/standard/` file and always loads from the full master.
 * Every other manifest entry expects a half-size derivative under
 * `public/assets/images/standard/<name>`; if that file is missing or fails, the
 * preload gate falls back to the full master for that asset and pins its URL.
 */
const FULL_TIER_ONLY: Readonly<Partial<Record<ImageId, true>>> = {
  'board-background': true,
  'ui-panel': true,
  'ui-victory': true,
  'ui-failure': true,
  'special-fish': true,
}

/** File and intrinsic size for an image in the selected resolution tier. */
export function imageVariant(id: ImageId, tier: ArtTier = getArtTier()): ImageAssetSpec {
  const spec = IMAGE_ASSETS[id]
  if (tier === 'full' || FULL_TIER_ONLY[id] === true) return spec
  const name = spec.file.startsWith('images/') ? spec.file.slice('images/'.length) : spec.file
  return { ...spec, file: `images/standard/${name}`, width: spec.width / 2, height: spec.height / 2 }
}

export type AudioCategory = 'music' | 'ambient' | 'effects' | 'ui'

export type AudioAssetSpec = {
  readonly file: string
  readonly category: AudioCategory
  readonly loop: boolean
  readonly durationSeconds: number
  readonly purpose: string
}

export const AUDIO_ASSETS = {
  'music-gameplay': { file: 'audio/music-gameplay.mp3', category: 'music', loop: true, durationSeconds: 75, purpose: 'Gameplay music loop' },
  'ambient-loop': { file: 'audio/ambient-loop.mp3', category: 'ambient', loop: true, durationSeconds: 12, purpose: 'Ambient background pad loop' },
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
export type AmbientId = { [K in SoundId]: (typeof AUDIO_ASSETS)[K]['category'] extends 'ambient' ? K : never }[SoundId]
export type EffectId = Exclude<SoundId, MusicId | AmbientId>

export function assetUrl(file: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
  return `${base}assets/${file}`
}

const resolvedUrls = new Map<ImageId, string>()

/**
 * Records the URL the preload gate actually decoded for an asset, so DOM `<img>`
 * sources match the loaded/decoded resource (including full-tier fallbacks when a
 * standard derivative was unavailable). Pass `null` to clear the pin.
 */
export function setResolvedImageUrl(id: ImageId, url: string | null): void {
  if (url === null) resolvedUrls.delete(id)
  else resolvedUrls.set(id, url)
}

export function imageUrl(id: ImageId, tier?: ArtTier): string {
  if (tier === undefined) return resolvedUrls.get(id) ?? assetUrl(imageVariant(id, getArtTier()).file)
  return assetUrl(imageVariant(id, tier).file)
}

export function audioUrl(id: SoundId): string {
  return assetUrl(AUDIO_ASSETS[id].file)
}
