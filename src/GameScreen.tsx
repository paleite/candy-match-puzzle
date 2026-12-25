import { useEffect } from 'react'
import type { Level } from './levels/schema'
import { useMachine } from '@xstate/react'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'
import './game.css'
export function GameScreen({ level, onWin, onExit }: { level: Level; onWin: (id: string) => void; onExit: () => void }) {
  const [snapshot, send] = useMachine(gameMachine, { input: level })
  const { game, frames, selected, revision } = snapshot.context
  const busy = !snapshot.matches('ready')
  useEffect(() => { if (!busy && game.status === 'won') onWin(level.id) }, [busy, game.status, level.id, onWin])
  return <main className="game">
    <h1>{level.title}</h1>
    <button onClick={onExit}>Campaign</button>
    <div className="hud"><span>Moves: {game.moves}</span><span>{level.targetColor} candies left: {game.remaining}</span>{level.jelly.some(Boolean) && <span>Jelly layers: {game.jelly.reduce((sum, layers) => sum + layers, 0)}</span>}{level.frosting.some(Boolean) && <span>Frosting: {game.frosting.reduce((sum, layers) => sum + layers, 0)}</span>}</div>
    <PixiBoard playable={level.topology.playable} jelly={game.jelly} frosting={game.frosting} chocolate={game.chocolate} overlay={game.overlay} board={game.board} frames={frames} selected={selected} revision={revision} onSwap={(first, second) => send({ type: 'SWAP', first, second })} onPress={index => send({ type: 'PRESS', index })} onPresented={completedRevision => send({ type: 'PRESENTED', revision: completedRevision })} />
    <p role="status">{busy ? 'Resolving…' : game.status === 'won' ? 'Level complete' : game.status === 'lost' ? 'Out of moves' : game.status === 'failed' ? 'Board generation failed. Restart to retry.' : 'Select two adjacent candies to swap.'}</p>
    <button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Restart</button>
    <p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
