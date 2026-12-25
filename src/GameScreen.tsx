import { useEffect, useRef, useState } from 'react'
import { createGame, move, size, type Board } from './domain/core'
import './game.css'
export function GameScreen() {
  const [game, setGame] = useState(() => createGame(Date.now()))
  const [board, setBoard] = useState<Board>(game.board)
  const [selected, setSelected] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
  function restart() {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    const next = createGame(Date.now())
    setGame(next)
    setBoard(next.board)
    setSelected(null)
    setBusy(false)
  }
  function press(index: number) {
    if (busy || game.status !== 'playing') return
    if (selected === null) { setSelected(index); return }
    setSelected(null)
    if (selected === index) return
    const result = move(game, selected, index)
    if (!result.frames.length) { setSelected(index); return }
    setGame(result.game)
    setBusy(true)
    let frameIndex = 0
    function advance() {
      const frame = result.frames[frameIndex++]
      if (!frame) {
        setBoard(result.game.board)
        setBusy(false)
        timer.current = null
        return
      }
      setBoard(frame)
      timer.current = setTimeout(advance, 140)
    }
    advance()
  }
  return <main className="game">
    <h1>Candy Match</h1>
    <div className="hud"><span>Moves: {game.moves}</span><span>Red candies left: {game.remaining}</span></div>
    <div className="board" style={{gridTemplateColumns: 'repeat(' + size + ', minmax(0, 1fr))'}}>
      {board.map((candy, index) => <button key={index} className={'cell ' + (selected === index ? 'selected' : '')} disabled={busy || game.status !== 'playing'} aria-label={'Row ' + (Math.floor(index / size) + 1) + ', column ' + (index % size + 1) + ', ' + (candy?.color ?? 'empty')} onClick={() => press(index)}>{candy && <span className={'candy ' + candy.color}/>}</button>)}
    </div>
    <p role="status">{busy ? 'Resolving…' : game.status === 'won' ? 'Level complete' : game.status === 'lost' ? 'Out of moves' : game.status === 'failed' ? 'Board generation failed. Restart to retry.' : 'Select two adjacent candies to swap.'}</p>
    <button onClick={restart}>Restart</button>
    <p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
