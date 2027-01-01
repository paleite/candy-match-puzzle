import { useEffect, useId, useRef, useState } from 'react'

import { JellyButton } from '../ui/JellyButton'

export function ReplayExportDialog({ text, onClose }: Readonly<{ text: string; onClose: () => void }>) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const onCloseRef = useRef(onClose)
  const titleId = useId()
  const [notice, setNotice] = useState('')

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea')
    textarea?.focus()
    textarea?.select()
    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target === dialog) onCloseRef.current()
    }
    dialog.addEventListener('click', handleBackdropClick)
    return () => {
      dialog.removeEventListener('click', handleBackdropClick)
      if (dialog.open) dialog.close()
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  const copy = async () => {
    try {
      const clipboard: Clipboard = navigator.clipboard
      if (typeof clipboard.writeText !== 'function') throw new Error('Clipboard unavailable')
      await clipboard.writeText(text)
      setNotice('Copied replay JSON to clipboard.')
    } catch {
      setNotice('Copy failed. Select the text and copy it manually.')
    }
  }

  return <dialog
    ref={dialogRef}
    className="confirm-dialog replay-export-dialog"
    aria-labelledby={titleId}
    onCancel={event => {
      event.preventDefault()
      onClose()
    }}
  >
    <div className="confirm-card replay-export-card">
      <h2 id={titleId}>Export replays</h2>
      <p>Clipboard access was unavailable. Copy the replay JSON below.</p>
      <textarea
        className="replay-export-json"
        aria-label="Replay export JSON"
        rows={12}
        readOnly
        value={text}
        onFocus={event => event.currentTarget.select()}
      />
      {notice && <p className="replay-export-notice" role="status">{notice}</p>}
      <div className="confirm-actions">
        <JellyButton type="button" className="confirm-cancel" onClick={onClose}>Close</JellyButton>
        <JellyButton type="button" className="confirm-confirm" onClick={() => { void copy() }}>Copy JSON</JellyButton>
      </div>
    </div>
  </dialog>
}
