import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { ArtPreloadGate } from './assets/ArtPreloadGate'
import { audioManager } from './audio/audio-manager'
import { Overworld } from './campaign/Overworld'
import { LevelEditor } from './editor/LevelEditor'
import { type Evidence,EvidenceListSchema, missingRules } from './evidence'
import { installPageLifecycle } from './lifecycle/page-lifecycle'
import { registerServiceWorker } from './pwa/register'
import { UpdatePrompt } from './pwa/UpdatePrompt'
function App() {
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [variant, setVariant] = useState('')
  const [error, setError] = useState('')
  const missing = missingRules(evidence, variant)
  return <main style={{maxWidth: 760, margin: '2rem auto', fontFamily: 'system-ui', padding: 16}}>
    <h1>Mechanical evidence workbench</h1>
    <label>Client variant <input value={variant} onChange={event => setVariant(event.target.value)} /></label>
    <p><label>Import evidence JSON <input type="file" accept="application/json,.json" onChange={event => {
      const file = event.target.files?.[0]
      if (!file) return
      void (async () => {
        try {
          const parsed = EvidenceListSchema.parse(JSON.parse(await file.text()))
          setEvidence(parsed)
          setError('')
        } catch (failure) { setError(String(failure)) }
      })()
    }} /></label></p>
    {error && <p role="alert">{error}</p>}
    <p>{missing.length} rule groups lack approved evidence for this variant.</p>
    <ul>{missing.map(ruleId => <li key={ruleId}>{ruleId}</li>)}</ul>
    <p>Evidence coverage is not proof of parity. Review all discriminating cases before enabling gameplay.</p>
  </main>
}
function Root() {
  const params = new URLSearchParams(location.search)
  const evidence = params.has('evidence')
  const screen = params.has('editor') ? <LevelEditor /> : <Overworld />
  useEffect(() => {
    if (evidence) return undefined
    const release = audioManager.attach()
    void audioManager.preload()
    return release
  }, [evidence])
  return (
    <>
      <div className="ambient-backdrop" aria-hidden="true" />
      {evidence ? <App /> : <ArtPreloadGate>{screen}</ArtPreloadGate>}
      <UpdatePrompt />
    </>
  )
}
installPageLifecycle()
registerServiceWorker()
const root = document.getElementById('root')
if (!root) throw new Error('Missing root element')
createRoot(root).render(<Root />)
