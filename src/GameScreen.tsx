import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import { type ImageId, imageUrl } from './assets/manifest'
import { audioManager } from './audio/audio-manager'
import { playPresentationSounds } from './audio/sound-events'
import { clearAttempt, saveAttempt } from './campaign/progress'
import {
  BOOSTER_IDS,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
} from './domain/boosters'
import type { Game } from './domain/core'
import type { OccupantReference } from './domain/interaction'
import { type AttemptResult, attemptResult, objectivesComplete, objectiveState } from './domain/scoring'
import { bombTargetColor } from './domain/special-effects'
import type { Level } from './levels/schema'
import { isPageSuspended, setAttemptActive } from './lifecycle/page-lifecycle'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'
import { ConfirmDialog } from './ui/ConfirmDialog'
import { GameHud } from './ui/GameHud'
import { JellyButton } from './ui/JellyButton'
import { StarRating } from './ui/StarRating'

const boosterLabels: Record<BoosterId, string> = { hammer: 'Hammer', shuffle: 'Shuffle', extraMoves: '+3 Moves' }
const boosterIcons: Record<BoosterId, ImageId> = { hammer: 'booster-hammer', shuffle: 'booster-free-switch', extraMoves: 'booster-extra-moves' }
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
  | Readonly<{ kind: 'next' }>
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
    case 'next':
      return {
        title: 'Start the next level?',
        message: 'Your result is saved. Head on to the next level?',
        confirmLabel: 'Next level',
        destructive: false,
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

export function GameScreen({ level, onWin, onExit, onNext, boosters = emptyBoosterInventory, onBoosterUsed, initialGame = null, persistAttempt = false }: {
  level: Level
  onWin: (result: AttemptResult) => void
  onExit: () => void
  onNext?: () => void
  boosters?: BoosterInventory
  onBoosterUsed?: (booster: BoosterId) => void
  initialGame?: Game | null
  persistAttempt?: boolean
}) {
  const restoredGame = initialGame && initialGame.level.id === level.id && initialGame.status === 'playing' ? initialGame : undefined
  const [snapshot, send] = useMachine(gameMachine, { input: { level, boosters, game: restoredGame } })
  const { resolution, selected, generation, boosterReceipts, boosterError } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const objectives = objectiveState(game)
  const result = attemptResult(game)
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)
  const [targeting, setTargeting] = useState<BoosterId | null>(null)
  const [muted, setMuted] = useState(audioManager.isMuted)
  const [muteWarning, setMuteWarning] = useState(false)
  const [attemptWarning, setAttemptWarning] = useState(false)
  const [pending, setPending] = useState<PendingAction | null>(null)
  const pendingRef = useRef<PendingAction | null>(null)
  const lastReceiptRef = useRef(0)
  const syncedBoostersRef = useRef(boosters)
  const reportedRef = useRef<number | null>(null)
  const lastTerminalRef = useRef('')
  const soundSequenceRef = useRef(-1)
  const soundAttemptRef = useRef(-1)

  useEffect(() => {
    audioManager.playMusic('music-gameplay')
    audioManager.playAmbient('ambient-loop')
  }, [])

  useEffect(() => {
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
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden && !isPageSuspended()) send({ type: 'TICK' }) }, 140)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])

  useEffect(() => {
    if (soundAttemptRef.current !== generation) {
      soundAttemptRef.current = generation
      soundSequenceRef.current = -1
    }
    soundSequenceRef.current = playPresentationSounds(resolution.presentation, soundSequenceRef.current)
  }, [generation, resolution.presentation])

  useEffect(() => {
    if (!terminalPresented || game.status === 'playing') return
    const key = `${generation}:${game.status}`
    if (lastTerminalRef.current === key) return
    lastTerminalRef.current = key
    audioManager.playMusic(null)
    audioManager.playAmbient(null)
    audioManager.playEffect(game.status === 'won' ? 'sfx-win' : 'sfx-lose')
  }, [terminalPresented, game.status, generation])

  useEffect(() => {
    if (game.status !== 'won' || reportedRef.current === generation) return
    reportedRef.current = generation
    onWin(attemptResult(game))
  }, [game, generation, onWin])

  useEffect(() => {
    if (!persistAttempt || busy) return
    if (game.status === 'playing') {
      const failed = !saveAttempt(game)
      queueMicrotask(() => setAttemptWarning(failed))
      return
    }
    clearAttempt()
    queueMicrotask(() => setAttemptWarning(false))
  }, [busy, game, persistAttempt])

  const selectedCandy = selected ? game.board[selected.index] : undefined
  const bombTarget = selected && selectedCandy?.id === selected.id && selectedCandy.special === 'bomb' ? bombTargetColor(game) : null
  const canUseBooster = game.status === 'playing' && !busy
  const objectivesDone = objectivesComplete(objectives)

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
        audioManager.restartMusic('music-gameplay')
        audioManager.playAmbient('ambient-loop')
        send({ type: 'RESTART', seed: action.seed })
        return
      case 'next':
        setTargeting(null)
        if (persistAttempt) clearAttempt()
        onNext?.()
        return
      case 'booster': {
        setTargeting(null)
        if (game.status !== 'playing' || busy || snapshot.context.boosters[action.booster] <= 0) return
        if (action.booster === 'hammer') {
          const occupant = game.board[action.target.index]
          if (!occupant || occupant.armed || occupant.id !== action.target.id) return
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
  const toggleHammer = () => {
    if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
    setTargeting(current => current === 'hammer' ? null : 'hammer')
  }
  const activateBooster = (booster: 'shuffle' | 'extraMoves') => {
    requestAction({ kind: 'booster', booster })
  }
  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    setMuteWarning(!audioManager.setMuted(next))
  }
  const status = game.status === 'playing'
    ? targeting === 'hammer'
      ? 'Select a settled candy to remove.'
      : bombTarget
        ? `Color Bomb targets ${bombTarget} candies. Swap it with a neighbor to blast them.`
        : objectivesDone
          ? 'Objectives complete! Finishing the level...'
          : 'Select adjacent settled candies to swap.'
    : !terminalPresented
      ? 'Resolving...'
      : game.status === 'won'
        ? 'Level complete'
        : game.status === 'lost'
          ? 'Out of moves'
          : 'Resolution failed. Restart to retry.'
  const dialog = pending ? dialogCopy(pending, snapshot.context.boosters, game.status) : null

  return <main className="game game-screen">
    <header className="game-topbar">
      <JellyButton className="icon-button campaign-button" aria-label="Back to campaign" title="Campaign" onClick={() => requestAction({ kind: 'exit' })}>
        <span className="button-glyph" aria-hidden="true">‹</span>
        <span className="icon-button-label">Campaign</span>
      </JellyButton>
      <h1 className="level-title">{level.title}</h1>
      <div className="top-actions">
        <JellyButton className="icon-button mute-toggle" aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={muted} title={muted ? 'Sound off' : 'Sound on'} onClick={toggleMute}>
          <img className="sound-icon" src={imageUrl(muted ? 'ui-sound-off' : 'ui-sound-on')} alt="" draggable={false} />
        </JellyButton>
        <JellyButton className="icon-button restart-button" aria-label="Restart level" title="Restart" onClick={() => requestAction({ kind: 'restart', seed: Date.now() })}>
          <span className="button-glyph" aria-hidden="true">↻</span>
        </JellyButton>
      </div>
    </header>
    {muteWarning && <p className="game-alert" role="alert">Audio preference could not be saved.</p>}
    {attemptWarning && <p className="game-alert" role="alert">Current attempt could not be saved. It stays in memory until you leave.</p>}
    <GameHud key={generation} level={level} game={game} objectives={objectives} result={result} />
    <div className="boosters" role="group" aria-label="Boosters">
      {BOOSTER_IDS.map(booster => {
        const count = snapshot.context.boosters[booster]
        const label = `${boosterLabels[booster]}, ${count} remaining`
        return <JellyButton
          key={booster}
          className={`booster-button${targeting === booster ? ' is-active' : ''}`}
          disabled={!canUseBooster || count <= 0 || (targeting !== null && booster !== 'hammer')}
          aria-pressed={booster === 'hammer' ? targeting === 'hammer' : undefined}
          aria-label={label}
          title={label}
          onClick={() => booster === 'hammer' ? toggleHammer() : activateBooster(booster)}
        >
          <img className="booster-icon" src={imageUrl(boosterIcons[booster])} alt="" draggable={false} />
          <span className="booster-count" aria-hidden="true">{count}</span>
        </JellyButton>
      })}
    </div>
    {targeting === 'hammer' && <p className="game-alert" role="status">Select a settled candy to remove. Press Hammer again to cancel.</p>}
    {boosterError && <p className="game-alert" role="alert">{rejectionMessages[boosterError]}</p>}
    <div className="board-area">
      <div className="board-shell">
        <PixiBoard
          presentation={resolution.presentation}
          attempt={generation}
          key={generation}
          game={game}
          moving={moving}
          selected={game.status === 'playing' && !targeting ? selected : null}
          onSwap={command => { if (!targeting) send({ type: 'SWAP', command }) }}
          onPress={reference => {
            if (targeting === 'hammer') {
              if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
              const occupant = game.board[reference.index]
              if (!occupant || occupant.armed || occupant.id !== reference.id) return
              setTargeting(null)
              requestAction({ kind: 'booster', booster: 'hammer', target: reference })
            } else if (!targeting) {
              send({ type: 'PRESS', reference })
            }
          }}
          onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })}
        />
        {terminalPresented && game.status === 'won' && <section className="victory victory-won" role="status" aria-label="Level complete" style={{ backgroundImage: `url("${imageUrl('ui-panel')}")` }}>
          <img className="victory-art" src={imageUrl('ui-victory')} alt="" draggable={false} />
          <h2>Level complete!</h2>
          <p className="victory-subtitle">All objectives completed</p>
          <div className="victory-stars" role="img" aria-label={`Stars: ${result.stars} of 3`}><StarRating stars={result.stars} /></div>
          <p className="result-score">Score: {result.score}</p>
          <p className="result-thresholds">2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p>
          <strong className="result-moves">{result.movesRemaining} moves remaining</strong>
          <div className="victory-actions">
            {onNext && <JellyButton className="next-level" onClick={() => requestAction({ kind: 'next' })}>Next level</JellyButton>}
            <div className="result-secondary">
              <JellyButton onClick={() => requestAction({ kind: 'restart', seed: Date.now() })}>Replay</JellyButton>
              <JellyButton onClick={() => requestAction({ kind: 'exit' })}>Campaign</JellyButton>
            </div>
          </div>
        </section>}
        {terminalPresented && game.status === 'lost' && <section className="victory defeat" role="status" aria-label="Out of moves">
          <img className="victory-art" src={imageUrl('ui-failure')} alt="" draggable={false} />
          <h2>Out of moves</h2>
          <p>The objectives remain. Try this level again.</p>
          <div className="victory-actions">
            <div className="result-secondary">
              <JellyButton className="next-level retry-level" onClick={() => requestAction({ kind: 'restart', seed: Date.now() })}>Replay</JellyButton>
              <JellyButton onClick={() => requestAction({ kind: 'exit' })}>Campaign</JellyButton>
            </div>
          </div>
        </section>}
      </div>
    </div>
    <footer className="game-footer"><p className="game-status" role="status">{status}</p></footer>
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
