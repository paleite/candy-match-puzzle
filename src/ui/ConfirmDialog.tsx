import { useEffect, useId, useRef } from 'react'

import { JellyButton } from './JellyButton'

type ConfirmDialogProps = Readonly<{
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}>

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const onCancelRef = useRef(onCancel)
  const titleId = useId()
  const messageId = useId()

  useEffect(() => {
    onCancelRef.current = onCancel
  }, [onCancel])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return undefined
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    dialog.querySelector<HTMLElement>('.confirm-cancel')?.focus()
    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target === dialog) onCancelRef.current()
    }
    dialog.addEventListener('click', handleBackdropClick)
    return () => {
      dialog.removeEventListener('click', handleBackdropClick)
      if (dialog.open) dialog.close()
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [open])

  if (!open) return null

  return <dialog
    ref={dialogRef}
    className="confirm-dialog"
    aria-labelledby={titleId}
    aria-describedby={messageId}
    onCancel={event => {
      event.preventDefault()
      onCancel()
    }}
  >
    <div className="confirm-card">
      <h2 id={titleId}>{title}</h2>
      <p id={messageId}>{message}</p>
      <div className="confirm-actions">
        <JellyButton type="button" className="confirm-cancel" onClick={onCancel}>{cancelLabel}</JellyButton>
        <JellyButton type="button" className={destructive ? 'confirm-confirm is-destructive' : 'confirm-confirm'} onClick={onConfirm}>{confirmLabel}</JellyButton>
      </div>
    </div>
  </dialog>
}
