import { useEffect, useMemo, useRef, useState } from 'react'

import empty1 from '../assets/awards/empty-1.webp?inline'
import empty2 from '../assets/awards/empty-2.webp?inline'
import empty3 from '../assets/awards/empty-3.webp?inline'
import filled1 from '../assets/awards/filled-1.webp?inline'
import filled2 from '../assets/awards/filled-2.webp?inline'
import filled3 from '../assets/awards/filled-3.webp?inline'
import type { StarCount } from '../domain/scoring'
import type { StarThresholds } from '../levels/schema'
import { VICTORY_STAR_LAYOUT, victoryStarStyle } from './victory-star-layout'

const awardImages = [
  { empty: empty1, filled: filled1 },
  { empty: empty2, filled: filled2 },
  { empty: empty3, filled: filled3 },
] as const

const SCORE_COUNT_START_MS = 260
const SCORE_COUNT_DURATION_MS = 1400
const STAR_MIN_STAGGER_MS = 260

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

function starActivationTimes(score: number, stars: StarCount, thresholds: StarThresholds): readonly number[] {
  const crossing = (threshold: number): number => {
    if (score <= 0) return SCORE_COUNT_START_MS
    const ratio = Math.min(1, Math.max(0, threshold / score))
    const progress = 1 - Math.cbrt(1 - ratio)
    return SCORE_COUNT_START_MS + progress * SCORE_COUNT_DURATION_MS
  }
  const secondStar = thresholds.length === 3 ? thresholds[1] : thresholds[0]
  const thirdStar = thresholds.length === 3 ? thresholds[2] : thresholds[1]
  const times = [SCORE_COUNT_START_MS]
  if (stars >= 2) times.push(Math.max(crossing(secondStar), times[0]! + STAR_MIN_STAGGER_MS))
  if (stars >= 3) times.push(Math.max(crossing(thirdStar), times[1]! + STAR_MIN_STAGGER_MS))
  return times
}

export function VictoryAward({ score, stars, thresholds }: {
  score: number
  stars: StarCount
  thresholds: StarThresholds
}) {
  const instant = useMemo(() => prefersReducedMotion(), [])
  const [displayedScore, setDisplayedScore] = useState<number>(instant ? score : 0)
  const [litStars, setLitStars] = useState<number>(instant ? stars : 0)
  const animationRef = useRef<number | null>(null)
  const activationTimes = useMemo(() => starActivationTimes(score, stars, thresholds), [score, stars, thresholds])
  const countEnd = SCORE_COUNT_START_MS + SCORE_COUNT_DURATION_MS

  useEffect(() => {
    if (instant) return

    let cancelled = false
    const started = performance.now()

    const tick = (now: number) => {
      if (cancelled) return
      const elapsed = now - started
      const progress = Math.min(1, Math.max(0, (elapsed - SCORE_COUNT_START_MS) / SCORE_COUNT_DURATION_MS))
      setDisplayedScore(Math.round(score * easeOutCubic(progress)))
      const lit = activationTimes.reduce((count, time) => count + (elapsed >= time ? 1 : 0), 0)
      setLitStars(lit)

      if (elapsed >= countEnd && lit >= stars) {
        setDisplayedScore(score)
        setLitStars(stars)
        animationRef.current = null
        return
      }
      animationRef.current = requestAnimationFrame(tick)
    }

    animationRef.current = requestAnimationFrame(tick)
    return () => {
      cancelled = true
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current)
    }
  }, [activationTimes, countEnd, instant, score, stars])

  return <>
    <div className="victory-stars" role="img" aria-label={`Stars: ${stars} of 3`}>
      {VICTORY_STAR_LAYOUT.map((slot, index) => (
        <span
          key={slot.x}
          className={`victory-star victory-star-${index + 1}${index < litStars ? ' is-lit' : ''}`}
          data-star={index + 1}
          style={victoryStarStyle(slot)}
        >
          <img className="sprite" alt="" src={index < litStars ? awardImages[index]!.filled : awardImages[index]!.empty} />
        </span>
      ))}
    </div>
    <p className="result-score" aria-label={`Score: ${score}`}>
      <span aria-hidden="true">Score</span>
      <span className="result-score-value" aria-hidden="true">{displayedScore.toLocaleString('en-US')}</span>
    </p>
  </>
}
