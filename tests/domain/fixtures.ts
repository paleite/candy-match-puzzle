import { type Board, type Candy, type Color, type Game, isCandy, type SwapDescriptor, type TemporaryWrapped } from '../../src/domain/core'
import { type EventQueue, type Phase, schedule, type ScheduledEvent } from '../../src/domain/event-queue'
import { createFeatureState } from '../../src/domain/feature-state'
import { createSwapDescriptor, type SwapCommand } from '../../src/domain/interaction'
import { deriveItemRng } from '../../src/domain/random'
import { createResolution, type Resolution, type ResolutionEvent } from '../../src/domain/resolution'
import type { Special } from '../../src/domain/specials'
import { rectangularTopology, type Topology } from '../../src/domain/topology'
import { type Level, LevelSchema } from '../../src/levels/schema'

export const BOARD_SIZE = 8

export type FixtureCell = Readonly<{ token: string; index: number; special?: Special; overlay?: number; jelly?: number; frosting?: number; chocolate?: boolean }>

export type ParsedLayout = Readonly<{
  board: Board
  overlay: readonly number[]
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  licorice: readonly boolean[]
  nextId: number
  tokens: readonly string[]
}>

export type FixtureOptions = Readonly<{
  layout?: readonly string[]
  board?: Board
  level?: Partial<Level>
  seed?: number
  idStart?: number
  lastSwap?: SwapDescriptor | null
}>

export type Fixture = Readonly<{
  level: Level
  game: Game
  resolution: Resolution
  index: (row: number, column: number) => number
  occupantAt: (row: number, column: number) => Candy | null
  idAt: (row: number, column: number) => number
}>

const TOKEN_COLOR: Record<string, Color> = {
  R: 'red',
  B: 'blue',
  G: 'green',
  Y: 'yellow',
  P: 'purple',
  O: 'orange',
}

const TOKEN_SPECIAL: Record<string, Special> = {
  v: 'vertical',
  h: 'horizontal',
  w: 'wrapped',
  f: 'fish',
  b: 'bomb',
}

/** Parse an 8x8 whitespace-token board. `.` is empty; `#` is empty void terrain. */
export function parseLayout(rows: readonly string[], idStart = 1): ParsedLayout {
  if (rows.length !== BOARD_SIZE) throw new Error(`Layout must have ${BOARD_SIZE} rows`)
  const board: (Candy | null)[] = Array<Candy | null>(64).fill(null)
  const overlay = Array<number>(64).fill(0)
  const jelly = Array<number>(64).fill(0)
  const frosting = Array<number>(64).fill(0)
  const chocolate = Array<boolean>(64).fill(false)
  const licorice = Array<boolean>(64).fill(false)
  const tokens: string[] = []
  let nextId = idStart
  for (let row = 0; row < BOARD_SIZE; row++) {
    const cells = rows[row]!.trim().split(/\s+/)
    if (cells.length !== BOARD_SIZE) throw new Error(`Layout row ${row} must have ${BOARD_SIZE} cells`)
    for (let column = 0; column < BOARD_SIZE; column++) {
      const token = cells[column]!
      tokens.push(token)
      const index = row * BOARD_SIZE + column
      if (token === '.' || token === '#') continue
      const [colorToken, ...modifiers] = token.split(':')
      const color = TOKEN_COLOR[colorToken ?? '']
      if (!color) throw new Error(`Unknown layout token: ${token}`)
      const id = nextId++
      const candy: { id: number; color: Color; special?: Special; licorice?: true; temporary?: TemporaryWrapped } = { id, color }
      for (const modifier of modifiers) {
        if (TOKEN_SPECIAL[modifier]) {
          if (candy.special || candy.licorice || candy.temporary) throw new Error(`Conflicting layout modifiers: ${token}`)
          candy.special = TOKEN_SPECIAL[modifier]!
        } else if (modifier === 'temp') {
          if (candy.special || candy.licorice || candy.temporary) throw new Error(`Conflicting layout modifiers: ${token}`)
          candy.temporary = { kind: 'wrapped', countdown: 5, radius: 1, sourceId: id, createdTick: 0, causes: [] }
        } else if (modifier === 'l') {
          if (candy.special || candy.licorice || candy.temporary) throw new Error(`Conflicting layout modifiers: ${token}`)
          candy.licorice = true
          licorice[index] = true
        } else if (modifier.startsWith('overlay')) {
          overlay[index] = Number(modifier.slice('overlay'.length))
        } else if (modifier.startsWith('jelly')) {
          jelly[index] = Number(modifier.slice('jelly'.length))
        } else if (modifier.startsWith('frosting')) {
          frosting[index] = Number(modifier.slice('frosting'.length))
        } else if (modifier === 'chocolate') {
          chocolate[index] = true
        } else {
          throw new Error(`Unknown layout modifier: ${token}`)
        }
      }
      board[index] = candy
    }
  }
  return { board, overlay, jelly, frosting, chocolate, licorice, nextId, tokens }
}

