import { type CSSProperties,useCallback, useEffect, useRef, useState } from 'react'

import { imageUrl } from '../assets/manifest'
import type { BoosterId } from '../domain/boosters'
import type { Game } from '../domain/core'
import type { AttemptResult } from '../domain/scoring'
import { GameScreen } from '../GameScreen'
import { levels } from '../levels/campaign'
import type { Level } from '../levels/schema'
import { JellyButton } from '../ui/JellyButton'
import { StarRating } from '../ui/StarRating'
import {
  clearAttempt,
  consumeBooster,
  loadAttempt,
  loadProgress,
  loadUiPreferences,
  type Progress,
  recordAttempt,
  saveProgress,
  saveUiPreferences,
} from './progress'

type TrailPoint = Readonly<{ x: number; y: number }>

const MAP_LANES = levels.map((_, index) => Math.round(50 + 23 * Math.sin(index * 0.85)))
const MAP_POINTS: readonly TrailPoint[] = levels.map((_, index) => ({ x: MAP_LANES[index]!, y: (index + 0.5) * 100 }))

function trailPath(points: readonly TrailPoint[]): string {
  const first = points[0]
  if (!first) return ''
  let path = `M ${first.x} ${first.y}`
  for (let index = 0; index < points.length - 1; index++) {
    const previous = points[Math.max(0, index - 1)]!
    const current = points[index]!
    const next = points[index + 1]!
    const following = points[Math.min(points.length - 1, index + 2)]!
    const controlA = { x: current.x + (next.x - previous.x) / 6, y: current.y + (next.y - previous.y) / 6 }
    const controlB = { x: next.x - (following.x - current.x) / 6, y: next.y - (following.y - current.y) / 6 }
    path += ` C ${controlA.x} ${controlA.y}, ${controlB.x} ${controlB.y}, ${next.x} ${next.y}`
  }
  return path
}

const MAP_TRAIL = trailPath(MAP_POINTS)

