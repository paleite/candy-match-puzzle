import { useState } from 'react'

import { GameScreen } from '../GameScreen'
import { type Level,levels, LevelSchema } from '../levels/schema'
import { simulate } from '../simulation/simulator'
export function LevelEditor() {
  const [source, setSource] = useState(JSON.stringify(levels[0], null, 2))
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Level | null>(null)
  const [result, setResult] = useState<ReturnType<typeof simulate> | null>(null)
  function readLevel() {
    try { const level = LevelSchema.parse(JSON.parse(source)); setError(''); return level }
    catch (failure) { setError(String(failure)); return null }
  }
  if (preview) return <GameScreen level={preview} onWin={() => {}} onExit={() => setPreview(null)} />
  return <main className="game">
    <h1>Level editor</h1>
    <textarea aria-label="Level JSON" rows={20} style={{ width: '100%' }} value={source} onChange={event => { setSource(event.target.value); setResult(null) }} />
    <button onClick={() => { const level = readLevel(); if (level) setPreview(level) }}>Playtest</button>
    <button onClick={() => { const level = readLevel(); if (level) setResult(simulate(level, 10)) }}>Simulate 10 seeds</button>
    {error && <pre role="alert">{error}</pre>}
    {result && <pre>{JSON.stringify(result, null, 2)}</pre>}
    <p><a href="?">Campaign</a></p>
  </main>
}