export function digitGrid(rows: readonly string[]): number[] {
  if (rows.length !== BOARD_SIZE || rows.some(row => row.length !== BOARD_SIZE)) throw new Error('Layer grid must be 8x8 digits')
  return rows.flatMap(row => [...row].map(value => Number(value)))
}

export function flagGrid(rows: readonly string[]): boolean[] {
  if (rows.length !== BOARD_SIZE || rows.some(row => row.length !== BOARD_SIZE)) throw new Error('Flag grid must be 8x8 0/1')
  return rows.flatMap(row => [...row].map(value => value === '1'))
}

export function makeLevel(overrides: Partial<Level> = {}): Level {
  return LevelSchema.parse({
    id: 'fixture-level',
    version: 1,
    topology: rectangularTopology,
    title: 'Fixture Level',
    moves: 20,
    targetColor: 'red',
    targetCount: 99,
    weights: [1, 1, 1, 1, 1, 1],
    seed: 7,
    ...overrides,
  })
}

export function makeTopology(overrides: Partial<Topology> = {}): Topology {
  return { ...rectangularTopology, ...overrides }
}

/** Build a valid vertical-only transport topology for an arbitrary playable mask. */
export function verticalTopology(playable: readonly boolean[]): Topology {
  if (playable.length !== 64) throw new Error('Playable mask must have 64 cells')
  const dispensers: number[] = []
  const edges: Topology['edges'] = []
  for (let column = 0; column < BOARD_SIZE; column++) {
    let previous = -1
    for (let row = 0; row < BOARD_SIZE; row++) {
      const index = row * BOARD_SIZE + column
      if (!playable[index]) continue
      if (previous < 0) dispensers.push(index)
      else edges.push({ source: previous, destination: index, kind: 'vertical' })
      previous = index
    }
  }
  return { rows: BOARD_SIZE, columns: BOARD_SIZE, playable: [...playable], dispensers, edges }
}

export const BASE_COLOR_TOKENS = ['R', 'G', 'Y', 'P', 'B', 'O'] as const

/** Generate a match-free 8x8 ASCII layout, with optional `"row,col"` token overrides. */
export function boardLayout(overrides: Readonly<Record<string, string>> = {}): string[] {
  const grid: string[][] = []
  for (let row = 0; row < BOARD_SIZE; row++) {
    grid.push(Array.from({ length: BOARD_SIZE }, (_, column) => BASE_COLOR_TOKENS[(row * 2 + column) % BASE_COLOR_TOKENS.length]!))
  }
  for (const [key, token] of Object.entries(overrides)) {
    const [rowText, columnText] = key.split(',')
    const row = Number(rowText)
    const column = Number(columnText)
    if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || row >= BOARD_SIZE || column < 0 || column >= BOARD_SIZE) {
      throw new Error(`Invalid board override key: ${key}`)
    }
    grid[row]![column] = token
  }
  return grid.map(row => row.join(' '))
}

