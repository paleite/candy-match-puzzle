import { Assets, type Texture } from 'pixi.js'

import { IMAGE_ASSETS, type ImageId, imageUrl } from './manifest'

export type ArtState = {
  readonly status: 'idle' | 'loading' | 'ready' | 'partial' | 'failed'
  readonly textures: ReadonlyMap<ImageId, Texture>
  readonly failed: readonly ImageId[]
}

const imageIds = Object.keys(IMAGE_ASSETS) as ImageId[]
let state: ArtState = { status: 'idle', textures: new Map(), failed: [] }
const listeners = new Set<() => void>()
let loading: Promise<ArtState> | null = null

export function getArtState(): ArtState {
  return state
}

export function subscribeArt(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function publish(next: ArtState): void {
  state = next
  for (const listener of listeners) listener()
}

export function preloadArt(): Promise<ArtState> {
  if (loading) return loading
  publish({ ...state, status: 'loading' })
  loading = Promise.all(imageIds.map(async id => {
    try {
      const texture = await Assets.load<Texture>(imageUrl(id))
      return [id, texture] as const
    } catch {
      return [id, null] as const
    }
  })).then(results => {
    const textures = new Map<ImageId, Texture>()
    const failed: ImageId[] = []
    for (const [id, texture] of results) {
      if (texture) textures.set(id, texture)
      else failed.push(id)
    }
    const status: ArtState['status'] = failed.length === 0 ? 'ready' : textures.size === 0 ? 'failed' : 'partial'
    publish({ status, textures, failed })
    loading = null
    return state
  })
  return loading
}
