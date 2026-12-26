import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import { type ImageId, imageUrl } from './assets/manifest'
import { audioManager } from './audio/audio-manager'
import { playPresentationSounds } from './audio/sound-events'
import {
  BOOSTER_IDS,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
} from './domain/boosters'
import type { Game } from './domain/core'
import { type AttemptResult, attemptResult, objectiveState } from './domain/scoring'
import { bombTargetColor } from './domain/special-effects'
import type { Level } from './levels/schema'
import { isPageSuspended, setAttemptActive } from './lifecycle/page-lifecycle'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

const boosterLabels: Record<BoosterId, string> = { hammer: 'Hammer', shuffle: 'Shuffle', extraMoves: '+3 Moves' }
const boosterIcons: Record<BoosterId, ImageId> = { hammer: 'booster-hammer', shuffle: 'booster-free-switch', extraMoves: 'booster-extra-moves' }
function StarRating({ stars }: { stars: number }) {
  return <span className="star-rating" aria-hidden="true">{[0, 1, 2].map(index => <img key={index} src={imageUrl(index < stars ? 'ui-star-filled' : 'ui-star-empty')} alt="" />)}</span>
}
const rejectionMessages: Record<BoosterRejection, string> = {
  'no-inventory': 'No booster remaining.',
  'not-playing': 'Boosters are unavailable after the level ends.',
  busy: 'Wait for the board to settle.',
  'invalid-target': 'Choose a settled candy to remove.',
  'unsafe-shuffle': 'The board could not be shuffled safely. No booster was used.',
}

export function GameScreen({ level, onWin, onExit, onNext, boosters = emptyBoosterInventory, onBoosterUsed }: {
  level: Level
  onWin: (result: AttemptResult) => void
  onExit: () => void
  onNext?: () => void
  boosters?: BoosterInventory
  onBoosterUsed?: (booster: BoosterId) => void
}) {
  const [snapshot, send] = useMachine(gameMachine, { input: { level, boosters } })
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
  const lastReceiptRef = useRef(0)
  const syncedBoostersRef = useRef(boosters)
  const reportedRef = useRef<number | null>(null)
  const lastTerminalRef = useRef('')
  const soundSequenceRef = useRef(-1)
  const soundAttemptRef = useRef(-1)

  useEffect(() => {
    const release = audioManager.attach()
    void audioManager.preload()
    audioManager.playMusic('music-gameplay')
    audioManager.playAmbient('ambient-loop')
    return release
  }, [])

  useEffect(() => {
    const pending = boosterReceipts.filter(receipt => receipt.sequence > lastReceiptRef.current)
    if (pending.length === 0) return
    for (const receipt of pending) {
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

  const selectedCandy = selected ? game.board[selected.index] : undefined
  const bombTarget = selected && selectedCandy?.id === selected.id && selectedCandy.special === 'bomb' ? bombTargetColor(game) : null
  const canUseBooster = game.status === 'playing' && !busy
  const toggleHammer = () => {
    if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
    setTargeting(current => current === 'hammer' ? null : 'hammer')
  }
  const activateBooster = (booster: 'shuffle' | 'extraMoves') => {
    setTargeting(null)
    send({ type: 'USE_BOOSTER', command: { booster } })
  }
  const restart = () => {
    setTargeting(null)
    audioManager.restartMusic('music-gameplay')
    audioManager.playAmbient('ambient-loop')
    send({ type: 'RESTART', seed: Date.now() })
  }
  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    setMuteWarning(!audioManager.setMuted(next))
    if (!next) audioManager.playEffect('sfx-ui-click')
  }
  const status = game.status === 'playing'
    ? targeting === 'hammer'
      ? 'Select a settled candy to remove.'
      : bombTarget
        ? `Color Bomb targets ${bombTarget} candies. Swap it with a neighbor to blast them.`
        : 'Select adjacent settled candies to swap.'
    : !terminalPresented
      ? 'Resolving...'
      : game.status === 'won'
        ? 'Level complete'
        : game.status === 'lost'
          ? 'Out of moves'
          : 'Resolution failed. Restart to retry.'

  return <main className="game">
    <h1>{level.title}</h1>
    <div className="top-actions">
      <button onClick={onExit}>Campaign</button>
      <button className="mute-toggle" aria-pressed={muted} onClick={toggleMute}>
        <span aria-hidden="true" className="sound-icon" style={{ backgroundImage: `url("${imageUrl(muted ? 'ui-sound-off' : 'ui-sound-on')}")` }} />
        Sound: {muted ? 'off' : 'on'}
      </button>
    </div>
    {muteWarning && <p role="alert">Audio preference could not be saved.</p>}
    <div className="hud"><span key={`score-${game.score}`} className="hud-value">Score: {game.score}</span><span key={`moves-${game.moves}`} className="hud-value">Moves: {game.moves}</span><span>{objectives.targetColor} candies left: {objectives.targetRemaining}</span><span>Jelly: {objectives.jellyRemaining}</span><span>Frosting: {objectives.frostingRemaining}</span><span className="hud-stars" role="img" aria-label={`Stars: ${result.stars} / 3`}><StarRating stars={result.stars} /></span></div>
    <div className="boosters" role="group" aria-label="Boosters">
      {BOOSTER_IDS.map(booster => <button key={booster} disabled={!canUseBooster || snapshot.context.boosters[booster] <= 0 || (targeting !== null && booster !== 'hammer')} aria-pressed={booster === 'hammer' ? targeting === 'hammer' : undefined} onClick={() => booster === 'hammer' ? toggleHammer() : activateBooster(booster)}><img className="booster-icon" src={imageUrl(boosterIcons[booster])} alt="" />{boosterLabels[booster]} ({snapshot.context.boosters[booster]})</button>)}
    </div>
    {targeting === 'hammer' && <p role="status">Select a settled candy to remove. Press Hammer again to cancel.</p>}
    {boosterError && <p role="alert">{rejectionMessages[boosterError]}</p>}
    <div className="board-shell">
      <PixiBoard presentation={resolution.presentation} attempt={generation} key={generation} game={game} moving={moving} selected={game.status === 'playing' && !targeting ? selected : null} onSwap={command => { if (!targeting) send({ type: 'SWAP', command }) }} onPress={reference => { if (targeting === 'hammer') { setTargeting(null); send({ type: 'USE_BOOSTER', command: { booster: 'hammer', target: reference } }) } else if (!targeting) send({ type: 'PRESS', reference }) }} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status" style={{ backgroundImage: `url("${imageUrl('ui-panel')}")` }}>
        <img className="victory-art" src={imageUrl('ui-victory')} alt="" />
        <h2>Level complete!</h2>
        <p>All objectives completed</p>
        <div className="victory-stars" role="img" aria-label={`Stars: ${result.stars} of 3`}><StarRating stars={result.stars} /></div>
        <p>Score: {result.score}</p>
        <p>2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p>
        <strong>{result.movesRemaining} moves remaining</strong>
        {onNext && <button className="next-level" onClick={onNext}>Next level</button>}
        <div><button onClick={restart}>Replay</button> <button onClick={onExit}>Campaign</button></div>
      </section>}
      {terminalPresented && game.status === 'lost' && <section className="victory defeat" role="status">
        <img className="victory-art" src={imageUrl('ui-failure')} alt="" />
        <h2>Out of moves</h2>
        <p>The objectives remain. Try this level again.</p>
        <div><button onClick={restart}>Replay</button> <button onClick={onExit}>Campaign</button></div>
      </section>}
    </div>
    <p className="game-status" role="status">{status}</p>
    <button className="restart-button" onClick={restart}>Restart</button>
    <p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
