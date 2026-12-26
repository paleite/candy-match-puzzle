import { useEffect, useRef, useState } from 'react'

import type { Game } from '../domain/core'
import { type AttemptResult, objectivesComplete,type ObjectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { StarRating } from './StarRating'

type GameHudProps = Readonly<{
  level: Level
  game: Game
  objectives: ObjectiveState
  result: AttemptResult
}>

export function GameHud({ level, game, objectives, result }: GameHudProps) {
  const [scoreFeedback, setScoreFeedback] = useState<Readonly<{ score: number; delta: number }> | null>(null)
  const previousScoreRef = useRef(game.score)
  useEffect(() => {
    const change = game.score - previousScoreRef.current
    previousScoreRef.current = game.score
    if (change <= 0) {
      setScoreFeedback(null)
      return undefined
    }
    setScoreFeedback({ score: game.score, delta: change })
    const timer = window.setTimeout(() => setScoreFeedback(null), 800)
    return () => window.clearTimeout(timer)
  }, [game.score])

  const [movesFeedback, setMovesFeedback] = useState<Readonly<{ moves: number; gain: number }> | null>(null)
  const previousMovesRef = useRef(game.moves)
  useEffect(() => {
    const change = game.moves - previousMovesRef.current
    previousMovesRef.current = game.moves
    if (change <= 0) {
      setMovesFeedback(null)
      return undefined
    }
    setMovesFeedback({ moves: game.moves, gain: change })
    const timer = window.setTimeout(() => setMovesFeedback(null), 800)
    return () => window.clearTimeout(timer)
  }, [game.moves])

  const objectivesDone = objectivesComplete(objectives)
  const lowMoves = game.status === 'playing' && game.moves <= 3
  const showTarget = level.targetCount > 0
  const showJelly = level.jelly.some(layers => layers > 0)
  const showFrosting = level.frosting.some(layers => layers > 0)
  const scoreDelta = scoreFeedback?.score === game.score ? scoreFeedback.delta : 0
  const movesGain = movesFeedback?.moves === game.moves ? movesFeedback.gain : 0

  return <div className={`hud${objectivesDone ? ' is-complete' : ''}`}>
    <span key={`score-${game.score}`} className="hud-chip hud-score hud-value">
      Score: <strong>{game.score}</strong>
      {scoreDelta > 0 && <span key={`score-delta-${game.score}`} className="score-delta" aria-hidden="true">+{scoreDelta}</span>}
    </span>
    <span key={`moves-${game.moves}`} className={`hud-chip hud-moves hud-value${lowMoves ? ' is-low' : ''}${movesGain > 0 ? ' is-gained' : ''}`}>
      Moves: <strong>{game.moves}</strong>
      {movesGain > 0 && <span key={`moves-gain-${game.moves}`} className="moves-gain" aria-hidden="true">+{movesGain}</span>}
      {lowMoves && <span className="hud-low-tag">Low moves</span>}
    </span>
    {showTarget && <span key={`target-${objectives.targetRemaining}`} className={`hud-chip hud-objective hud-value${objectives.targetRemaining === 0 ? ' is-complete' : ''}`}>
      {objectives.targetColor} candies left: <strong>{objectives.targetRemaining}</strong>
      {objectives.targetRemaining === 0 && <><span className="hud-check" aria-hidden="true">✓</span><span className="sr-only"> complete</span></>}
    </span>}
    {showJelly && <span key={`jelly-${objectives.jellyRemaining}`} className={`hud-chip hud-objective hud-value${objectives.jellyRemaining === 0 ? ' is-complete' : ''}`}>
      Jelly: <strong>{objectives.jellyRemaining}</strong>
      {objectives.jellyRemaining === 0 && <><span className="hud-check" aria-hidden="true">✓</span><span className="sr-only"> complete</span></>}
    </span>}
    {showFrosting && <span key={`frosting-${objectives.frostingRemaining}`} className={`hud-chip hud-objective hud-value${objectives.frostingRemaining === 0 ? ' is-complete' : ''}`}>
      Frosting: <strong>{objectives.frostingRemaining}</strong>
      {objectives.frostingRemaining === 0 && <><span className="hud-check" aria-hidden="true">✓</span><span className="sr-only"> complete</span></>}
    </span>}
    {objectivesDone && game.status === 'playing' && <span className="hud-chip hud-objectives-done" aria-hidden="true">Objectives complete!</span>}
    <span className="hud-stars" role="img" aria-label={`Stars: ${result.stars} / 3`}><StarRating stars={result.stars} /></span>
  </div>
}
