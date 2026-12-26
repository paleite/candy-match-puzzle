import { useCallback, useEffect, useRef, useState } from 'react'

import { imageUrl } from '../assets/manifest'
import type { BoosterId } from '../domain/boosters'
import type { AttemptResult } from '../domain/scoring'
import { GameScreen } from '../GameScreen'
import { levels } from '../levels/campaign'
import type { Level } from '../levels/schema'
import { consumeBooster, loadProgress, type Progress, recordAttempt, saveProgress } from './progress'

export function Overworld() {
  const [initial] = useState(loadProgress)
  const [progress, setProgress] = useState(initial.progress)
  const [storageFailed, setStorageFailed] = useState(initial.storageFailed)
  const progressRef = useRef(progress)
  const [selected, setSelected] = useState<Level | null>(null)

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

  const nextLevel = selected ? levels[levels.findIndex(level => level.id === selected.id) + 1] : undefined
  if (selected) {
    return <GameScreen
      key={selected.id}
      level={selected}
      boosters={progress.boosters}
      onWin={onWin}
      onBoosterUsed={onBoosterUsed}
      onExit={() => setSelected(null)}
      onNext={nextLevel ? () => setSelected(nextLevel) : undefined}
    />
  }
  return <main className="game">
    <h1>Candy Match</h1>
    <p className="menu-reward">Reward points: <strong>{progress.rewardPoints}</strong></p>
    <div className="menu-boosters" aria-label="Booster inventory">
      <span><img className="booster-icon" src={imageUrl('booster-hammer')} alt="" />Hammer {progress.boosters.hammer}</span>
      <span><img className="booster-icon" src={imageUrl('booster-free-switch')} alt="" />Shuffle {progress.boosters.shuffle}</span>
      <span><img className="booster-icon" src={imageUrl('booster-extra-moves')} alt="" />+3 Moves {progress.boosters.extraMoves}</span>
    </div>
    {storageFailed && <p role="alert">Progress could not be stored. This session keeps progress in memory.</p>}
    <div className="level-list">
      {levels.map((level, index) => {
        const entry = progress.levels[level.id]
        const previous = levels[index - 1]
        const unlocked = index === 0 || (previous !== undefined && progress.levels[previous.id]?.completed === true)
        const marker = entry?.completed ? 'ui-level-completed' : unlocked ? 'ui-level-available' : 'ui-level-locked'
        return <p key={level.id}><button className="level-button" disabled={!unlocked} onClick={() => setSelected(level)}><img className="level-marker" src={imageUrl(marker)} alt="" />{level.title}{entry?.completed ? ` — Completed | Best ${entry.bestScore} | Stars ${entry.bestStars}/3` : ''}</button></p>
      })}
    </div>
    <a href="?evidence">Mechanical evidence workbench</a>
  </main>
}
