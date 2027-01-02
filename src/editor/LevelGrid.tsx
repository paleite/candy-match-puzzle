import type { Level } from '../levels/schema'
import { type LayerTool } from './editor-state'

type Props = Readonly<{ level: Level; tool: LayerTool; onPaint: (index: number) => void }>

const TOOL_NAMES: Readonly<Record<LayerTool, string>> = {
  playable: 'terrain',
  jelly: 'jelly',
  frosting: 'frosting',
  chocolate: 'chocolate',
  licorice: 'licorice',
  overlay: 'overlay',
  dispenser: 'dispenser',
}

function cellLabel(level: Level, index: number): string {
  const columns = level.topology.columns
  const row = Math.floor(index / columns) + 1
  const column = index % columns + 1
  if (level.topology.playable[index] !== true) return `Row ${row}, column ${column}, void`
  const parts = [`Row ${row}, column ${column}`, 'playable']
  if (level.topology.dispensers.includes(index)) parts.push('dispenser')
  const jelly = level.jelly[index] ?? 0
  if (jelly > 0) parts.push(`jelly ${jelly}`)
  const frosting = level.frosting[index] ?? 0
  if (frosting > 0) parts.push(level.turtles[index] ? `turtle blocker ${frosting}` : `frosting ${frosting}`)
  const overlay = level.overlay[index] ?? 0
  if (overlay > 0) parts.push(`overlay ${overlay}`)
  if (level.chocolate[index] === true) parts.push('chocolate')
  if (level.licorice[index] === true) parts.push('licorice')
  return parts.join(', ')
}

function CellMarks({ level, index }: Readonly<{ level: Level; index: number }>) {
  const marks: string[] = []
  if (level.topology.dispensers.includes(index)) marks.push('D')
  const jelly = level.jelly[index] ?? 0
  if (jelly > 0) marks.push(`J${jelly}`)
  const frosting = level.frosting[index] ?? 0
  if (frosting > 0) marks.push(`${level.turtles[index] ? 'T' : 'F'}${frosting}`)
  const overlay = level.overlay[index] ?? 0
  if (overlay > 0) marks.push(`O${overlay}`)
  if (level.chocolate[index] === true) marks.push('C')
  if (level.licorice[index] === true) marks.push('L')
  return <>{marks.map(mark => <span key={mark} className="editor-mark">{mark}</span>)}</>
}

export function LevelGrid({ level, tool, onPaint }: Props) {
  const columns = level.topology.columns
  const cellIndices = Array.from({ length: level.topology.rows * columns }, (_, index) => index)
  return <div
    className="editor-grid"
    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    role="group"
    aria-label={`Level board, painting ${TOOL_NAMES[tool]}`}
  >
    {cellIndices.map(index => {
      const playable = level.topology.playable[index] === true
      return <button
        key={index}
        type="button"
        className={playable ? 'editor-cell' : 'editor-cell editor-cell-void'}
        aria-label={cellLabel(level, index)}
        onClick={() => onPaint(index)}
      >
        <span className="editor-cell-index">{index}</span>
        {playable ? <CellMarks level={level} index={index} /> : <span className="editor-mark">void</span>}
      </button>
    })}
  </div>
}
