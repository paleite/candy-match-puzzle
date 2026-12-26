import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import {
  BOOSTER_IDS,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
} from './domain/boosters'
import type { Game } from './domain/core'
import { type AttemptResult,attemptResult, objectiveState } from './domain/scoring'
import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

const boosterLabels: Record<BoosterId, string> = { hammer: 'Hammer', shuffle: 'Shuffle', extraMoves: '+3 Moves' }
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
  const { resolution, selected, generation, boosterReceipt, boosterError } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const objectives = objectiveState(game)
  const result = attemptResult(game)
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const [targeting, setTargeting] = useState<BoosterId | null>(null)
  const reportedRef = useRef<number | null>(null)
  const lastReceiptRef = useRef(0)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)

  useEffect(() => {
    if (!boosterReceipt || boosterReceipt.sequence <= lastReceiptRef.current) return
    lastReceiptRef.current = boosterReceipt.sequence
    onBoosterUsed?.(boosterReceipt.booster)
  }, [boosterReceipt, onBoosterUsed])

  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, 140)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])

  useEffect(() => {
    if (game.status !== 'won' || reportedRef.current === generation) return
    reportedRef.current = generation
    onWin(attemptResult(game))
  }, [game, generation, onWin])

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
    send({ type: 'RESTART', seed: Date.now() })
  }
  const status = game.status === 'playing'
    ? targeting === 'hammer'
      ? 'Select a settled candy to remove. Press Hammer again to cancel.'
      : 'Select adjacent settled candies to swap.'
    : !terminalPresented
      ? 'Resolving...'
      : game.status === 'won'
        ? 'Level complete'
        : game.status === 'lost'
          ? 'Out of moves'
          : 'Resolution failed. Restart to retry.'

  return <main className="game">
    <h1>{level.title}</h1><button onClick={onExit}>Campaign</button>
    <div className="hud"><span>Score: {game.score}</span><span>Moves: {game.moves}</span><span>{objectives.targetColor} candies left: {objectives.targetRemaining}</span><span>Jelly: {objectives.jellyRemaining}</span><span>Frosting: {objectives.frostingRemaining}</span><span>Stars: {result.stars} / 3</span></div>
    <div className="boosters" role="group" aria-label="Boosters">
      {BOOSTER_IDS.map(booster => <button key={booster} disabled={!canUseBooster || snapshot.context.boosters[booster] <= 0 || (targeting !== null && booster !== 'hammer')} aria-pressed={booster === 'hammer' ? targeting === 'hammer' : undefined} onClick={() => booster === 'hammer' ? toggleHammer() : activateBooster(booster)}>{boosterLabels[booster]} ({snapshot.context.boosters[booster]})</button>)}
    </div>
    {boosterError && <p role="alert">{rejectionMessages[boosterError]}</p>}
    <div className="board-shell">
      <PixiBoard key={generation} presentation={resolution.presentation} attempt={generation} game={game} moving={moving} selected={game.status === 'playing' && !targeting ? selected : null} onSwap={command => { if (!targeting) send({ type: 'SWAP', command }) }} onPress={reference => { if (targeting === 'hammer') { setTargeting(null); send({ type: 'USE_BOOSTER', command: { booster: 'hammer', target: reference } }) } else if (!targeting) send({ type: 'PRESS', reference }) }} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status"><h2>Level complete!</h2><p>All objectives completed</p><p>Stars: {result.stars} of 3</p><p>Score: {result.score}</p><p>2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p><strong>{result.movesRemaining} moves remaining</strong>{onNext && <button className="next-level" onClick={onNext}>Next level</button>}<div><button onClick={restart}>Replay</button> <button onClick={onExit}>Campaign</button></div></section>}
    </div>
    <p role="status">{status}</p>
    <button onClick={restart}>Restart</button><p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
