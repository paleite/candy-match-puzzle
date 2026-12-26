import type { Board, Game } from './core'
import type { Resolution } from './resolution'

export type WaveOrigin = 'command' | 'match'

export type MatchWave = Readonly<{
  id: number
  origin: WaveOrigin
  protectedIds: ReadonlySet<number>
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

export function startWave(state: Resolution, origin: WaveOrigin, protectedIds: ReadonlySet<number> = new Set()): { state: Resolution; wave: MatchWave } {
  const referenced = new Set<number>()
  for (const event of state.queue.pending) {
    if (event.payload.kind === 'effect') referenced.add(event.payload.waveId)
  }
  const waves = new Map<number, MatchWave>()
  for (const [id, wave] of state.wave.waves) {
    if (referenced.has(id)) waves.set(id, wave)
  }
  const id = state.wave.nextId
  const wave: MatchWave = { id, origin, protectedIds: new Set(protectedIds), activatedIds: new Set() }
  waves.set(id, wave)
  return { state: { ...state, wave: { nextId: id + 1, activeId: id, waves } }, wave }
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

export function activateStoredWave(state: Resolution, waveId: number): Resolution {
  if (!state.wave.waves.has(waveId)) throw new Error('Unknown match wave: ' + waveId)
  return { ...state, wave: { ...state.wave, activeId: waveId } }
}

export function clearWaves(state: Resolution): Resolution {
  return { ...state, wave: { nextId: state.wave.nextId, activeId: null, waves: new Map() } }
}

export function protectedIndices(game: Game, wave: MatchWave): ReadonlySet<number> {
  const indices = new Set<number>()
  if (!wave.protectedIds.size) return indices
  for (let index = 0; index < game.board.length; index++) {
    const occupant = game.board[index]
    if (occupant && wave.protectedIds.has(occupant.id)) indices.add(index)
  }
  return indices
}

export function chooseCreationAnchor(
  pattern: Readonly<{ cells: readonly number[]; intersections: readonly number[] }>,
  preferredAnchors: readonly number[],
  board: Board,
  overlay: readonly number[],
  reserved: ReadonlySet<number>,
): number | undefined {
  const patternCells = new Set(pattern.cells)
  const candidates = [
    ...preferredAnchors,
    ...[...new Set(pattern.intersections)].sort((first, second) => first - second),
    ...[...pattern.cells].sort((first, second) => first - second),
  ]
  const checked = new Set<number>()
  for (const index of candidates) {
    if (checked.has(index)) continue
    checked.add(index)
    if (!patternCells.has(index) || reserved.has(index)) continue
    const occupant = board[index]
    if (!occupant || occupant.special || occupant.armed || occupant.licorice || overlay[index]) continue
    return index
  }
  return undefined
}
