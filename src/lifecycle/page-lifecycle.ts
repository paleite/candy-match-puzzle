import { getAudioManager } from '../audio/audio-manager'
import { resumeActivePresentation, suspendActivePresentation } from '../presentation/driver'

let installed = false
let suspended = false
let attemptActive = false
const attemptListeners = new Set<(active: boolean) => void>()

function suspend(): void {
  if (suspended) return
  suspended = true
  suspendActivePresentation()
  getAudioManager().pause()
}

function resume(): void {
  if (!suspended) return
  getAudioManager().resume()
  resumeActivePresentation()
  suspended = false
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
