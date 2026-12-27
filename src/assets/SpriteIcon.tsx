import type { CSSProperties } from 'react'

import { getArtState } from './art-loader'
import { type ImageId, imageUrl, spriteAtlasUrl,type StandaloneImageId } from './manifest'
import { SPRITE_ATLAS,type SpriteRect } from './sprite-atlas'

type SpriteIconProps = Readonly<{ id: ImageId; className?: string; style?: CSSProperties }>

/**
 * Decorative CSS sprite rendered from the active atlas. The preload gate ensures the
 * atlas URL and frame metadata are ready before any screen containing this mounts.
 */
export function SpriteIcon({ id, className, style }: SpriteIconProps) {
  const state = getArtState()
  const atlas = SPRITE_ATLAS[state.tier]
  const frame = (atlas.frames as Readonly<Record<string, SpriteRect | undefined>>)[id]
  const classes = className ? `sprite ${className}` : 'sprite'
  if (!frame) {
    const url = imageUrl(id as StandaloneImageId)
    return <span
      className={classes}
      style={{ backgroundImage: `url("${url}")`, backgroundSize: 'contain', backgroundPosition: 'center', ...style }}
      aria-hidden="true"
    />
  }
  const atlasUrl = state.atlasUrl ?? spriteAtlasUrl(state.tier, 'webp')
  const x = atlas.width === frame.width ? 0 : (frame.x / (atlas.width - frame.width)) * 100
  const y = atlas.height === frame.height ? 0 : (frame.y / (atlas.height - frame.height)) * 100
  return <span
    className={classes}
    style={{
      backgroundImage: `url("${atlasUrl}")`,
      backgroundSize: `${(atlas.width / frame.width) * 100}% ${(atlas.height / frame.height) * 100}%`,
      backgroundPosition: `${x}% ${y}%`,
      ...style,
    }}
    aria-hidden="true"
  />
}
