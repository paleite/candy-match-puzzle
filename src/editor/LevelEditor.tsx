import { useCallback, useReducer, useState } from 'react'

import type { Color } from '../domain/core'
import { GameScreen } from '../GameScreen'
import { levels } from '../levels/campaign'
import { ColorSchema, type Level,LevelModes } from '../levels/schema'
import { analyzeLevelStructure } from '../simulation/difficulty'
import { type CalibrationReport, runCalibration, seedForRun, type SimulationReport } from '../simulation/simulator'
import {
  defaultEditorLevel,
  type Edge,
  editorReducer,
  initialEditorState,
  type LayerTool,
} from './editor-state'
import { LevelGrid } from './LevelGrid'

const TOOL_ORDER: readonly LayerTool[] = ['playable', 'jelly', 'frosting', 'chocolate', 'licorice', 'overlay', 'dispenser']

const TOOL_LABELS: Readonly<Record<LayerTool, string>> = {
  playable: 'Terrain',
  jelly: 'Jelly',
  frosting: 'Frosting',
  chocolate: 'Chocolate',
  licorice: 'Licorice',
  overlay: 'Overlay',
  dispenser: 'Dispenser',
}

const EDGE_KINDS: readonly Edge['kind'][] = ['vertical', 'diagonal', 'portal']
const MODE_LABELS: Readonly<Record<Level['mode'], string>> = {
  order: 'Order',
  'light-up': 'Light up',
  'jelly-order': 'Jelly Order',
  'drop-down': 'Drop down',
  'order-drop-down': 'Order Drop Down',
  'jelly-drop-down': 'Jelly Drop Down',
  'rainbow-rapids': 'Rainbow Rapids',
  'rainbow-rapids-order': 'Rainbow Rapids Order',
  'rainbow-rapids-jelly': 'Rainbow Rapids Jelly',
  'rainbow-rapids-drop-down': 'Rainbow Rapids Drop Down',
}
const WEIGHT_FIELDS: readonly (readonly [Color, 0 | 1 | 2 | 3 | 4 | 5])[] = [
  ['red', 0],
  ['blue', 1],
  ['green', 2],
  ['yellow', 3],
  ['purple', 4],
  ['orange', 5],
]

type StoredReport = Readonly<{ level: Level; report: CalibrationReport }>

function cellOptionLabel(level: Level, index: number): string {
  const columns = level.topology.columns
  return `${index} (row ${Math.floor(index / columns) + 1}, column ${index % columns + 1})`
}

type TextFieldProps = Readonly<{ label: string; value: string; onCommit: (value: string) => void; revision: number }>

function TextField({ label, value, onCommit, revision }: TextFieldProps) {
  return <label className="editor-field">
    <span>{label}</span>
    <input
      key={`${revision}:${value}`}
      type="text"
      defaultValue={value}
      onBlur={event => onCommit(event.currentTarget.value)}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  </label>
}

type NumberFieldProps = Readonly<{
  label: string
  value: number
  onCommit: (value: number) => void
  revision: number
  min?: number
  max?: number
  step?: number
}>