export function Overworld() {
  const [initial] = useState(() => {
    const progressLoad = loadProgress()
    const attempt = loadAttempt()
    return { ...progressLoad, attempt }
  })
  const [progress, setProgress] = useState(initial.progress)
  const [storageFailed, setStorageFailed] = useState(initial.storageFailed)
  const progressRef = useRef(progress)
  const [selected, setSelected] = useState<Level | null>(initial.attempt?.level ?? null)
  const [resumeGame, setResumeGame] = useState<Game | null>(initial.attempt?.game ?? null)
  const [preferences, setPreferences] = useState(loadUiPreferences)
  const [preferenceWarning, setPreferenceWarning] = useState(false)

  useEffect(() => {
    if (!initial.migrated) return
    const failed = !saveProgress(initial.progress)
    if (failed) queueMicrotask(() => setStorageFailed(true))
  }, [initial])

  const commit = useCallback((next: Progress) => {
    if (next === progressRef.current) return
    progressRef.current = next
    setProgress(next)
    setStorageFailed(!saveProgress(next))
  }, [])

  const onWin = useCallback((result: AttemptResult) => {
    commit(recordAttempt(progressRef.current, result))
  }, [commit])

  const onBoosterUsed = useCallback((booster: BoosterId) => {
    commit(consumeBooster(progressRef.current, booster))
  }, [commit])

  const openLevel = (level: Level) => {
    clearAttempt()
    setResumeGame(null)
    setSelected(level)
  }
  const toggleConfirmations = () => {
    const next = { ...preferences, confirmActions: !preferences.confirmActions }
    setPreferences(next)
    setPreferenceWarning(!saveUiPreferences(next))
  }
  const exitLevel = () => {
    setResumeGame(null)
    setSelected(null)
  }

  let unlockedIndex = 0
  let unlockedCount = 0
  for (let index = 0; index < levels.length; index++) {
    const previous = levels[index - 1]
    const unlocked = index === 0 || (previous !== undefined && progress.levels[previous.id]?.completed === true)
    if (unlocked) {
      unlockedIndex = index
      unlockedCount += 1
    }
  }
  const progressTrail = trailPath(MAP_POINTS.slice(0, unlockedIndex + 1))

  const nextLevel = selected ? levels[levels.findIndex(level => level.id === selected.id) + 1] : undefined
  if (selected) {
    return <GameScreen
      key={selected.id}
      level={selected}
      boosters={progress.boosters}
      initialGame={resumeGame}
      persistAttempt
      onWin={onWin}
      onBoosterUsed={onBoosterUsed}
      onExit={exitLevel}
      onNext={nextLevel ? () => { setResumeGame(null); setSelected(nextLevel) } : undefined}
    />
  }
  return <main className="game overworld">
    <h1>Candy Match</h1>
    <p className="menu-reward">Reward points: <strong>{progress.rewardPoints}</strong></p>
    <div className="menu-boosters" aria-label="Booster inventory">
      <span><img className="booster-icon" src={imageUrl('booster-hammer')} alt="" />Hammer {progress.boosters.hammer}</span>
      <span><img className="booster-icon" src={imageUrl('booster-free-switch')} alt="" />Shuffle {progress.boosters.shuffle}</span>
      <span><img className="booster-icon" src={imageUrl('booster-extra-moves')} alt="" />+3 Moves {progress.boosters.extraMoves}</span>
    </div>
    {storageFailed && <p role="alert">Progress could not be stored. This session keeps progress in memory.</p>}
    {preferenceWarning && <p role="alert">Settings could not be stored. This session keeps them in memory.</p>}
    <section className="overworld-controls" aria-label="Preferences">
      <JellyButton className={`preference-toggle${preferences.confirmActions ? ' is-on' : ''}`} aria-pressed={preferences.confirmActions} onClick={toggleConfirmations}>
        <span className="preference-dot" aria-hidden="true" />
        Confirm before actions: {preferences.confirmActions ? 'On' : 'Off'}
      </JellyButton>
      <p className="preference-hint">Ask before restarting, leaving, or spending boosters.</p>
    </section>
    <section aria-labelledby="campaign-map-heading">
      <h2 id="campaign-map-heading" className="section-heading">Campaign map</h2>
      <p className="map-progress-note">{unlockedCount} of {levels.length} levels unlocked</p>
      <div className="overworld-map-frame">
        <svg className="overworld-trail" viewBox={`0 0 100 ${levels.length * 100}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path className="trail-base" d={MAP_TRAIL} vectorEffect="non-scaling-stroke" />
          <path className="trail-progress" d={progressTrail} vectorEffect="non-scaling-stroke" />
        </svg>
        <ol className="overworld-map" aria-label={`${levels.length} campaign levels`}>
          {levels.map((level, index) => {
            const entry = progress.levels[level.id]
            const previous = levels[index - 1]
            const unlocked = index === 0 || (previous !== undefined && progress.levels[previous.id]?.completed === true)
            const state = entry?.completed ? 'completed' : unlocked ? 'available' : 'locked'
            const marker = state === 'completed' ? 'ui-level-completed' : unlocked ? 'ui-level-available' : 'ui-level-locked'
            const stars = entry?.bestStars ?? 0
            const statusText = state === 'completed'
              ? `Completed. Best score ${entry?.bestScore ?? 0}. ${stars} of 3 stars.`
              : state === 'available'
                ? 'Available.'
                : 'Locked. Complete the previous level to unlock.'
            return <li key={level.id} className="map-row" style={{ '--lane': `${MAP_LANES[index]!}%` } as CSSProperties}>
              <span className="map-node-wrap">
                <JellyButton
                  className={`map-node map-node-${state}`}
                  disabled={!unlocked}
                  aria-label={`${level.title}. ${statusText}`}
                  aria-current={state === 'available' ? 'step' : undefined}
                  onClick={() => openLevel(level)}
                >
                  <span className="map-node-marker"><img src={imageUrl(marker)} alt="" draggable={false} /></span>
                  <span className="map-node-body">
                    <span className="map-node-title">{level.title}</span>
                    <span className="map-node-meta">
                      {state === 'completed'
                        ? <>
                          <span className="map-node-stars" aria-hidden="true"><StarRating stars={stars} /></span>
                          <span className="map-node-best">Best {entry?.bestScore ?? 0}</span>
                        </>
                        : state === 'available' ? 'Play' : 'Locked'}
                    </span>
                  </span>
                </JellyButton>
              </span>
            </li>
          })}
        </ol>
      </div>
    </section>
    <a href="?evidence">Mechanical evidence workbench</a>
  </main>
}
