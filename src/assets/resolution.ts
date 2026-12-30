/**
 * Resolution-aware artwork delivery contract.
 *
 * Artwork is published as WebP sprite atlases with PNG fallbacks under
 * `public/assets/sprites/`:
 *
 * - `standard`: half-size frames in `standard.webp` (fallback `standard.png`). They
 *   target up to 2x device pixels per CSS pixel for the board/UI scales defined by
 *   the manifest (for example 128px for 56-64px board sprites and 32px for the 20px
 *   sound icons), so they stay crisp on displays with `devicePixelRatio <= 2` while
 *   halving bytes and texture memory.
 * - `full`: the original 256px/512px frames in `full.webp` (fallback `full.png`),
 *   used on high-density displays (`devicePixelRatio > 2`). Assets displayed larger
 *   than half size (board background, victory panel background, victory/failure art,
 *   the large victory stars and the fish sprite) keep their full source dimensions
 *   in both tiers.
 *
 * The tier is selected once per page load from `window.devicePixelRatio` and cached,
 * so the preload gate, CSS sprite backgrounds, and Pixi texture frames all reference
 * the exact same decoded atlas. A change in device pixel ratio requires a page reload.
 */
export type ArtTier = 'standard' | 'full'

/** Highest device pixel ratio for which the `standard` derivatives provide >= 2x source pixels. */
export const STANDARD_MAX_DEVICE_PIXEL_RATIO = 2

export function selectArtTier(devicePixelRatio: number): ArtTier {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio > STANDARD_MAX_DEVICE_PIXEL_RATIO ? 'full' : 'standard'
}

let resolvedTier: ArtTier | null = null

export function getArtTier(): ArtTier {
  resolvedTier ??= selectArtTier(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
  return resolvedTier
}
