import { isAttemptActive, onAttemptActiveChange } from '../lifecycle/page-lifecycle'

export type UpdateStatus = 'idle' | 'waiting' | 'queued' | 'applying' | 'reloading'
export type UpdateState = { status: UpdateStatus }

let state: UpdateState = { status: 'idle' }
const listeners = new Set<() => void>()
let registered = false
let activeRegistration: ServiceWorkerRegistration | null = null
let hadController = false
let reloading = false
let pendingUpdate = false
let reloadPending = false

function setState(next: UpdateState): void {
  state = next
  for (const listener of listeners) listener()
}

export function getUpdateState(): UpdateState {
  return state
}

export function subscribeToUpdates(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function announceUpdate(): void {
  if (state.status !== 'idle') return
  setState({ status: 'waiting' })
}

function finishReload(): void {
  if (reloading) return
  reloading = true
  pendingUpdate = false
  reloadPending = false
  setState({ status: 'reloading' })
  window.location.reload()
}

export function applyUpdate(): void {
  if (state.status === 'applying' || state.status === 'reloading') return
  const waiting = activeRegistration?.waiting ?? null
  if (!waiting) {
    if (reloadPending) {
      reloadPending = false
      finishReload()
      return
    }
    if (state.status !== 'idle') setState({ status: 'idle' })
    return
  }
  if (isAttemptActive()) {
    pendingUpdate = true
    setState({ status: 'queued' })
    return
  }
  pendingUpdate = false
  setState({ status: 'applying' })
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

function handleControllerChange(): void {
  if (!hadController) {
    hadController = true
    return
  }
  if (reloading) return
  if (isAttemptActive()) {
    reloadPending = true
    pendingUpdate = false
    setState({ status: 'queued' })
    return
  }
  finishReload()
}

function handleAttemptActiveChange(active: boolean): void {
  if (active) return
  if (reloadPending) {
    reloadPending = false
    finishReload()
    return
  }
  if (pendingUpdate) {
    pendingUpdate = false
    applyUpdate()
  }
}

function trackInstalling(worker: ServiceWorker | null): void {
  if (!worker) return
  if (worker.state === 'installed' && navigator.serviceWorker.controller) {
    announceUpdate()
    return
  }
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed') {
      if (navigator.serviceWorker.controller) announceUpdate()
      return
    }
    if (worker.state === 'redundant' && (state.status === 'waiting' || state.status === 'applying')) {
      setState({ status: 'idle' })
    }
  })
}

export function checkForUpdate(): void {
  if (!activeRegistration) return
  void activeRegistration.update().catch(() => {
    /* Update checks can fail while offline. */
  })
}

function handleVisibilityForUpdate(): void {
  if (!document.hidden) checkForUpdate()
}

export function registerServiceWorker(): void {
  if (import.meta.env.DEV) return
  if (!('serviceWorker' in navigator)) return
  if (registered) return
  registered = true
  hadController = navigator.serviceWorker.controller !== null
  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
  onAttemptActiveChange(handleAttemptActiveChange)
  document.addEventListener('visibilitychange', handleVisibilityForUpdate)
  void navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    })
    .then(registrationState => {
      activeRegistration = registrationState
      trackInstalling(registrationState.installing)
      if (registrationState.waiting) announceUpdate()
      registrationState.addEventListener('updatefound', () => {
        trackInstalling(registrationState.installing)
      })
      return registrationState
    })
    .catch(() => {
      /* Service worker registration is optional. */
    })
}