function NumberField({ label, value, onCommit, revision, min, max, step = 1 }: NumberFieldProps) {
  return <label className="editor-field">
    <span>{label}</span>
    <input
      key={`${revision}:${value}`}
      type="number"
      defaultValue={String(value)}
      min={min}
      max={max}
      step={step}
      onBlur={event => {
        const raw = event.currentTarget.value
        onCommit(raw.trim() === '' ? Number.NaN : Number(raw))
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  </label>
}

function attemptsPerSolveLabel(report: SimulationReport): string {
  return report.meanAttemptsPerWin === null ? `No win in ${report.runs}` : report.meanAttemptsPerWin.toFixed(1)
}

function StructureSummary({ level }: Readonly<{ level: Level }>) {
  const structure = analyzeLevelStructure(level)
  const warnings: string[] = []
  if (structure.components > 1) warnings.push(`Playable terrain has ${structure.components} disconnected components (smallest ${structure.smallestComponent} cells); swaps and matches cannot cross void.`)
  if (structure.jellyCellsRequiringSpecials > 0) warnings.push(`${structure.jellyCellsRequiringSpecials} jelly cell(s) lie outside every normal 3-line and 2×2 square; clearing them requires specials or fish.`)
  if (structure.frostingCellsRequiringSpecials > 0) warnings.push(`${structure.frostingCellsRequiringSpecials} frosting cell(s) are not next to any normal-match cell; clearing them requires specials or fish.`)
  return <div className="editor-report">
    <p>
      {structure.playableCells} playable cells in {structure.components} component(s), {structure.colors} active colors, {structure.objectiveTotal} objective units ({structure.objectivePerMove.toFixed(2)} per move).
    </p>
    <p>
      Normal-match geometry covers {structure.matchableCells}/{structure.playableCells} playable cells ({structure.lineMatchableCells} on 3+ lines, {structure.squareMatchableCells} on 2×2 squares). Jelly on 3-match lines: {structure.jellyCellsOnLines}/{structure.jellyCells}; jelly requiring specials: {structure.jellyCellsRequiringSpecials}.
    </p>
    {warnings.length > 0 && <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
    <p>Structure checks are advisory: they ignore colour availability, and specials can reach cells without a normal match.</p>
  </div>
}

function ReportTable({ stored, currentLevel }: Readonly<{ stored: StoredReport; currentLevel: Level }>) {
  const stale = stored.level !== currentLevel
  const splits = [stored.report.calibration, stored.report.evaluation]
  return <div className="editor-report">
    {stale && <p role="status">The level changed after this report. Run calibration again for current results.</p>}
    <table>
      <thead>
        <tr>
          <th scope="col">Seed range</th>
          <th scope="col">Runs</th>
          <th scope="col">Win rate</th>
          <th scope="col">Attempts / solve</th>
          <th scope="col">Mean moves used</th>
          <th scope="col">Mean score</th>
          <th scope="col">Mean stars</th>
          <th scope="col">Mean shuffles</th>
          <th scope="col">Objective completion</th>
          <th scope="col">Mean objective shortfall</th>
        </tr>
      </thead>
      <tbody>
        {splits.map(split => <tr key={split.split}>
          <th scope="row">{split.split === 'calibration' ? 'Calibration' : 'Evaluation'}</th>
          <td>{split.runs}</td>
          <td>{(split.winRate * 100).toFixed(1)}%</td>
          <td>{attemptsPerSolveLabel(split)}</td>
          <td>{split.meanMovesUsed.toFixed(2)}</td>
          <td>{split.meanScore.toFixed(2)}</td>
          <td>{split.meanStars.toFixed(2)}</td>
          <td>{split.meanShuffles.toFixed(2)}</td>
          <td>{(split.meanObjectiveCompletion * 100).toFixed(1)}%</td>
          <td>{split.meanObjectiveShortfall.toFixed(2)}</td>
        </tr>)}
      </tbody>
    </table>
    <p>Attempts / solve is estimated as 1 / win rate for independent attempts; “No win” means the sample did not observe a solve. Results are advisory. Calibration never changes the level. Edit the level explicitly to apply tuning.</p>
  </div>
}

export function LevelEditor() {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState(levels[0] ?? defaultEditorLevel()))
  const [preview, setPreview] = useState<Level | null>(null)
  const [report, setReport] = useState<StoredReport | null>(null)
  const [calibrationRuns, setCalibrationRuns] = useState(20)
  const [evaluationRuns, setEvaluationRuns] = useState(20)
  const [simulationError, setSimulationError] = useState('')
  const [edgeSource, setEdgeSource] = useState(0)
  const [edgeDestination, setEdgeDestination] = useState(() => state.level.topology.columns)
  const [edgeKind, setEdgeKind] = useState<Edge['kind']>('vertical')
  const columns = state.level.topology.columns
  const rows = state.level.topology.rows
  const cellIndices = Array.from({ length: rows * columns }, (_, index) => index)
  const edgeSourceValue = cellIndices.includes(edgeSource) ? edgeSource : 0
  const edgeDestinationValue = cellIndices.includes(edgeDestination) ? edgeDestination : cellIndices[cellIndices.length - 1] ?? 0
  const starThresholds: readonly number[] = state.level.starThresholds

  const handleWin = useCallback(() => undefined, [])
  const handleExit = useCallback(() => { setPreview(null) }, [])

  function handleCalibrate() {
    try {
      const nextReport = runCalibration(state.level, { calibrationRuns, evaluationRuns })
      setReport({ level: state.level, report: nextReport })
      setSimulationError('')
    } catch (failure) {
      setReport(null)
      setSimulationError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  if (preview) return <GameScreen level={preview} onWin={handleWin} onExit={handleExit} />

  return <main className="game">
    <h1>Level editor</h1>
    <section aria-label="Level grid">
      <div className="editor-tools" role="group" aria-label="Paint tools">
        {TOOL_ORDER.map(tool => <button
          key={tool}
          type="button"
          aria-pressed={state.tool === tool}
          onClick={() => dispatch({ type: 'SELECT_TOOL', tool })}
        >{TOOL_LABELS[tool]}</button>)}
      </div>
      <LevelGrid level={state.level} tool={state.tool} onPaint={index => dispatch({ type: 'PAINT_CELL', index })} />
      <div className="editor-tools">
        <button type="button" disabled={state.past.length === 0} onClick={() => dispatch({ type: 'UNDO' })}>Undo</button>
        <button type="button" disabled={state.future.length === 0} onClick={() => dispatch({ type: 'REDO' })}>Redo</button>
        <button type="button" onClick={() => setPreview(state.level)}>Playtest</button>
      </div>
      <p>Terrain toggles playable and void. Painting a layer cycles its value. Invalid combinations show an error and leave the level unchanged.</p>
      {state.error && <pre role="alert">{state.error}</pre>}
    </section>
    <section aria-label="Level settings">
      <h2>Level settings</h2>
      <div className="editor-fields">
        <TextField label="Level ID" value={state.level.id} revision={state.inputRevision} onCommit={value => dispatch({ type: 'SET_TEXT', field: 'id', value })} />
        <TextField label="Title" value={state.level.title} revision={state.inputRevision} onCommit={value => dispatch({ type: 'SET_TEXT', field: 'title', value })} />
        <NumberField label="Moves" value={state.level.moves} revision={state.inputRevision} min={1} max={100} onCommit={value => dispatch({ type: 'SET_NUMBER', field: 'moves', value })} />
        <label className="editor-field">
          <span>Level mode</span>
          <select value={state.level.mode} onChange={event => {
            const mode = LevelModes.find(candidate => candidate === event.target.value)
            if (mode) dispatch({ type: 'SET_MODE', value: mode })
          }}>
            {LevelModes.map(mode => <option key={mode} value={mode}>{MODE_LABELS[mode]}</option>)}
          </select>
        </label>
        <label className="editor-field">
          <span>Target color</span>
          <select
            value={state.level.targetColor}
            onChange={event => {
              const parsed = ColorSchema.safeParse(event.target.value)
              if (parsed.success) dispatch({ type: 'SET_TARGET_COLOR', value: parsed.data })
            }}
          >
            {ColorSchema.options.map(color => <option key={color} value={color}>{color}</option>)}
          </select>
        </label>
        <NumberField label="Target count" value={state.level.targetCount} revision={state.inputRevision} min={0} max={500} onCommit={value => dispatch({ type: 'SET_NUMBER', field: 'targetCount', value })} />
        <NumberField label="Refill seed" value={state.level.seed} revision={state.inputRevision} min={0} max={4294967295} onCommit={value => dispatch({ type: 'SET_NUMBER', field: 'seed', value })} />
        {starThresholds.map((threshold, index) => {
          const label = starThresholds.length === 3
            ? ['1-star score', '2-star score', '3-star score'][index] ?? `Star score ${index + 1}`
            : index === 0 ? '2-star score' : '3-star score'
          return <NumberField
            key={label}
            label={label}
            value={threshold}
            revision={state.inputRevision}
            min={starThresholds.length === 3 ? 0 : 1}
            onCommit={nextValue => dispatch({ type: 'SET_STAR_THRESHOLD', index: index as 0 | 1 | 2, value: nextValue })}
          />
        })}
        {WEIGHT_FIELDS.map(([color, index]) => <NumberField
          key={color}
          label={`Weight ${color}`}
          value={state.level.weights[index]}
          revision={state.inputRevision}
          min={0}
          step={0.1}
          onCommit={value => dispatch({ type: 'SET_WEIGHT', index, value })}
        />)}
      </div>
    </section>
    <section aria-label="Topology">
      <h2>Topology</h2>
      <p>Use the Dispenser tool on a playable cell to toggle a dispenser. Add and remove transport edges below.</p>
      <div className="editor-fields">
        <label className="editor-field">
          <span>Edge source</span>
          <select value={edgeSourceValue} onChange={event => setEdgeSource(Number(event.target.value))}>
            {cellIndices.map(index => <option key={index} value={index}>{cellOptionLabel(state.level, index)}</option>)}
          </select>
        </label>
        <label className="editor-field">
          <span>Edge destination</span>
          <select value={edgeDestinationValue} onChange={event => setEdgeDestination(Number(event.target.value))}>
            {cellIndices.map(index => <option key={index} value={index}>{cellOptionLabel(state.level, index)}</option>)}
          </select>
        </label>
        <label className="editor-field">
          <span>Edge kind</span>
          <select
            value={edgeKind}
            onChange={event => {
              const next = EDGE_KINDS.find(kind => kind === event.target.value)
              if (next) setEdgeKind(next)
            }}
          >
            {EDGE_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </label>
      </div>
      <div className="editor-tools">
        <button type="button" onClick={() => dispatch({ type: 'ADD_EDGE', edge: { source: edgeSourceValue, destination: edgeDestinationValue, kind: edgeKind } })}>Add edge</button>
      </div>
      <ul>
        {state.level.topology.edges.map((edge, index) => <li key={`${edge.source}-${edge.destination}-${edge.kind}`}>
          {cellOptionLabel(state.level, edge.source)} to {cellOptionLabel(state.level, edge.destination)} ({edge.kind}){' '}
          <button
            type="button"
            aria-label={`Remove edge from ${edge.source} to ${edge.destination} (${edge.kind})`}
            onClick={() => dispatch({ type: 'REMOVE_EDGE', index })}
          >Remove</button>
        </li>)}
      </ul>
    </section>
    <section aria-label="Level structure">
      <h2>Level structure</h2>
      <StructureSummary level={state.level} />
    </section>
    <section aria-label="Simulation and calibration">
      <h2>Calibration</h2>
      <p>Calibration seeds start at {seedForRun(state.level.seed, 'calibration', 0)}. Evaluation seeds start at {seedForRun(state.level.seed, 'evaluation', 0)}. Both ranges use consecutive seeds and stay separate.</p>
      <div className="editor-fields">
        <NumberField label="Calibration runs" value={calibrationRuns} revision={state.inputRevision} min={1} max={100} onCommit={setCalibrationRuns} />
        <NumberField label="Evaluation runs" value={evaluationRuns} revision={state.inputRevision} min={1} max={100} onCommit={setEvaluationRuns} />
      </div>
      <div className="editor-tools">
        <button type="button" onClick={handleCalibrate}>Run calibration</button>
      </div>
      {simulationError && <pre role="alert">{simulationError}</pre>}
      {report && <ReportTable stored={report} currentLevel={state.level} />}
    </section>
    <section aria-label="Level JSON">
      <h2>Level JSON</h2>
      <textarea
        className="editor-json"
        aria-label="Level JSON"
        rows={12}
        value={state.jsonText}
        onChange={event => dispatch({ type: 'SET_JSON_TEXT', value: event.target.value })}
      />
      <div className="editor-tools">
        <button type="button" onClick={() => dispatch({ type: 'IMPORT_JSON' })}>Import JSON</button>
        <button type="button" onClick={() => dispatch({ type: 'EXPORT_JSON' })}>Export JSON</button>
      </div>
      <p>Import validates JSON with LevelSchema. Export replaces the text with the current level JSON.</p>
    </section>
    <p><a href="?">Campaign</a></p>
  </main>
}
