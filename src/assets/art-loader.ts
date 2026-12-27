import { ImageSource, Rectangle, Texture } from 'pixi.js'

import {
  IMAGE_ASSETS,
  type ImageId,
  setResolvedImageUrl,
  spriteAtlasUrl,
  type StandaloneImageId,
  standaloneImageUrls,
} from './manifest'
import { type ArtTier, getArtTier } from './resolution'
import { SPRITE_ATLAS, STANDALONE_IMAGES } from './sprite-atlas'

export type ArtState = {
  readonly status: 'idle' | 'loading' | 'ready' | 'partial' | 'failed'
  readonly tier: ArtTier
  readonly textures: ReadonlyMap<ImageId, Texture>
  readonly failed: readonly ImageId[]
  readonly total: number
  readonly loaded: number
  readonly atlasUrl: string | null
}

const imageIds = Object.keys(IMAGE_ASSETS) as ImageId[]
const standaloneIds = new Set<ImageId>(Object.keys(STANDALONE_IMAGES) as ImageId[])
let state: ArtState = {
  status: 'idle',
  tier: getArtTier(),
  textures: new Map(),
  failed: [],
  total: imageIds.length,
  loaded: 0,
  atlasUrl: null,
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

function isStandalone(id: ImageId): id is StandaloneImageId {
  return standaloneIds.has(id)
}

async function loadImageElement(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.decoding = 'async'
  image.src = url
  // Decoding before the game mounts guarantees the browser can paint CSS sprite
  // backgrounds synchronously and that Pixi uploads an already-decoded bitmap.
  if (typeof image.decode === 'function') {
    await image.decode()
    return image
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => { resolve(image) }
    image.onerror = () => { reject(new Error(`Failed to load ${url}`)) }
  })
}

async function decodeFirst(urls: readonly string[]): Promise<Readonly<{ image: HTMLImageElement; url: string }> | null> {
  for (const url of urls) {
    try {
      const image = await loadImageElement(url)
      return { image, url }
    } catch {
      // Try the next format/tier candidate before reporting failure.
    }
  }
  return null
}

function atlasTextures(tier: ArtTier, image: HTMLImageElement): ReadonlyMap<ImageId, Texture> {
  const source = new ImageSource({ resource: image })
  const frames = SPRITE_ATLAS[tier].frames
  const textures = new Map<ImageId, Texture>()
  for (const id of imageIds) {
    if (isStandalone(id)) continue
    const frame = frames[id]
    if (!frame) continue
    textures.set(id, new Texture({ source, frame: new Rectangle(frame.x, frame.y, frame.width, frame.height) }))
  }
  return textures
}

async function loadStandalone(id: StandaloneImageId): Promise<Readonly<{ texture: Texture; url: string }> | null> {
  const decoded = await decodeFirst(standaloneImageUrls(id))
  if (!decoded) return null
  return {
    texture: new Texture({ source: new ImageSource({ resource: decoded.image }) }),
    url: decoded.url,
  }
}

async function runPreload(ids: readonly ImageId[], existing: ReadonlyMap<ImageId, Texture>): Promise<ArtState> {
  const tier = getArtTier()
  const textures = new Map<ImageId, Texture>(existing)
  const failed: ImageId[] = []
  let atlasUrl = state.atlasUrl
  publish({ status: 'loading', tier, textures, failed: [], total: imageIds.length, loaded: textures.size, atlasUrl })

  const requestedAtlasIds = ids.filter(id => !isStandalone(id))
  if (requestedAtlasIds.length > 0) {
    const decoded = await decodeFirst([
      spriteAtlasUrl(tier, 'webp'),
      spriteAtlasUrl(tier, 'png'),
    ])
    if (decoded) {
      atlasUrl = decoded.url
      const loaded = atlasTextures(tier, decoded.image)
      for (const [id, texture] of loaded) textures.set(id, texture)
      for (const id of requestedAtlasIds) {
        if (!loaded.has(id)) failed.push(id)
      }
    } else {
      failed.push(...requestedAtlasIds)
    }
    publish({ status: 'loading', tier, textures, failed: [], total: imageIds.length, loaded: textures.size, atlasUrl })
  }

  const requestedStandalone = ids.filter(isStandalone)
  await Promise.all(requestedStandalone.map(async id => {
    const loaded = await loadStandalone(id)
    if (loaded) {
      textures.set(id, loaded.texture)
      setResolvedImageUrl(id, loaded.url)
    } else {
      setResolvedImageUrl(id, null)
      failed.push(id)
    }
  }))

  const status: ArtState['status'] = failed.length === 0 ? 'ready' : textures.size === 0 ? 'failed' : 'partial'
  publish({ status, tier, textures, failed, total: imageIds.length, loaded: textures.size, atlasUrl })
  loading = null
  return state
}

/**
 * Loads and decodes the active-tier sprite atlas plus any standalone artwork once.
 * WebP is requested first with a PNG fallback for every file. Subsequent calls reuse
 * the settled state until `retryFailedArt()` is invoked.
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
