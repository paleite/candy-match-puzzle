import { gsap } from 'gsap'
import { useEffect, useRef } from 'react'

import type { EffectId } from './assets/manifest'
import { type Game, isIngredient } from './domain/core'
import { isSelectableOccupant } from './domain/eligibility'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { RecordingState } from './domain/recording'
import { isPageSuspended, setActivePlayback } from './lifecycle/page-lifecycle'
import { mountPixiStage, type PixiStage } from './presentation/pixi-renderer'
import type { PresentationPlan } from './presentation/plan'
import { PresentationPlayer } from './presentation/player'
import { PRESENTATION_TIMING } from './presentation/timing'

const cellSize = 64
const dragThreshold = cellSize / 3
const hintIdleDelay = PRESENTATION_TIMING.hintIdleSeconds * 1000
const EMPTY_SET: ReadonlySet<number> = new Set()

type Props = Readonly<{
  plan: PresentationPlan | null
  attempt: number
  turn: number
  game: Game
  hint: readonly [number, number] | null
  selected: OccupantReference | null
  interactive: boolean
  onPress: (reference: OccupantReference) => void
  onSwap: (command: SwapCommand) => void
  onPresentationComplete: (attempt: number, turn: number) => void
  onPresentationSound?: (sound: EffectId) => void
  onPresentationState?: (state: RecordingState) => void
  onRendererError?: (error: unknown) => void
}>

