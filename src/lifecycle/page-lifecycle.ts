import { getAudioManager } from '../audio/audio-manager'

export type ActivePlayback = Readonly<{
  pause: () => void
  resume: () => void
}>

let installed = false
let suspended = false
let attemptActive = false
let activePlayback: ActivePlayback | null = null
const attemptListeners = new Set<(active: boolean) => void>()

function suspend(): void {
  if (suspended) return
  suspended = true
  activePlayback?.pause()
  getAudioManager().pause()
}

function resume(): void {
  if (!suspended) return
  getAudioManager().resume()
  activePlayback?.resume()
  suspended = false
}

export function setActivePlayback(playback: ActivePlayback | null): void {
  activePlayback = playback
  if (playback && suspended) playback.pause()
}

function handleVisibilityChange(): void {
  if (document.hidden) {
    suspend()
    return
  }
  resume()
}

function handlePageHide(): void {
  suspend()
}

function handlePageShow(): void {
  if (!document.hidden) resume()
}

export function installPageLifecycle(): void {
  if (installed) return
  installed = true
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pagehide', handlePageHide)
  window.addEventListener('pageshow', handlePageShow)
  if (document.hidden) suspend()
}

export function isPageSuspended(): boolean {
  return suspended
}

export function isAttemptActive(): boolean {
  return attemptActive
}

export function setAttemptActive(active: boolean): void {
  if (attemptActive === active) return
  attemptActive = active
  for (const listener of attemptListeners) listener(active)
}

export function onAttemptActiveChange(listener: (active: boolean) => void): () => void {
  attemptListeners.add(listener)
  return () => {
    attemptListeners.delete(listener)
  }
}

export function subscribeAttemptActive(listener: () => void): () => void {
  const wrapper = () => listener()
  attemptListeners.add(wrapper)
  return () => {
    attemptListeners.delete(wrapper)
  }
}
