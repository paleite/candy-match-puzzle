import type { Resolution } from './resolution'

export type WaveOrigin = 'command' | 'match' | 'wrapped'

export type MatchWave = Readonly<{
  id: number
  origin: WaveOrigin
  activatedIds: ReadonlySet<number>
}>

export type WaveState = Readonly<{
  nextId: number
  activeId: number | null
  waves: ReadonlyMap<number, MatchWave>
}>

export function emptyWaveState(): WaveState {
  return { nextId: 1, activeId: null, waves: new Map() }
}

export function startWave(state: Resolution, origin: WaveOrigin): { state: Resolution; wave: MatchWave } {
  const id = state.wave.nextId
  const wave: MatchWave = { id, origin, activatedIds: new Set() }
  return { state: { ...state, wave: { nextId: id + 1, activeId: id, waves: new Map([[id, wave]]) } }, wave }
}

export function activeWave(state: Resolution): MatchWave {
  const id = state.wave.activeId
  const wave = id === null ? undefined : state.wave.waves.get(id)
  if (!wave) throw new Error('No active match wave')
  return wave
}

export function storeWave(state: Resolution, wave: MatchWave): Resolution {
  const waves = new Map(state.wave.waves)
  waves.set(wave.id, wave)
  return { ...state, wave: { ...state.wave, waves } }
}

export function clearWaves(state: Resolution): Resolution {
  return { ...state, wave: { nextId: state.wave.nextId, activeId: null, waves: new Map() } }
}
