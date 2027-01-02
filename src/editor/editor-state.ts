import type { Color } from '../domain/core'
import type { Topology } from '../domain/topology'
import { type Level, LevelSchema } from '../levels/schema'

export const HISTORY_LIMIT = 100

const MAX_JELLY = 2
const MAX_FROSTING = 5
const MAX_OVERLAY = 2
const WEIGHT_COUNT = 6

export type LayerTool = 'playable' | 'jelly' | 'frosting' | 'chocolate' | 'licorice' | 'overlay' | 'dispenser'
export type Edge = Topology['edges'][number]

export type EditorState = Readonly<{
  level: Level
  tool: LayerTool
  past: readonly Level[]
  future: readonly Level[]
  error: string
  jsonText: string
  inputRevision: number
}>

export type ImportResult =
  | Readonly<{ ok: true; level: Level }>
  | Readonly<{ ok: false; errors: readonly string[] }>

export type EditorAction =
  | Readonly<{ type: 'SELECT_TOOL'; tool: LayerTool }>
  | Readonly<{ type: 'PAINT_CELL'; index: number }>
  | Readonly<{ type: 'SET_TEXT'; field: 'id' | 'title'; value: string }>
  | Readonly<{ type: 'SET_NUMBER'; field: 'moves' | 'targetCount' | 'seed'; value: number }>
  | Readonly<{ type: 'SET_MODE'; value: Level['mode'] }>
  | Readonly<{ type: 'SET_TARGET_COLOR'; value: Color }>
  | Readonly<{ type: 'SET_WEIGHT'; index: number; value: number }>
  | Readonly<{ type: 'SET_STAR_THRESHOLD'; index: 0 | 1 | 2; value: number }>
  | Readonly<{ type: 'ADD_EDGE'; edge: Edge }>
  | Readonly<{ type: 'REMOVE_EDGE'; index: number }>
  | Readonly<{ type: 'UNDO' }>
  | Readonly<{ type: 'REDO' }>
  | Readonly<{ type: 'SET_JSON_TEXT'; value: string }>
  | Readonly<{ type: 'IMPORT_JSON' }>
  | Readonly<{ type: 'EXPORT_JSON' }>

type ValidationIssue = Readonly<{ path: readonly PropertyKey[]; message: string }>

function formatIssue(issue: ValidationIssue): string {
  const location = issue.path.map(segment => String(segment)).join('.')
  return location ? `${location}: ${issue.message}` : issue.message
}

function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map(formatIssue).join('\n')
}

export function formatLevel(level: Level): string {
  return JSON.stringify(level, null, 2)
}

export function parseLevelJson(source: string): ImportResult {
  let value: unknown
  try {
    value = JSON.parse(source) as unknown
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : String(failure)
    return { ok: false, errors: ['Invalid JSON: ' + message] }
  }
  const parsed = LevelSchema.safeParse(value)
  if (parsed.success) return { ok: true, level: parsed.data }
  return { ok: false, errors: parsed.error.issues.map(formatIssue) }
}

export function defaultEditorLevel(): Level {
  return LevelSchema.parse({
    id: 'level-new',
    version: 1,
    title: 'New level',
    moves: 20,
    targetColor: 'red',
    targetCount: 20,
    weights: [1, 1, 1, 1, 1, 1],
    seed: 1,
  })
}

export function initialEditorState(level: Level): EditorState {
  return { level, tool: 'jelly', past: [], future: [], error: '', jsonText: formatLevel(level), inputRevision: 0 }
}

function commit(state: EditorState, candidate: Level): EditorState {
  const parsed = LevelSchema.safeParse(candidate)
  if (!parsed.success) return { ...state, error: formatIssues(parsed.error.issues), inputRevision: state.inputRevision + 1 }
  const level = parsed.data
  if (formatLevel(level) === formatLevel(state.level)) return state.error ? { ...state, error: '' } : state
  return {
    ...state,
    level,
    past: [...state.past, state.level].slice(-HISTORY_LIMIT),
    future: [],
    error: '',
    jsonText: formatLevel(level),
  }
}

