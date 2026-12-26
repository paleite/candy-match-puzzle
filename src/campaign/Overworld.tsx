import { useCallback, useState } from 'react'

import type { AttemptResult } from '../domain/scoring'
import { GameScreen } from '../GameScreen'
import { type Level,levels } from '../levels/schema'
import { completeLevel, loadProgress, saveProgress } from './progress'
export function Overworld() {
  const [progress, setProgress] = useState(loadProgress)
  const [selected, setSelected] = useState<Level | null>(null)
  const [storageFailed, setStorageFailed] = useState(false)
  const onWin = useCallback((result: AttemptResult) => {
    const next = completeLevel(progress, result.levelId)
    if (next === progress) return
    setProgress(next)
    setStorageFailed(!saveProgress(next))
  }, [progress])
  const nextLevel = selected ? levels[levels.findIndex(level => level.id === selected.id) + 1] : undefined
  if (selected) return <GameScreen key={selected.id} level={selected} onWin={onWin} onExit={() => setSelected(null)} onNext={nextLevel ? () => setSelected(nextLevel) : undefined} />
  return <main className="game">
    <h1>Candy Match</h1>
    <p>Reward points: {progress.rewardPoints}</p>
    {storageFailed && <p role="alert">Progress could not be saved.</p>}
    {levels.map((level, index) => <p key={level.id}><button disabled={index > 0 && !progress.completed.includes(levels[index - 1]?.id ?? '')} onClick={() => setSelected(level)}>{level.title}{progress.completed.includes(level.id) ? ' — Completed' : ''}</button></p>)}
    <a href="?evidence">Mechanical evidence workbench</a>
  </main>
}
