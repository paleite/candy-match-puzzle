import { useMachine } from '@xstate/react'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'
import './game.css'
export function GameScreen() {
  const [snapshot, send] = useMachine(gameMachine)
  const { game, frames, selected, revision } = snapshot.context
  const busy = !snapshot.matches('ready')
  return <main className="game">
    <h1>Candy Match</h1>
    <div className="hud"><span>Moves: {game.moves}</span><span>Red candies left: {game.remaining}</span></div>
    <PixiBoard board={game.board} frames={frames} selected={selected} revision={revision} onSwap={(first, second) => send({ type: 'SWAP', first, second })} onPress={index => send({ type: 'PRESS', index })} onPresented={completedRevision => send({ type: 'PRESENTED', revision: completedRevision })} />
    <p role="status">{busy ? 'Resolving…' : game.status === 'won' ? 'Level complete' : game.status === 'lost' ? 'Out of moves' : game.status === 'failed' ? 'Board generation failed. Restart to retry.' : 'Select two adjacent candies to swap.'}</p>
    <button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Restart</button>
    <p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
