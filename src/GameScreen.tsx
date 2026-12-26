import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import type { Game } from './domain/core'
import { type AttemptResult,attemptResult, objectiveState } from './domain/scoring'
import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

export function GameScreen({ level, onWin, onExit, onNext }: { level: Level; onWin: (result: AttemptResult) => void; onExit: () => void; onNext?: () => void }) {
  const [snapshot, send] = useMachine(gameMachine, { input: level })
  const { resolution, selected, generation } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const objectives = objectiveState(game)
  const result = attemptResult(game)
  const reportedRef = useRef<number | null>(null)
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)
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
  const status = game.status === 'playing'
    ? 'Select adjacent settled candies to swap.'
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
    <div className="board-shell">
      <PixiBoard key={generation} presentation={resolution.presentation} attempt={generation} game={game} moving={moving} selected={game.status === 'playing' ? selected : null} onSwap={command => send({ type: 'SWAP', command })} onPress={reference => send({ type: 'PRESS', reference })} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status"><h2>Level complete!</h2><p>All objectives completed</p><p>Stars: {result.stars} of 3</p><p>Score: {result.score}</p><p>2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p><strong>{result.movesRemaining} moves remaining</strong>{onNext && <button className="next-level" onClick={onNext}>Next level</button>}<div><button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Replay</button> <button onClick={onExit}>Campaign</button></div></section>}
    </div>
    <p role="status">{status}</p>
    <button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Restart</button><p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
