import { ImageSource, Texture } from 'pixi.js'

import { IMAGE_ASSETS, type ImageId, imageUrl, imageVariant, setResolvedImageUrl } from './manifest'
import { type ArtTier, getArtTier } from './resolution'

export type ArtState = {
  readonly status: 'idle' | 'loading' | 'ready' | 'partial' | 'failed'
  readonly tier: ArtTier
  readonly textures: ReadonlyMap<ImageId, Texture>
  readonly failed: readonly ImageId[]
  readonly total: number
  readonly loaded: number
}

const imageIds = Object.keys(IMAGE_ASSETS) as ImageId[]
let state: ArtState = {
  status: 'idle',
  tier: getArtTier(),
  textures: new Map(),
  failed: [],
  total: imageIds.length,
  loaded: 0,
}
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

async function loadImageElement(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.decoding = 'async'
  image.src = url
  // Decoding before the game mounts guarantees the browser can paint <img> usage
  // synchronously and that Pixi uploads an already-decoded bitmap.
  if (typeof image.decode === 'function') {
    await image.decode()
    return image
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => { resolve(image) }
    image.onerror = () => { reject(new Error(`Failed to load ${url}`)) }
  })
}

function candidateUrls(id: ImageId, tier: ArtTier): readonly string[] {
  if (tier === 'standard' && imageVariant(id, 'standard').file !== IMAGE_ASSETS[id].file) {
    return [imageUrl(id, 'standard'), imageUrl(id, 'full')]
  }
  return [imageUrl(id, 'full')]
}

async function loadTexture(id: ImageId, tier: ArtTier): Promise<readonly [ImageId, Texture | null]> {
  for (const url of candidateUrls(id, tier)) {
    try {
      const image = await loadImageElement(url)
      const texture = new Texture({ source: new ImageSource({ resource: image }) })
      setResolvedImageUrl(id, url)
      return [id, texture] as const
    } catch {
      // Try the next tier candidate before reporting the asset as failed.
    }
  }
  setResolvedImageUrl(id, null)
  return [id, null] as const
}

function runPreload(ids: readonly ImageId[], existing: ReadonlyMap<ImageId, Texture>): Promise<ArtState> {
  const tier = getArtTier()
  const textures = new Map<ImageId, Texture>(existing)
  let completed = existing.size
  publish({ status: 'loading', tier, textures, failed: [], total: imageIds.length, loaded: completed })
  loading = Promise.all(ids.map(async id => {
    const result = await loadTexture(id, tier)
    completed += 1
    publish({ status: 'loading', tier, textures, failed: [], total: imageIds.length, loaded: completed })
    return result
  })).then(results => {
    const failed: ImageId[] = []
    for (const [id, texture] of results) {
      if (texture) textures.set(id, texture)
      else failed.push(id)
    }
    const status: ArtState['status'] = failed.length === 0 ? 'ready' : textures.size === 0 ? 'failed' : 'partial'
    publish({ status, tier, textures, failed, total: imageIds.length, loaded: textures.size })
    loading = null
    return state
  })
  return loading
}

/**
 * Loads and decodes every artwork asset once. Subsequent calls reuse the settled
 * state until `retryFailedArt()` is invoked, so remounting a screen never leaves the
 * ready state (and never exposes procedural fallbacks).
 */
export function preloadArt(): Promise<ArtState> {
  if (loading) return loading
  if (state.status !== 'idle') return Promise.resolve(state)
  return runPreload(imageIds, state.textures)
}

/** Retries only the assets that failed in the previous attempt, keeping loaded textures. */
export function retryFailedArt(): Promise<ArtState> {
  if (loading) return loading
  if (state.status === 'ready' || state.status === 'idle') return Promise.resolve(state)
  if (state.failed.length === 0) return preloadArt()
  return runPreload(state.failed, state.textures)
}
