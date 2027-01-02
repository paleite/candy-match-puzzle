import { useEffect, useRef, useState } from 'react'

import { type ImageId } from '../assets/manifest'
import { SpriteIcon } from '../assets/SpriteIcon'
import type { Color, Game } from '../domain/core'
import { orderItemLabel } from '../domain/order-items'
import { type AttemptResult, hasExplicitObjectives, objectivesComplete, type ObjectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { StarRating } from './StarRating'

type GameHudProps = Readonly<{
  level: Level
  game: Game
  objectives: ObjectiveState
  result: AttemptResult
}>

type HudObjective = Readonly<{
  key: string
  label: string
  icon: ImageId
  remaining: number
}>

const targetIcons: Record<Color, ImageId> = {
  red: 'candy-red-normal',
  blue: 'candy-blue-normal',
  green: 'candy-green-normal',
  yellow: 'candy-yellow-normal',
  purple: 'candy-purple-normal',
  orange: 'candy-orange-normal',
}
const orderIcons: Readonly<Record<number, ImageId>> = {
  1: 'candy-red-normal',
  2: 'candy-blue-normal',
  3: 'candy-yellow-normal',
  4: 'candy-orange-normal',
  5: 'candy-purple-normal',
  6: 'candy-green-normal',
  7: 'candy-red-wrapped',
  8: 'candy-red-horizontal',
  9: 'candy-color-bomb',
  10: 'candy-red-horizontal',
  11: 'candy-red-wrapped',
  12: 'candy-color-bomb',
  13: 'candy-color-bomb',
  14: 'candy-red-wrapped',
  15: 'candy-red-wrapped',
  16: 'blocker-chocolate',
  17: 'blocker-frosting-1',
  18: 'blocker-frosting-2',
  19: 'blocker-licorice',
  20: 'candy-color-bomb',
  21: 'candy-red-fish',
}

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
  const scoreDelta = scoreFeedback?.score === game.score ? scoreFeedback.delta : 0
  const movesGain = movesFeedback?.moves === game.moves ? movesFeedback.gain : 0
  const items: HudObjective[] = []
  if (hasExplicitObjectives(level)) {
    for (const order of game.features.orders) {
      items.push({
        key: `order-${order.item}`,
        label: `${orderItemLabel(order.item)} order`,
        icon: orderIcons[order.item] ?? 'candy-color-bomb',
        remaining: order.remaining,
      })
    }
    if (level.objectives?.some(objective => objective.type === 'JELLY')) {
      items.push({ key: 'jelly', label: 'Jelly layers', icon: 'underlay-jelly-1', remaining: objectives.jellyRemaining })
    }
    if (level.objectives?.some(objective => objective.type === 'INGREDIENTS')) {
      items.push({ key: 'ingredients', label: 'Ingredients', icon: 'candy-red-fish', remaining: objectives.ingredientsRemaining ?? 0 })
    }
    if (level.objectives?.some(objective => objective.type === 'RAINBOW_RAPIDS')) {
      items.push({ key: 'rainbow-rapids', label: 'Rainbow Rapids', icon: 'candy-blue-fish', remaining: objectives.rainbowRemaining ?? 0 })
    }
  } else {
    if (level.targetCount > 0) items.push({ key: 'target', label: `${objectives.targetColor} candies`, icon: targetIcons[objectives.targetColor], remaining: objectives.targetRemaining })
    if (level.jelly.some(layers => layers > 0)) items.push({ key: 'jelly', label: 'Jelly layers', icon: 'underlay-jelly-1', remaining: objectives.jellyRemaining })
    if (level.frosting.some(layers => layers > 0)) {
      const hasTurtles = level.turtles.some(Boolean)
      items.push({
        key: 'frosting',
        label: hasTurtles ? 'Frosting and turtle shells' : 'Frosting layers',
        icon: hasTurtles ? 'blocker-turtle-2' : 'blocker-frosting-1',
        remaining: objectives.frostingRemaining,
      })
    }
  }

  return <div className={`hud${objectivesDone ? ' is-complete' : ''}`} aria-label="Level status">
     <div key={`moves-${game.moves}`} className={`hud-moves${lowMoves ? ' is-low' : ''}${movesGain > 0 ? ' is-gained' : ''}`} role="group" aria-label={`Moves remaining: ${game.moves}`}>
       <strong className="hud-number hud-value">{game.moves}</strong>
       <span className="hud-label">Moves</span>
       {movesGain > 0 && <span key={`moves-gain-${game.moves}`} className="moves-gain" aria-hidden="true">+{movesGain}</span>}
     </div>
     {game.timeRemaining !== undefined && <div className="hud-moves hud-time" role="group" aria-label={`Time remaining: ${game.timeRemaining}`}>
       <strong className="hud-number hud-value">{game.timeRemaining}</strong>
       <span className="hud-label">Time</span>
     </div>}
    <div className="hud-objectives" aria-label="Objectives">
      {items.map(item => <div key={item.key} className={`hud-objective${item.remaining === 0 ? ' is-done' : ''}`} role="group" aria-label={`${item.label}: ${item.remaining} remaining`}>
        <span className="hud-objective-art">
          <SpriteIcon id={item.icon} />
          {item.remaining === 0 && <span className="hud-check" aria-hidden="true">✓</span>}
        </span>
        <strong className="hud-objective-count hud-value">{item.remaining}</strong>
        <span className="sr-only">{item.label}</span>
      </div>)}
    </div>
    <div className="hud-score" role="group" aria-label={`Score: ${game.score}`}>
      <span className="hud-label">Score</span>
      <strong className="hud-score-value hud-value">{game.score}</strong>
      {scoreDelta > 0 && <span key={`score-delta-${game.score}`} className="score-delta" aria-hidden="true">+{scoreDelta}</span>}
    </div>
    <div className="hud-stars" role="img" aria-label={`Stars: ${result.stars} / 3`}><StarRating stars={result.stars} /></div>
  </div>
}
