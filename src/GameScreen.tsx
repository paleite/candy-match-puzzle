import './game.css'

import { useMachine } from '@xstate/react'
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { ImageId } from './assets/manifest'
import { SpriteIcon } from './assets/SpriteIcon'
import { audioManager } from './audio/audio-manager'
import { type AttemptReplay, clearAttempt, saveAttempt } from './campaign/progress'
import { createWinningReplay, type WinningReplay } from './campaign/replays'
import {
  BOOSTER_IDS,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
} from './domain/boosters'
import { type Game, isCandy } from './domain/core'
import { isTemporaryWrapped } from './domain/eligibility'
import { findHint } from './domain/hint'
import type { OccupantReference } from './domain/interaction'
import type { RecordingState } from './domain/recording'
import { type AttemptResult, attemptResult, objectiveState } from './domain/scoring'
import type { Level } from './levels/schema'
import { setAttemptActive } from './lifecycle/page-lifecycle'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'
import { celebrationText } from './presentation/celebration'
import { buildPresentationPlan } from './presentation/plan'
import { PRESENTATION_TIMING, type PresentationTiming } from './presentation/timing'
import { ConfirmDialog } from './ui/ConfirmDialog'
import { DefeatAward } from './ui/DefeatAward'
import { GameHud } from './ui/GameHud'
import { JellyButton } from './ui/JellyButton'
import { VictoryAward } from './ui/VictoryAward'

const boosterLabels: Record<BoosterId, string> = { hammer: 'Hammer', shuffle: 'Shuffle', extraMoves: '+3 Moves' }
const boosterIcons: Record<Exclude<BoosterId, 'shuffle'>, ImageId> = { hammer: 'booster-hammer', extraMoves: 'booster-extra-moves' }

function presentationTiming(): PresentationTiming {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) return PRESENTATION_TIMING
  const timing = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) timing[key] = 0
  return Object.freeze(timing)
}

function ShuffleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M3 7h3.2c2.1 0 3.7 1 4.8 2.8l2 3.4c1.1 1.8 2.7 2.8 4.8 2.8H21" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 17h3.2c1.6 0 2.9-.6 3.9-1.7M21 7h-3.2c-1.6 0-2.9.6-3.9 1.7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18.4 4.4 21 7l-2.6 2.6M18.4 13.4 21 16l-2.6 2.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
const rejectionMessages: Record<BoosterRejection, string> = {
  'no-inventory': 'No booster remaining.',
  'not-playing': 'Boosters are unavailable after the level ends.',
  busy: 'Wait for the board to settle.',
  'invalid-target': 'Choose a settled candy to remove.',
  'unsafe-shuffle': 'The board could not be shuffled safely. No booster was used.',
}

type PendingAction =
  | Readonly<{ kind: 'exit' }>
  | Readonly<{ kind: 'restart'; seed: number }>
  | Readonly<{ kind: 'booster'; booster: 'shuffle' | 'extraMoves' }>
  | Readonly<{ kind: 'booster'; booster: 'hammer'; target: OccupantReference }>

type DialogCopy = Readonly<{ title: string; message: string; confirmLabel: string; destructive: boolean }>

function dialogCopy(action: PendingAction, boosters: BoosterInventory, status: Game['status']): DialogCopy {
  switch (action.kind) {
    case 'exit':
      return {
        title: 'Leave this level?',
        message: status === 'playing'
          ? 'Your current board, score, and moves will be discarded. Completed levels and rewards stay saved.'
          : 'Return to the campaign map? Completed levels and rewards stay saved.',
        confirmLabel: 'Leave level',
        destructive: status === 'playing',
      }
    case 'restart':
      return {
        title: 'Restart this level?',
        message: 'The board resets from the beginning and your current score and moves are lost.',
        confirmLabel: 'Restart',
        destructive: true,
      }
    case 'booster':
      if (action.booster === 'hammer') {
        return {
          title: 'Use Hammer?',
          message: `Spend 1 Hammer booster to remove this candy? You have ${boosters.hammer} Hammer.`,
          confirmLabel: 'Use Hammer',
          destructive: false,
        }
      }
      if (action.booster === 'shuffle') {
        return {
          title: 'Use Shuffle?',
          message: `Spend 1 Shuffle booster to reshuffle the board? You have ${boosters.shuffle} Shuffle.`,
          confirmLabel: 'Use Shuffle',
          destructive: false,
        }
      }
      return {
        title: 'Use +3 Moves?',
        message: `Spend 1 +3 Moves booster to add three moves? You have ${boosters.extraMoves} +3 Moves.`,
        confirmLabel: 'Use +3 Moves',
        destructive: false,
      }
  }
}