export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const latestRef = useRef(props)
  const updateRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    latestRef.current = props
  }, [props])

  // HUD updates change callbacks but do not invalidate the Pixi scene.
  useEffect(() => {
    updateRef.current?.()
  }, [props.game, props.plan, props.attempt, props.turn, props.selected, props.interactive, props.hint])

  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    let disposed = false
    let stage: PixiStage | null = null
    let player: PresentationPlayer | null = null
    let playedKey = ''
    let activeKey: Readonly<{ attempt: number; turn: number }> | null = null
    let hintTimer: number | null = null
    let hintCells: readonly number[] = []
    let hintPulse: gsap.core.Tween | null = null
    const motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    let reducedMotion = motionQuery?.matches ?? false

    const render = (): void => {
      if (!disposed) stage?.renderNow()
    }
    const killHintPulse = (): void => {
      if (!hintPulse) return
      hintPulse.kill()
      hintPulse = null
    }
    const hideHint = (): void => {
      killHintPulse()
      if (hintCells.length) stage?.setHinted(hintCells, false)
      hintCells = []
    }
    const startHintPulse = (): void => {
      killHintPulse()
      if (!hintCells.length || !stage) return
      if (reducedMotion) {
        stage.setHintPulse(hintCells, 0.7)
        render()
        return
      }
      const pulse = { value: 0 }
      hintPulse = gsap.to(pulse, {
        value: 1,
        duration: 0.55,
        ease: 'sine.inOut',
        repeat: -1,
        yoyo: true,
        onUpdate: () => {
          if (stage) stage.setHintPulse(hintCells, pulse.value)
        },
      })
    }
    const showHint = (pair: readonly [number, number]): void => {
      killHintPulse()
      if (hintCells.length) stage?.setHinted(hintCells, false)
      hintCells = [...pair]
      stage?.setHinted(hintCells, true)
      startHintPulse()
      render()
    }
    const scheduleHint = (): void => {
      if (hintTimer !== null) {
        window.clearTimeout(hintTimer)
        hintTimer = null
      }
      hideHint()
      const current = latestRef.current
      if (disposed || !stage || isPageSuspended() || !current.interactive || !current.hint || current.game.status !== 'playing' || current.game.moves <= 0 || current.selected) return
      hintTimer = window.setTimeout(() => {
        hintTimer = null
        const latest = latestRef.current
        if (disposed || !stage || isPageSuspended() || document.hidden || !latest.interactive || !latest.hint || latest.game.status !== 'playing' || latest.game.moves <= 0 || latest.selected) return
        showHint(latest.hint)
      }, hintIdleDelay)
    }

    const handleMotionChange = (event: MediaQueryListEvent): void => {
      reducedMotion = event.matches
      if (hintCells.length) {
        killHintPulse()
        if (reducedMotion) {
          stage?.setHintPulse(hintCells, 0.7)
          render()
        } else startHintPulse()
      }
    }
    motionQuery?.addEventListener('change', handleMotionChange)

    void (async () => {
      try {
        const mounted = await mountPixiStage(element, {
          getGame: () => latestRef.current.game,
          getSelected: () => latestRef.current.selected,
          onSound: sound => latestRef.current.onPresentationSound?.(sound),
        })
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (disposed) {
          mounted.dispose()
          return
        }
        stage = mounted
        const notifyState = (state: RecordingState): void => {
          latestRef.current.onPresentationState?.(state)
        }
        const presentationRenderer = {
          setState: (state: RecordingState): void => {
            mounted.renderer.setState(state)
            notifyState(state)
          },
          applyState: (state: RecordingState): void => {
            mounted.renderer.applyState(state)
            notifyState(state)
          },
          execute: (operation: Parameters<typeof mounted.renderer.execute>[0], plan: Parameters<typeof mounted.renderer.execute>[1]) => {
            const handle = mounted.renderer.execute(operation, plan)
            if (operation.kind === 'hud') notifyState(mounted.renderer.state())
            return handle
          },
          cueSound: (sound: EffectId): void => {
            mounted.renderer.cueSound?.(sound)
          },
          state: () => mounted.renderer.state(),
        }
        player = new PresentationPlayer(presentationRenderer, {
          onComplete: () => {
            if (disposed || !activeKey) return
            const current = latestRef.current
            if (current.attempt === activeKey.attempt && current.turn === activeKey.turn) {
              current.onPresentationComplete(activeKey.attempt, activeKey.turn)
            }
          },
        })
        notifyState(latestRef.current.plan?.initial ?? mounted.renderer.state())
        setActivePlayback({
          pause: () => { player?.pause() },
          resume: () => { player?.resume() },
        })

        const referenceAt = (index: number): OccupantReference | null => {
          const { game, interactive } = latestRef.current
          if (!stage || !interactive || game.status !== 'playing') return null
          const occupant = game.board[index]
          if (!occupant || isIngredient(occupant)) return null
          if (('temporary' in occupant && occupant.temporary !== undefined) || game.overlay[index]) return null
          if (!isSelectableOccupant(game, index, occupant.id, EMPTY_SET)) return null
          if (!stage.canSelect(index, occupant.id)) return null
          return { index, id: occupant.id }
        }

        type DragOrigin = { x: number; y: number; reference: OccupantReference; pointerId: number }
        let origin: DragOrigin | null = null
        const dragTarget = (start: DragOrigin, x: number, y: number): OccupantReference | null => {
          const dx = x - start.x
          const dy = y - start.y
          if (Math.max(Math.abs(dx), Math.abs(dy)) < dragThreshold) return null
          const { rows, columns } = latestRef.current.game.level.topology
          const horizontal = Math.abs(dx) >= Math.abs(dy)
          const index = start.reference.index + (horizontal ? Math.sign(dx) : Math.sign(dy) * columns)
          if (index < 0 || index >= rows * columns || (horizontal && Math.floor(index / columns) !== Math.floor(start.reference.index / columns))) return null
          return referenceAt(index)
        }
        const releasePointer = (pointerId: number): void => {
          try {
            mounted.app.canvas.releasePointerCapture(pointerId)
          } catch {
            /* capture may not exist on synthetic input */
          }
        }
        const finishDrag = (pointerId: number, x: number, y: number, allowPress: boolean): void => {
          if (!origin || origin.pointerId !== pointerId) return
          const start = origin
          origin = null
          releasePointer(pointerId)
          const second = dragTarget(start, x, y)
          if (second) {
            latestRef.current.onSwap({ first: start.reference, second })
            return
          }
          if (allowPress && Math.max(Math.abs(x - start.x), Math.abs(y - start.y)) < dragThreshold) latestRef.current.onPress(start.reference)
        }
        mounted.app.stage.on('pointerdown', event => {
          const current = latestRef.current
          if (!current.interactive || origin) return
          const { rows, columns } = current.game.level.topology
          const width = columns * cellSize
          const height = rows * cellSize
          const { x, y } = event.global
          if (x < 0 || y < 0 || x >= width || y >= height) return
          const column = Math.floor(x / cellSize)
          const row = Math.floor(y / cellSize)
          if (column < 0 || column >= columns || row < 0 || row >= rows) return
          const reference = referenceAt(row * columns + column)
          if (!reference) return
          origin = { x, y, reference, pointerId: event.pointerId }
          try {
            mounted.app.canvas.setPointerCapture(event.pointerId)
          } catch {
            /* ignore capture failure */
          }
        })
        mounted.app.stage.on('pointermove', event => {
          if (!origin || origin.pointerId !== event.pointerId) return
          const second = dragTarget(origin, event.global.x, event.global.y)
          if (!second) return
          const start = origin
          origin = null
          releasePointer(event.pointerId)
          latestRef.current.onSwap({ first: start.reference, second })
        })
        mounted.app.stage.on('pointerup', event => { finishDrag(event.pointerId, event.global.x, event.global.y, true) })
        mounted.app.stage.on('pointerupoutside', event => { finishDrag(event.pointerId, event.global.x, event.global.y, false) })
        mounted.app.stage.on('pointercancel', event => {
          if (origin?.pointerId === event.pointerId) {
            origin = null
            releasePointer(event.pointerId)
          }
        })

        updateRef.current = () => {
          const current = latestRef.current
          // Playback owns the scene from setState through applyState.
          if (!current.plan) mounted.refresh()
          scheduleHint()
          if (!current.plan || !player) return
          const key = `${current.attempt}:${current.turn}`
          if (key === playedKey) return
          playedKey = key
          activeKey = { attempt: current.attempt, turn: current.turn }
          player.play(current.plan)
          if (isPageSuspended()) player.pause()
        }
        updateRef.current()
      } catch (error) {
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (!disposed) {
          element.textContent = ''
          latestRef.current.onRendererError?.(error)
        }
      }
    })()

    return () => {
      disposed = true
      if (hintTimer !== null) window.clearTimeout(hintTimer)
      killHintPulse()
      if (hintCells.length) stage?.setHinted(hintCells, false)
      hintCells = []
      motionQuery?.removeEventListener('change', handleMotionChange)
      setActivePlayback(null)
      updateRef.current = null
      player?.dispose()
      stage?.dispose()
      player = null
      stage = null
    }
  }, [])

  return <div ref={hostRef} aria-label="Candy game board" />
}