export function makeGame(level: Level, board: Board, nextId: number, seed = level.seed, lastSwap: SwapDescriptor | null = null): Game {
  const normalizedSeed = seed >>> 0
  return {
    board,
    level,
    jelly: [...level.jelly],
    frosting: [...level.frosting],
    chocolate: [...level.chocolate],
    overlay: [...level.overlay],
    features: createFeatureState(level),
    seed: normalizedSeed,
    itemRng: deriveItemRng(normalizedSeed),
    lastSwap,
    nextId,
    moves: level.moves,
    remaining: level.targetCount,
    score: 0,
    result: null,
    shuffles: 0,
    status: 'playing',
  }
}

export function createFixture(options: FixtureOptions = {}): Fixture {
  const parsed = options.layout ? parseLayout(options.layout, options.idStart ?? 1) : undefined
  const board = options.board ?? parsed?.board ?? Array<Candy | null>(64).fill(null)
  const hasVoid = parsed?.tokens.some(token => token === '#') ?? false
  const level = makeLevel({
    ...(parsed ? {
      overlay: [...parsed.overlay],
      jelly: [...parsed.jelly],
      frosting: [...parsed.frosting],
      chocolate: [...parsed.chocolate],
      licorice: [...parsed.licorice],
    } : {}),
    ...(hasVoid && !options.level?.topology
      ? { topology: verticalTopology(parsed!.tokens.map(token => token !== '#')) }
      : {}),
    ...options.level,
  })
  const nextId = Math.max(1, ...board.map(occupant => occupant?.id ?? 0)) + 1
  const game = makeGame(level, board, nextId, options.seed ?? level.seed, options.lastSwap ?? null)
  return {
    level,
    game,
    resolution: createResolution(game),
    index: (row, column) => row * BOARD_SIZE + column,
    occupantAt: (row, column) => {
      const occupant = game.board[row * BOARD_SIZE + column]
      return isCandy(occupant) ? occupant : null
    },
    idAt: (row, column) => {
      const occupant = game.board[row * BOARD_SIZE + column]
      if (!occupant) throw new Error(`No occupant at ${row},${column}`)
      return occupant.id
    },
  }
}

export function withLastSwap(game: Game, firstIndex: number, secondIndex: number, failed = false): Game {
  const first = game.board[firstIndex]
  const second = game.board[secondIndex]
  if (!first || !second) throw new Error('Swap requires two occupants')
  const command: SwapCommand = { first: { index: firstIndex, id: first.id }, second: { index: secondIndex, id: second.id } }
  return { ...game, lastSwap: createSwapDescriptor(command, failed, game.level.topology.columns) }
}

export function withBoard(game: Game, layout: readonly string[], seed?: number): Game {
  const parsed = parseLayout(layout, 1)
  return makeGame(
    {
      ...game.level,
      overlay: [...parsed.overlay],
      jelly: [...parsed.jelly],
      frosting: [...parsed.frosting],
      chocolate: [...parsed.chocolate],
      licorice: [...parsed.licorice],
    },
    parsed.board,
    parsed.nextId,
    seed ?? game.seed,
  )
}

export function eventQueue(...events: readonly { tick: number; phase: Phase; payload: ResolutionEvent }[]): EventQueue<ResolutionEvent> {
  return events.reduce<EventQueue<ResolutionEvent>>((queue, event) => schedule(queue, event.tick, event.phase, event.payload), {
    tick: 0,
    nextSequence: 0,
    pending: [],
  })
}

export function withEvents(resolution: Resolution, ...events: readonly { tick: number; phase: Phase; payload: ResolutionEvent }[]): Resolution {
  return { ...resolution, queue: eventQueue(...events) }
}

export function withPendingArrival(resolution: Resolution, occupantId: number, destination: number, tick = 1, extra: Partial<Resolution> = {}): Resolution {
  const moving = new Set(resolution.moving)
  moving.add(occupantId)
  return {
    ...resolution,
    ...extra,
    moving,
    queue: schedule(resolution.queue, tick, 'arrival', { kind: 'arrival', occupantId, destination }),
  }
}

export function pendingEvents(resolution: Resolution): readonly ScheduledEvent<ResolutionEvent>[] {
  return resolution.queue.pending
}
