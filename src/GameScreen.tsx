import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect } from 'react'

import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'
export function GameScreen({ level, onWin, onExit, onNext }: { level: Level; onWin: (id: string) => void; onExit: () => void; onNext?: () => void }) {
  const [snapshot, send] = useMachine(gameMachine, { input: level })
  const { resolution, selected, generation } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, 140)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])
  useEffect(() => { if (game.status === 'won') onWin(level.id) }, [game.status, level.id, onWin])
  return <main className="game">
    <h1>{level.title}</h1><button onClick={onExit}>Campaign</button>
    <div className="hud"><span>Moves: {game.moves}</span><span>{level.targetColor} candies left: {game.remaining}</span><span>Jelly: {game.jelly.reduce((sum, layers) => sum + layers, 0)}</span><span>Frosting: {game.frosting.reduce((sum, layers) => sum + layers, 0)}</span></div>
    <div className="board-shell"><PixiBoard presentation={resolution.presentation} key={generation} game={game} moving={moving} selected={game.status === 'playing' ? selected : null} onSwap={command => send({ type: 'SWAP', command })} onPress={reference => send({ type: 'PRESS', reference })} />
    {game.status === 'won' && <section className="victory" role="status"><h2>Level complete!</h2><p>All objectives completed</p><strong>{game.moves} moves remaining</strong>{onNext && <button className="next-level" onClick={onNext}>Next level</button>}<div><button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Replay</button> <button onClick={onExit}>Campaign</button></div></section>}</div>
    <p role="status">{game.status === 'won' ? 'Level complete' : game.status === 'lost' ? 'Out of moves' : game.status === 'failed' ? 'Resolution failed. Restart to retry.' : 'Select adjacent settled candies to swap.'}</p>
    <button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Restart</button><p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
