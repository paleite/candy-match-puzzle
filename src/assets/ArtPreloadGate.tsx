import './art-preload.css'

import { type ReactNode, useEffect, useSyncExternalStore } from 'react'

import { getArtState, preloadArt, retryFailedArt, subscribeArt } from './art-loader'

/**
 * Mounts game and editor screens only after every artwork asset has been fetched and
 * decoded for the active resolution tier. While loading (or after a failure) the
 * screen is not rendered, so Pixi and `<img>` consumers never paint procedural
 * fallbacks or partial artwork.
 */
export function ArtPreloadGate({ children }: Readonly<{ children: ReactNode }>) {
  const art = useSyncExternalStore(subscribeArt, getArtState, getArtState)
  useEffect(() => {
    void preloadArt()
  }, [])

  if (art.status === 'ready') return <>{children}</>

  if (art.status === 'partial' || art.status === 'failed') {
    return (
      <main className="art-gate">
        <section className="art-gate-card art-gate-card-error" role="alert">
          <h1 className="art-gate-title">Artwork could not be loaded</h1>
          <p className="art-gate-detail">
            {art.failed.length} of {art.total} artwork frames failed. Retry before the game starts so every screen uses its real artwork.
          </p>
          <button className="art-gate-retry" type="button" onClick={() => { void retryFailedArt() }}>
            Retry loading artwork
          </button>
        </section>
      </main>
    )
  }

  const progress = art.total === 0 ? 0 : Math.round((art.loaded / art.total) * 100)
  return (
    <main className="art-gate">
      <section className="art-gate-card" role="status" aria-live="polite" aria-busy="true">
        <div className="art-gate-spinner" aria-hidden="true" />
        <h1 className="art-gate-title">Loading artwork</h1>
        <p className="art-gate-detail">{art.loaded} of {art.total} pieces ready</p>
        <div
          className="art-gate-progress"
          role="progressbar"
          aria-label="Artwork loading progress"
          aria-valuemin={0}
          aria-valuemax={art.total}
          aria-valuenow={art.loaded}
        >
          <span className="art-gate-progress-fill" style={{ width: `${progress}%` }} />
        </div>
      </section>
    </main>
  )
}