function clearLayer(layers: readonly number[], index: number): number[] {
  return layers.map((value, position) => position === index ? 0 : value)
}

function clearBoolean(values: readonly boolean[], index: number): boolean[] {
  return values.map((value, position) => position === index ? false : value)
}

function toggleBoolean(values: readonly boolean[], index: number): boolean[] {
  return values.map((value, position) => position === index ? !value : value)
}

function disableCell(level: Level, index: number): Level {
  return {
    ...level,
    jelly: clearLayer(level.jelly, index),
    frosting: clearLayer(level.frosting, index),
    turtles: clearBoolean(level.turtles, index),
    overlay: clearLayer(level.overlay, index),
    chocolate: clearBoolean(level.chocolate, index),
    licorice: clearBoolean(level.licorice, index),
    topology: {
      ...level.topology,
      playable: level.topology.playable.map((playable, position) => position === index ? false : playable),
      dispensers: level.topology.dispensers.filter(dispenser => dispenser !== index),
      edges: level.topology.edges.filter(edge => edge.source !== index && edge.destination !== index),
    },
  }
}

function enableCell(level: Level, index: number): Level {
  const columns = level.topology.columns
  const playable = level.topology.playable.map((value, position) => position === index ? true : value)
  const above = index - columns
  if (index >= columns && level.topology.playable[above] === true) {
    return {
      ...level,
      topology: {
        ...level.topology,
        playable,
        edges: [...level.topology.edges, { source: above, destination: index, kind: 'vertical' }],
      },
    }
  }
  return {
    ...level,
    topology: {
      ...level.topology,
      playable,
      dispensers: [...level.topology.dispensers, index],
    },
  }
}

function paintCell(level: Level, index: number, tool: LayerTool): Level {
  const playable = level.topology.playable[index] === true
  if (tool === 'playable') return playable ? disableCell(level, index) : enableCell(level, index)
  if (tool === 'dispenser') {
    const present = level.topology.dispensers.includes(index)
    return {
      ...level,
      topology: {
        ...level.topology,
        dispensers: present
          ? level.topology.dispensers.filter(dispenser => dispenser !== index)
          : [...level.topology.dispensers, index],
      },
    }
  }
  if (tool === 'chocolate') return { ...level, chocolate: toggleBoolean(level.chocolate, index) }
  if (tool === 'licorice') return { ...level, licorice: toggleBoolean(level.licorice, index) }
  if (tool === 'jelly') {
    const current = level.jelly[index] ?? 0
    const next = current >= MAX_JELLY ? 0 : current + 1
    return { ...level, jelly: level.jelly.map((layers, position) => position === index ? next : layers) }
  }
  if (tool === 'frosting') {
    const current = level.frosting[index] ?? 0
    const next = current >= MAX_FROSTING ? 0 : current + 1
    return {
      ...level,
      frosting: level.frosting.map((layers, position) => position === index ? next : layers),
      turtles: level.turtles.map((present, position) => position === index && (next < 1 || next > 2) ? false : present),
    }
  }
  const current = level.overlay[index] ?? 0
  const next = current >= MAX_OVERLAY ? 0 : current + 1
  return { ...level, overlay: level.overlay.map((layers, position) => position === index ? next : layers) }
}

