import { type CSSProperties,useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { SpriteIcon } from '../assets/SpriteIcon'
import { audioManager } from '../audio/audio-manager'
import type { BoosterId } from '../domain/boosters'
import type { Game } from '../domain/core'
import type { AttemptResult } from '../domain/scoring'
import { GameScreen } from '../GameScreen'
import { levels } from '../levels/campaign'
import { createDebugGame, DEBUG_LEVELS, type DebugLevel } from '../levels/debug'
import type { Level } from '../levels/schema'
import { getReferenceDebugLevel, REFERENCE_DEBUG_LEVELS } from '../reference/levels'
import { ReferenceDebugScreen } from '../reference/ReferenceDebugScreen'
import type { ReferenceDebugLevel } from '../reference/types'
import { JellyButton } from '../ui/JellyButton'
import { StarRating } from '../ui/StarRating'
import {
  type AttemptReplay,
  clearAttempt,
  consumeBooster,
  loadAttempt,
  loadProgress,
  type Progress,
  recordAttempt,
  saveProgress,
} from './progress'
import { ReplayExportDialog } from './ReplayExportDialog'
import {
  appendWinningReplay,
  buildReplayExport,
  loadWinningReplays,
  saveWinningReplays,
  type WinningReplay,
} from './replays'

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
    const replayLoad = loadWinningReplays()
    return { ...progressLoad, attempt, replayLoad }
  })
  const [progress, setProgress] = useState(initial.progress)
  const [storageFailed, setStorageFailed] = useState(initial.storageFailed)
  const progressRef = useRef(progress)
  const [replays, setReplays] = useState<readonly WinningReplay[]>(initial.replayLoad.replays)
  const replaysRef = useRef(replays)
  const [replayStorageFailed, setReplayStorageFailed] = useState(initial.replayLoad.storageFailed)
  const [replayExportNotice, setReplayExportNotice] = useState('')
  const [replayFallback, setReplayFallback] = useState<string | null>(null)
  const [selected, setSelected] = useState<Level | null>(initial.attempt?.level ?? null)
  const [resumeGame, setResumeGame] = useState<Game | null>(initial.attempt?.game ?? null)
  const [resumeReplay, setResumeReplay] = useState<AttemptReplay | null>(initial.attempt?.replay ?? null)
  const [debug, setDebug] = useState<DebugLevel | null>(null)
  const [referenceDebug, setReferenceDebug] = useState<ReferenceDebugLevel | null>(() => {
    if (typeof window === 'undefined') return null
    const params = new URLSearchParams(window.location.search)
    const id = params.get('reference-debug') ?? params.get('debug')
    return id ? getReferenceDebugLevel(id) ?? null : null
  })
  const mapFrameRef = useRef<HTMLDivElement>(null)
  const mapScrollRef = useRef(0)
  const playedLevelRef = useRef<string | null>(initial.attempt?.level.id ?? null)
  const wonLevelRef = useRef<string | null>(null)
  const returnTokenRef = useRef(0)
  const [mapReturn, setMapReturn] = useState<Readonly<{ token: number; targetId: string | null; scrollTop: number }> | null>(null)
  const ignoreWin = useCallback(() => undefined, [])
  const ignoreBooster = useCallback(() => undefined, [])

  useEffect(() => {
    audioManager.playMusic('music-gameplay')
    audioManager.playAmbient('ambient-loop')
  }, [])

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

  const onWin = useCallback((result: AttemptResult, replay?: WinningReplay) => {
    wonLevelRef.current = result.levelId
    commit(recordAttempt(progressRef.current, result))
    if (!replay) return
    const nextReplays = appendWinningReplay(replaysRef.current, replay)
    replaysRef.current = nextReplays
    setReplays(nextReplays)
    setReplayStorageFailed(!saveWinningReplays(nextReplays))
  }, [commit])

  const onBoosterUsed = useCallback((booster: BoosterId) => {
    commit(consumeBooster(progressRef.current, booster))
  }, [commit])

  const openLevel = (level: Level) => {
    mapScrollRef.current = mapFrameRef.current?.scrollTop ?? mapScrollRef.current
    playedLevelRef.current = level.id
    wonLevelRef.current = null
    clearAttempt()
    setResumeGame(null)
    setResumeReplay(null)
    setDebug(null)
    setReferenceDebug(null)
    setSelected(level)
    setReplayExportNotice('')
    setReplayFallback(null)
  }
  const openDebug = (debugLevel: DebugLevel) => {
    mapScrollRef.current = mapFrameRef.current?.scrollTop ?? mapScrollRef.current
    playedLevelRef.current = null
    wonLevelRef.current = null
    clearAttempt()
    setResumeGame(null)
    setResumeReplay(null)
    setSelected(null)
    setDebug(debugLevel)
    setReferenceDebug(null)
  }
  const openReferenceDebug = (referenceLevel: ReferenceDebugLevel) => {
    mapScrollRef.current = mapFrameRef.current?.scrollTop ?? mapScrollRef.current
    playedLevelRef.current = null
    wonLevelRef.current = null
    clearAttempt()
    setResumeGame(null)
    setResumeReplay(null)
    setSelected(null)
    setDebug(null)
    setReferenceDebug(referenceLevel)
  }
  const exitLevel = () => {
    const index = playedLevelRef.current ? levels.findIndex(level => level.id === playedLevelRef.current) : -1
    const played = index >= 0 ? levels[index] : undefined
    let targetId = played?.id ?? null
    if (played && wonLevelRef.current === played.id) {
      const next = levels[index + 1]
      if (next && progressRef.current.levels[played.id]?.completed) targetId = next.id
    }
    setResumeGame(null)
    setResumeReplay(null)
    setSelected(null)
    setDebug(null)
    setReferenceDebug(null)
    wonLevelRef.current = null
    returnTokenRef.current += 1
    setMapReturn({ token: returnTokenRef.current, targetId, scrollTop: mapScrollRef.current })
  }
  const advanceToLevel = (nextLevel: Level) => {
    playedLevelRef.current = nextLevel.id
    wonLevelRef.current = null
    setResumeGame(null)
    setResumeReplay(null)
    setSelected(nextLevel)
  }
  const exportReplays = async () => {
    const current = replaysRef.current
    if (current.length === 0) {
      setReplayExportNotice('No winning replays recorded yet. Win a campaign level to record one.')
      return
    }
    const text = buildReplayExport(current)
    try {
      const clipboard: Clipboard = navigator.clipboard
      if (typeof clipboard.writeText !== 'function') throw new Error('Clipboard unavailable')
      await clipboard.writeText(text)
      setReplayFallback(null)
      setReplayExportNotice(`Copied ${current.length} winning replay${current.length === 1 ? '' : 's'} to clipboard.`)
    } catch {
      setReplayFallback(text)
      setReplayExportNotice('Clipboard unavailable. Copy the replay JSON from the dialog.')
    }
  }

  useLayoutEffect(() => {
    if (selected || debug || referenceDebug || !mapReturn) return
    const frame = mapFrameRef.current
    if (!frame) return
    frame.scrollTop = mapReturn.scrollTop
    if (mapReturn.targetId) {
      const node = frame.querySelector<HTMLButtonElement>(`button[data-level-id="${mapReturn.targetId}"]`)
      if (node) {
        node.focus({ preventScroll: true })
        const frameRect = frame.getBoundingClientRect()
        const nodeRect = node.getBoundingClientRect()
        const margin = 10
        if (nodeRect.top < frameRect.top + margin || nodeRect.bottom > frameRect.bottom - margin) {
          node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          const settled = node.getBoundingClientRect()
          if (settled.bottom > frameRect.bottom - margin) frame.scrollTop += settled.bottom - (frameRect.bottom - margin)
          else if (settled.top < frameRect.top + margin) frame.scrollTop -= frameRect.top + margin - settled.top
        }
      }
    }
    setMapReturn(null)
  }, [debug, mapReturn, referenceDebug, selected])

  const replayStatus = replayExportNotice || (replays.length > 0
    ? `${replays.length} winning replay${replays.length === 1 ? '' : 's'} recorded.`
    : '')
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
  if (referenceDebug) {
    return <ReferenceDebugScreen key={referenceDebug.id} level={referenceDebug} onExit={exitLevel} />
  }
  if (debug) {
    return <GameScreen
      key={debug.id}
      level={debug.level}
      boosters={debug.boosters}
      initialGame={createDebugGame(debug)}
      restartGame={seed => createDebugGame(debug, seed)}
      onWin={ignoreWin}
      onBoosterUsed={ignoreBooster}
      onExit={exitLevel}
    />
  }
  if (selected) {
    return <GameScreen
      key={selected.id}
      level={selected}
      boosters={progress.boosters}
      initialGame={resumeGame}
      initialReplay={resumeReplay}
      persistAttempt
      onWin={onWin}
      onBoosterUsed={onBoosterUsed}
      onExit={exitLevel}
      onNext={nextLevel ? () => advanceToLevel(nextLevel) : undefined}
      onRestart={() => { wonLevelRef.current = null; setResumeGame(null); setResumeReplay(null) }}
    />
  }
  return <main className="game overworld">
    <h1>Candy Match</h1>
    <div className="menu-tools">
      <p className="menu-reward">Reward points: <strong>{progress.rewardPoints}</strong></p>
      <JellyButton className="export-replays" title={`${replays.length} winning replay${replays.length === 1 ? '' : 's'} stored`} onClick={() => { void exportReplays() }}>Export replays</JellyButton>
    </div>
    <div className="menu-boosters" aria-label="Booster inventory">
      <span><SpriteIcon id="booster-hammer" className="booster-icon" />Hammer {progress.boosters.hammer}</span>
      <span><SpriteIcon id="booster-free-switch" className="booster-icon" />Shuffle {progress.boosters.shuffle}</span>
      <span><SpriteIcon id="booster-extra-moves" className="booster-icon" />+3 Moves {progress.boosters.extraMoves}</span>
    </div>
    {storageFailed && <p role="alert">Progress could not be stored. This session keeps progress in memory.</p>}
    {replayStorageFailed && <p role="alert">Winning replays could not be stored or loaded. This session keeps new replays in memory.</p>}
    <p className="replay-export-status" role="status">{replayStatus}</p>
    <section aria-labelledby="campaign-map-heading">
      <h2 id="campaign-map-heading" className="section-heading">Campaign map</h2>
      <p className="map-progress-note">{unlockedCount} of {levels.length} levels unlocked</p>
      <div ref={mapFrameRef} className="overworld-map-frame" style={{ '--map-levels': levels.length } as CSSProperties}>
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
                  data-level-id={level.id}
                  aria-label={`${level.title}. ${statusText}`}
                  aria-current={state === 'available' ? 'step' : undefined}
                  onClick={() => openLevel(level)}
                >
                  <span className="map-node-marker"><SpriteIcon id={marker} /></span>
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
    <details className="debug-levels">
      <summary>Debug power-up levels</summary>
      <div className="debug-level-grid">
        {DEBUG_LEVELS.map(debugLevel => <JellyButton
          key={debugLevel.id}
          className="debug-level-button"
          onClick={() => openDebug(debugLevel)}
          aria-label={`${debugLevel.level.title}. ${debugLevel.description}`}
        >
          <span className="debug-level-label">{debugLevel.label}</span>
          <span className="debug-level-description">{debugLevel.description}</span>
        </JellyButton>)}
      </div>
    </details>
    <details className="debug-levels">
      <summary>Reference feature debug levels</summary>
      <div className="debug-level-grid">
        {REFERENCE_DEBUG_LEVELS.map(referenceLevel => <JellyButton
          key={referenceLevel.id}
          className="debug-level-button"
          onClick={() => openReferenceDebug(referenceLevel)}
          aria-label={`${referenceLevel.title}. ${referenceLevel.description}`}
        >
          <span className="debug-level-label">{referenceLevel.title}</span>
          <span className="debug-level-description">{referenceLevel.description}</span>
        </JellyButton>)}
      </div>
    </details>
    {replayFallback && <ReplayExportDialog text={replayFallback} onClose={() => setReplayFallback(null)} />}
  </main>
}
