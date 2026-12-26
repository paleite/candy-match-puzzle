import { useSyncExternalStore } from 'react'

import { isAttemptActive, subscribeAttemptActive } from '../lifecycle/page-lifecycle'
import { applyUpdate, getUpdateState, subscribeToUpdates } from './register'

export function UpdatePrompt() {
  const state = useSyncExternalStore(subscribeToUpdates, getUpdateState, getUpdateState)
  const attemptActive = useSyncExternalStore(subscribeAttemptActive, isAttemptActive, isAttemptActive)
  if (state.status === 'idle' || state.status === 'reloading') return null
  if (state.status === 'queued') {
    return (
      <aside className="update-prompt" role="status">
        <p>Update ready. It will apply after you leave the current level.</p>
      </aside>
    )
  }
  if (state.status === 'applying') {
    return (
      <aside className="update-prompt" role="status">
        <p>Applying update…</p>
      </aside>
    )
  }
  return (
    <aside className="update-prompt" role="status">
      <p>{attemptActive ? 'Update ready after this level.' : 'A new version is ready.'}</p>
      <button type="button" onClick={() => applyUpdate()}>
        {attemptActive ? 'Update after level' : 'Reload to update'}
      </button>
    </aside>
  )
}