export function GameScreen({ level, onWin, onExit, onNext, boosters = emptyBoosterInventory, onBoosterUsed, initialGame = null, initialReplay = null, persistAttempt = false, restartGame, onRestart, onGameChange }: {
  level: Level
  onWin: (result: AttemptResult, replay?: WinningReplay) => void
  onExit: () => void
  onNext?: () => void
  boosters?: BoosterInventory
  onBoosterUsed?: (booster: BoosterId) => void
  initialGame?: Game | null
  initialReplay?: AttemptReplay | null
  persistAttempt?: boolean
  restartGame?: (seed: number) => Game
  onRestart?: () => void
  onGameChange?: (game: Game) => void
}) {
  const restoredGame = initialGame && initialGame.level.id === level.id && initialGame.status === 'playing' ? initialGame : undefined
  const restoredReplay = restoredGame && initialReplay ? initialReplay : undefined
  const [snapshot, send] = useMachine(gameMachine, {
    input: { level, boosters, ...(restoredGame ? { game: restoredGame } : {}), ...(restoredReplay ? { replay: restoredReplay } : {}) },
  })
  const { game, attemptStart, replayMoves, recording, presenting, turn, selected, generation, boosterReceipts, boosterError } = snapshot.context
  useEffect(() => {
    onGameChange?.(game)
  }, [game, onGameChange])
  const [splash, setSplash] = useState<{ attempt: number; turn: number; text: string } | null>(null)
  const busy = presenting
  const timing = useMemo(() => presentationTiming(), [])
  const plan = useMemo(() => recording ? buildPresentationPlan(recording, timing) : null, [recording, timing])
  const presentationKey = `${generation}:${turn}`
  const [shownState, setShownState] = useState<Readonly<{ key: string; state: RecordingState }> | null>(null)
  const displayedState = shownState?.key === presentationKey ? shownState.state : plan?.initial ?? null
  const hudGame = displayedState ? {
    ...game,
    ...(displayedState.features ? { features: displayedState.features } : {}),
    ...(displayedState.timeRemaining !== undefined ? { timeRemaining: displayedState.timeRemaining } : {}),
    jelly: displayedState.layers.jelly,
    frosting: displayedState.layers.frosting,
    chocolate: displayedState.layers.chocolate,
    overlay: displayedState.layers.overlay,
    score: displayedState.hud.score,
    moves: displayedState.hud.moves,
    remaining: displayedState.hud.remaining,
    status: displayedState.hud.status,
    result: null,
  } : game
  const objectives = objectiveState(hudGame)
  const hudResult = attemptResult(hudGame)
  const result = attemptResult(game)
  const defeatTitle = game.status === 'failed' ? 'Board unavailable' : 'Out of moves'
  const terminalPresented = game.status !== 'playing' && !presenting
  const [targeting, setTargeting] = useState<BoosterId | null>(null)
  const [rendererFailed, setRendererFailed] = useState(false)
  const [rendererAttempt, setRendererAttempt] = useState(0)
  const hint = useMemo(() => !presenting && game.status === 'playing' && !selected && !targeting ? findHint(game) : null, [game, presenting, selected, targeting])
  const [muted, setMuted] = useState(audioManager.isMuted)
  const [muteWarning, setMuteWarning] = useState(false)
  const [attemptWarning, setAttemptWarning] = useState(false)
  const [pending, setPending] = useState<PendingAction | null>(null)
  const pendingRef = useRef<PendingAction | null>(null)
  const victoryDialogRef = useRef<HTMLDialogElement>(null)
  const resultRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const dialog = victoryDialogRef.current
    if (dialog) {
      dialog.dataset.initialFocus = 'true'
      dialog.showModal()
    }
    if (terminalPresented) resultRef.current?.querySelector<HTMLButtonElement>('.next-level')?.focus({ preventScroll: true })
  }, [terminalPresented, game.status, generation])
  const lastReceiptRef = useRef(0)
  const syncedBoostersRef = useRef(boosters)
  const reportedRef = useRef<number | null>(null)
  const lastTerminalRef = useRef('')

  useEffect(() => {
    document.documentElement.classList.add('game-active')
    return () => { document.documentElement.classList.remove('game-active') }
  }, [])

  useEffect(() => {
    audioManager.playMusic('music-gameplay')
    audioManager.playAmbient('ambient-loop')
  }, [])

  useLayoutEffect(() => {
    if (!persistAttempt) return
    if (game.status === 'playing') {
      const failed = !saveAttempt(game, { initial: attemptStart, moves: replayMoves })
      queueMicrotask(() => setAttemptWarning(failed))
      return
    }
    clearAttempt()
    queueMicrotask(() => setAttemptWarning(false))
  }, [attemptStart, game, persistAttempt, replayMoves])

  useLayoutEffect(() => {
    const pendingReceipts = boosterReceipts.filter(receipt => receipt.sequence > lastReceiptRef.current)
    if (pendingReceipts.length === 0) return
    for (const receipt of pendingReceipts) {
      lastReceiptRef.current = receipt.sequence
      onBoosterUsed?.(receipt.booster)
    }
  }, [boosterReceipts, onBoosterUsed])

  useEffect(() => {
    if (syncedBoostersRef.current === boosters) return
    syncedBoostersRef.current = boosters
    send({ type: 'SYNC_BOOSTERS', boosters })
  }, [boosters, send])

  useEffect(() => {
    setAttemptActive(true)
    return () => { setAttemptActive(false) }
  }, [])

  useEffect(() => {
    if (!terminalPresented || game.status === 'playing') return
    const key = `${generation}:${game.status}`
    if (lastTerminalRef.current === key) return
    lastTerminalRef.current = key
    audioManager.playMusic(null)
    audioManager.playAmbient(null)
    audioManager.playEffect(game.status === 'won' ? 'sfx-win' : 'sfx-lose')
  }, [terminalPresented, game.status, generation])

  useLayoutEffect(() => {
    // Persist completion from authoritative state as soon as the win resolves;
    // long terminal cascades must not delay progress or discard a win if the
    // player leaves before presentation settles.
    if (game.status !== 'won' || reportedRef.current === generation) return
    reportedRef.current = generation
    const winResult = attemptResult(game)
    const replay = persistAttempt ? createWinningReplay(level.id, attemptStart, replayMoves, winResult) : undefined
    onWin(winResult, replay)
  }, [attemptStart, game, generation, level.id, onWin, persistAttempt, replayMoves])

  const canUseBooster = game.status === 'playing' && !busy && !rendererFailed

  const runAction = (action: PendingAction) => {
    switch (action.kind) {
      case 'exit':
        setTargeting(null)
        if (persistAttempt) clearAttempt()
        onExit()
        return
      case 'restart':
        setTargeting(null)
        if (persistAttempt) clearAttempt()
        setRendererFailed(false)
        setRendererAttempt(0)
        onRestart?.()
        audioManager.restartMusic('music-gameplay')
        audioManager.playAmbient('ambient-loop')
        send({ type: 'RESTART', seed: action.seed, ...(restartGame ? { game: restartGame(action.seed) } : {}) })
        return
      case 'booster': {
        setTargeting(null)
        if (game.status !== 'playing' || busy || snapshot.context.boosters[action.booster] <= 0) return
        if (action.booster === 'hammer') {
          const occupant = game.board[action.target.index]
          if (!isCandy(occupant) || isTemporaryWrapped(occupant) || occupant.id !== action.target.id) return
          send({ type: 'USE_BOOSTER', command: { booster: 'hammer', target: action.target } })
        } else {
          send({ type: 'USE_BOOSTER', command: { booster: action.booster } })
        }
        return
      }
    }
  }
  const requestAction = (action: PendingAction) => {
    if (pendingRef.current) return
    if (game.status !== 'playing' && (action.kind === 'restart' || action.kind === 'exit')) {
      runAction(action)
      return
    }
    pendingRef.current = action
    setPending(action)
  }
  const cancelPending = () => {
    pendingRef.current = null
    setPending(null)
  }
  const confirmPending = () => {
    const action = pendingRef.current
    if (!action) return
    pendingRef.current = null
    setPending(null)
    runAction(action)
  }
  const advanceLevel = () => {
    setTargeting(null)
    if (persistAttempt) clearAttempt()
    onNext?.()
  }
  const toggleHammer = () => {
    if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
    if (targeting === 'hammer') {
      setTargeting(null)
      return
    }
    // Targeting replaces candy selection; do not revive the old selection on cancel.
    send({ type: 'CLEAR_SELECTION' })
    setTargeting('hammer')
  }
  const activateBooster = (booster: 'shuffle' | 'extraMoves') => {
    requestAction({ kind: 'booster', booster })
  }
  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    setMuteWarning(!audioManager.setMuted(next))
  }
  const dialog = pending ? dialogCopy(pending, snapshot.context.boosters, game.status) : null
  const retryRenderer = () => {
    setRendererFailed(false)
    setRendererAttempt(value => value + 1)
  }
  const notice = attemptWarning
    ? { text: 'Current attempt could not be saved. It stays in memory until you leave.', tone: 'alert' as const }
    : muteWarning
      ? { text: 'Audio preference could not be saved.', tone: 'alert' as const }
      : boosterError
        ? { text: rejectionMessages[boosterError], tone: 'alert' as const }
        : targeting === 'hammer'
          ? { text: 'Select a settled candy to remove. Press Hammer again to cancel.', tone: 'status' as const }
          : null

  return <main
    className="game game-screen"
    data-level-id={level.id}
    data-level-mode={level.mode}
    data-board-rows={level.topology.rows}
    data-board-columns={level.topology.columns}
    data-status={game.status}
    data-moves={game.moves}
    data-score={game.score}
  >
    <header className="game-topbar">
      <JellyButton className="icon-button campaign-button" aria-label="Back to campaign" title="Campaign" onClick={() => requestAction({ kind: 'exit' })}>
        <span className="button-glyph" aria-hidden="true">‹</span>
        <span className="icon-button-label">Campaign</span>
      </JellyButton>
      <h1 className="level-title">{level.title}</h1>
      <div className="top-actions">
        <JellyButton className="icon-button mute-toggle" aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={muted} title={muted ? 'Sound off' : 'Sound on'} onClick={toggleMute}>
          <SpriteIcon id={muted ? 'ui-sound-off' : 'ui-sound-on'} className="sound-icon" />
        </JellyButton>
        <JellyButton className="icon-button restart-button" aria-label="Restart level" title="Restart" onClick={() => requestAction({ kind: 'restart', seed: Date.now() })}>
          <span className="button-glyph" aria-hidden="true">↻</span>
        </JellyButton>
      </div>
    </header>
    <GameHud key={generation} level={level} game={hudGame} objectives={objectives} result={hudResult} />
    <div className="boosters" role="group" aria-label="Boosters">
      {BOOSTER_IDS.map(booster => {
        const count = snapshot.context.boosters[booster]
        const label = `${boosterLabels[booster]}, ${count} remaining`
        return <JellyButton
          key={booster}
          className={`booster-button${targeting === booster ? ' is-active' : ''}${busy ? ' is-busy' : ''}${count <= 0 ? ' is-exhausted' : ''}`}
          disabled={!canUseBooster || count <= 0 || (targeting !== null && booster !== 'hammer')}
          aria-pressed={booster === 'hammer' ? targeting === 'hammer' : undefined}
          aria-label={label}
          title={label}
          onClick={() => booster === 'hammer' ? toggleHammer() : activateBooster(booster)}
        >
          {booster === 'shuffle' ? <ShuffleIcon className="booster-icon" /> : <SpriteIcon id={boosterIcons[booster]} className="booster-icon" />}
          <span className="booster-count" aria-hidden="true">{count}</span>
        </JellyButton>
      })}
    </div>
    <div className="game-notice-slot">
      {notice && <p className={`game-alert${notice.tone === 'status' ? ' game-prompt' : ''}`} role={notice.tone === 'alert' ? 'alert' : 'status'}>{notice.text}</p>}
    </div>
    <div className="board-area">
      <div className="board-shell" style={{ '--board-ratio': `${level.topology.columns / level.topology.rows}` } as CSSProperties}>
        <PixiBoard
          plan={plan}
          attempt={generation}
          turn={turn}
          key={`${generation}:${rendererAttempt}`}
          game={game}
          hint={hint}
          interactive={game.status === 'playing' && !presenting && !rendererFailed}
          selected={game.status === 'playing' && !targeting ? selected : null}
          onPresentationState={state => setShownState({ key: presentationKey, state })}
          onRendererError={() => setRendererFailed(true)}
          onSwap={command => { if (!targeting && !presenting) send({ type: 'SWAP', command }) }}
          onPress={reference => {
            if (targeting === 'hammer') {
              if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
              const occupant = game.board[reference.index]
              if (!isCandy(occupant) || isTemporaryWrapped(occupant) || occupant.id !== reference.id) return
              setTargeting(null)
              requestAction({ kind: 'booster', booster: 'hammer', target: reference })
            } else if (!targeting) {
              send({ type: 'PRESS', reference })
            }
          }}
          onPresentationComplete={(attempt, completedTurn) => {
            if (attempt === generation && completedTurn === turn && game.status === 'playing') {
              const text = recording ? celebrationText(recording) : ''
              setSplash(text ? { attempt, turn: completedTurn, text } : null)
            }
            send({ type: 'PRESENTATION_COMPLETE', attempt, turn: completedTurn })
          }}
          onPresentationSound={sound => {
            try {
              audioManager.playEffect(sound)
            } catch {
              /* Audio is presentation-only and must not block gameplay. */
            }
          }}
        />
        {!presenting && splash?.attempt === generation && splash.turn === turn && (
          <span className="combo-splash" aria-hidden="true" onAnimationEnd={() => setSplash(null)}>
            {splash.text}
          </span>
        )}
        {presenting && hudGame.status !== 'playing' && !rendererFailed && (
          <div className={`victory-pending${hudGame.status === 'won' ? '' : ' defeat'}`} role="status" aria-live="polite">
            {hudGame.status === 'won' ? 'Level complete!' : hudGame.status === 'failed' ? 'Board unavailable' : 'Out of moves'}
          </div>
        )}
        {rendererFailed && <section className="victory defeat renderer-failure" role="status" aria-label="Board unavailable">
          <SpriteIcon id="ui-failure" className="victory-art" />
          <h2>Board unavailable</h2>
          <p>The board could not start. Retry to keep your current board, moves, and boosters.</p>
          <div className="victory-actions">
            <JellyButton className="next-level retry-renderer" onClick={retryRenderer}>Retry</JellyButton>
            <JellyButton onClick={() => requestAction({ kind: 'exit' })}>Campaign</JellyButton>
          </div>
        </section>}
        {terminalPresented && game.status === 'won' && <dialog
          ref={victoryDialogRef}
          className="victory-dialog"
          aria-label="Level complete"
          onBlur={event => { delete event.currentTarget.dataset.initialFocus }}
          onKeyDown={event => { delete event.currentTarget.dataset.initialFocus }}
          onCancel={event => event.preventDefault()}
        >
          <section ref={resultRef} className="victory victory-won" role="status" aria-label="Level complete">
            <header>
              <p className="victory-level">{level.title}</p>
              <h2>Level complete!</h2>
            </header>
            <VictoryAward key={`${generation}:${result.score}:${result.stars}`} score={result.score} stars={result.stars} thresholds={level.starThresholds} />
            {result.stars < 3 && <p className="result-thresholds">
              {(level.starThresholds.length === 3
                ? level.starThresholds[result.stars === 1 ? 1 : 2]
                : level.starThresholds[result.stars === 1 ? 0 : 1]).toLocaleString('en-US')} points for {result.stars + 1} stars
            </p>}
            <div className="victory-actions">
              {onNext && <JellyButton className="next-level" onClick={advanceLevel}>Next level</JellyButton>}
              <div className="result-secondary">
                <JellyButton className={!onNext ? 'next-level' : undefined} onClick={() => requestAction({ kind: 'restart', seed: Date.now() })}>Retry</JellyButton>
                <JellyButton onClick={() => requestAction({ kind: 'exit' })}>Campaign</JellyButton>
              </div>
            </div>
          </section>
        </dialog>}
        {terminalPresented && (game.status === 'lost' || game.status === 'failed') && <dialog
          ref={victoryDialogRef}
          className="victory-dialog"
          aria-label={defeatTitle}
          onBlur={event => { delete event.currentTarget.dataset.initialFocus }}
          onKeyDown={event => { delete event.currentTarget.dataset.initialFocus }}
          onCancel={event => event.preventDefault()}
        >
          <section ref={resultRef} className="victory victory-lost" role="status" aria-label={defeatTitle}>
            <header>
              <p className="victory-level">{level.title}</p>
              <h2>{defeatTitle}</h2>
            </header>
            <DefeatAward score={result.score} />
            <p className="result-message">{game.status === 'failed' ? 'The board could not continue. Retry to start a new board.' : 'The objectives remain. Try this level again.'}</p>
            <div className="victory-actions">
              <JellyButton className="next-level retry-level" onClick={() => requestAction({ kind: 'restart', seed: Date.now() })}>Retry</JellyButton>
              <div className="result-secondary">
                <JellyButton onClick={() => requestAction({ kind: 'exit' })}>Campaign</JellyButton>
              </div>
            </div>
          </section>
        </dialog>}
      </div>
    </div>
    {dialog && <ConfirmDialog
      open
      title={dialog.title}
      message={dialog.message}
      confirmLabel={dialog.confirmLabel}
      destructive={dialog.destructive}
      onConfirm={confirmPending}
      onCancel={cancelPending}
    />}
  </main>
}
