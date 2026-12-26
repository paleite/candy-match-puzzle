/**
 * Resolution-aware artwork delivery contract.
 *
 * Artwork is published in two tiers under `public/assets/images/`:
 *
 * - `standard`: half-size derivatives packed in `images/standard/`. They target up to
 *   2x device pixels per CSS pixel for the board/UI scales defined by the manifest
 *   (for example 128px for 56-64px board sprites and 32px for the 20px sound icons),
 *   so they stay crisp on displays with `devicePixelRatio <= 2` while halving bytes
 *   and texture memory.
 * - `full`: the original 256px/512px masters, used on high-density displays
 *   (`devicePixelRatio > 2`). Assets that are displayed larger than their standard
 *   derivative (board background, victory panel background, victory/failure art and
 *   the fish sprite) only exist in the full tier and always resolve to the original.
 *
 * The tier is selected once per page load from `window.devicePixelRatio` and cached,
 * so the preload gate, DOM `<img>` sources, and Pixi textures all reference the exact
 * same URLs. A change in device pixel ratio requires a page reload.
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
