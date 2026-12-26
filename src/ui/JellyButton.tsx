import { type ComponentPropsWithoutRef, useEffect, useRef, useState } from 'react'

import { audioManager } from '../audio/audio-manager'

type JellyPhase = 'idle' | 'pressed' | 'released'

export function JellyButton({
  className,
  disabled,
  type = 'button',
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  onKeyDown,
  onKeyUp,
  onBlur,
  onClick,
  ...rest
}: ComponentPropsWithoutRef<'button'>) {
  const [phase, setPhase] = useState<JellyPhase>('idle')
  const pressedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => clearTimer, [])

  const press = () => {
    if (disabled) return
    clearTimer()
    pressedRef.current = true
    setPhase('pressed')
  }

  const release = () => {
    if (!pressedRef.current) return
    pressedRef.current = false
    clearTimer()
    setPhase('released')
    timerRef.current = window.setTimeout(() => {
      setPhase('idle')
      timerRef.current = null
    }, 460)
  }

  return <button
    {...rest}
    type={type}
    disabled={disabled}
    className={className ? `jelly-button ${className}` : 'jelly-button'}
    data-jelly={phase === 'idle' ? undefined : phase}
    onPointerDown={event => {
      onPointerDown?.(event)
      if (!event.defaultPrevented) press()
    }}
    onPointerUp={event => {
      onPointerUp?.(event)
      release()
    }}
    onPointerCancel={event => {
      onPointerCancel?.(event)
      release()
    }}
    onPointerLeave={event => {
      onPointerLeave?.(event)
      release()
    }}
    onKeyDown={event => {
      onKeyDown?.(event)
      if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) press()
    }}
    onKeyUp={event => {
      onKeyUp?.(event)
      if (event.key === ' ' || event.key === 'Enter') release()
    }}
    onBlur={event => {
      onBlur?.(event)
      release()
    }}
    onClick={event => {
      if (!disabled) audioManager.playEffect('sfx-ui-click')
      onClick?.(event)
    }}
  />
}