function replaceWeight(weights: Level['weights'], index: number, value: number): Level['weights'] {
  const [first, second, third, fourth, fifth, sixth] = weights
  switch (index) {
    case 0: return [value, second, third, fourth, fifth, sixth]
    case 1: return [first, value, third, fourth, fifth, sixth]
    case 2: return [first, second, value, fourth, fifth, sixth]
    case 3: return [first, second, third, value, fifth, sixth]
    case 4: return [first, second, third, fourth, value, sixth]
    case 5: return [first, second, third, fourth, fifth, value]
    default: return weights
  }
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'SELECT_TOOL':
      return { ...state, tool: action.tool, error: '' }
    case 'PAINT_CELL': {
      const cells = state.level.topology.rows * state.level.topology.columns
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= cells) {
        return { ...state, error: `Cell index must be an integer from 0 to ${cells - 1}` }
      }
      return commit(state, paintCell(state.level, action.index, state.tool))
    }
    case 'SET_TEXT': {
      const candidate: Level = action.field === 'id'
        ? { ...state.level, id: action.value }
        : { ...state.level, title: action.value }
      return commit(state, candidate)
    }
    case 'SET_NUMBER': {
      const candidate: Level = action.field === 'moves'
        ? { ...state.level, moves: action.value }
        : action.field === 'targetCount'
          ? { ...state.level, targetCount: action.value }
          : { ...state.level, seed: action.value }
      return commit(state, candidate)
    }
    case 'SET_MODE':
      return commit(state, { ...state.level, mode: action.value })
    case 'SET_TARGET_COLOR':
      return commit(state, { ...state.level, targetColor: action.value })
    case 'SET_WEIGHT': {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= WEIGHT_COUNT) {
        return { ...state, error: `Weight index must be an integer from 0 to ${WEIGHT_COUNT - 1}` }
      }
      return commit(state, { ...state.level, weights: replaceWeight(state.level.weights, action.index, action.value) })
    }
    case 'SET_STAR_THRESHOLD': {
      const thresholds = state.level.starThresholds
      if (action.index >= thresholds.length) {
        return { ...state, error: 'Star threshold index is out of range' }
      }
      if (thresholds.length === 3) {
        const [oneStar, twoStar, threeStar] = thresholds as readonly [number, number, number]
        const next: Level['starThresholds'] = action.index === 0
          ? [action.value, twoStar, threeStar]
          : action.index === 1
            ? [oneStar, action.value, threeStar]
            : [oneStar, twoStar, action.value]
        return commit(state, { ...state.level, starThresholds: next })
      }
      const [twoStar, threeStar] = thresholds as readonly [number, number]
      const next: Level['starThresholds'] = action.index === 0
        ? [action.value, threeStar]
        : [twoStar, action.value]
      return commit(state, { ...state.level, starThresholds: next })
    }
    case 'ADD_EDGE': {
      const { edge } = action
      const exists = state.level.topology.edges.some(
        existing => existing.source === edge.source && existing.destination === edge.destination && existing.kind === edge.kind,
      )
      if (exists) return { ...state, error: 'Transport edge already exists' }
      return commit(state, {
        ...state.level,
        topology: { ...state.level.topology, edges: [...state.level.topology.edges, edge] },
      })
    }
    case 'REMOVE_EDGE': {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= state.level.topology.edges.length) {
        return { ...state, error: 'Edge index is out of range' }
      }
      return commit(state, {
        ...state.level,
        topology: {
          ...state.level.topology,
          edges: state.level.topology.edges.filter((_, position) => position !== action.index),
        },
      })
    }
    case 'UNDO': {
      const previous = state.past.at(-1)
      if (!previous) return state
      return {
        ...state,
        level: previous,
        past: state.past.slice(0, -1),
        future: [state.level, ...state.future],
        error: '',
        jsonText: formatLevel(previous),
      }
    }
    case 'REDO': {
      const [next, ...remaining] = state.future
      if (!next) return state
      return {
        ...state,
        level: next,
        past: [...state.past, state.level].slice(-HISTORY_LIMIT),
        future: remaining,
        error: '',
        jsonText: formatLevel(next),
      }
    }
    case 'SET_JSON_TEXT':
      return { ...state, jsonText: action.value, error: '' }
    case 'IMPORT_JSON': {
      const parsed = parseLevelJson(state.jsonText)
      if (!parsed.ok) return { ...state, error: parsed.errors.join('\n') }
      return commit(state, parsed.level)
    }
    case 'EXPORT_JSON':
      return { ...state, jsonText: formatLevel(state.level), error: '' }
  }
}
