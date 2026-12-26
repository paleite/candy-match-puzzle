import { type Topology,TopologySchema } from '../domain/topology'
import { type Level,LevelSchema } from './schema'

const BOARD_SIZE = 8
const FULL_SHAPE: readonly string[] = Array.from({ length: BOARD_SIZE }, () => '########')

type Color = Level['targetColor']

type CampaignSpec = Readonly<{
  moves: number
  colors: 4 | 5
  targetColor?: Color
  targetCount?: number
  shape?: readonly string[]
  jelly?: readonly string[]
  frosting?: readonly string[]
  turtles?: readonly string[]
}>

const ACTIVE_COLORS: Readonly<Record<4 | 5, readonly Color[]>> = {
  4: ['red', 'blue', 'green', 'yellow'],
  5: ['red', 'blue', 'green', 'yellow', 'purple'],
}

function buildTopology(rows: readonly string[] | undefined): Topology {
  const shape = rows ?? FULL_SHAPE
  if (shape.length !== BOARD_SIZE || shape.some(row => row.length !== BOARD_SIZE)) throw new Error('Campaign shape must be 8x8')
  const playable = shape.flatMap(row => [...row].map(cell => {
    if (cell !== '#' && cell !== '.') throw new Error('Invalid campaign shape cell: ' + cell)
    return cell === '#'
  }))
  const dispensers: number[] = []
  const edges: Topology['edges'] = []
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let column = 0; column < BOARD_SIZE; column++) {
      const index = row * BOARD_SIZE + column
      if (!playable[index]) continue
      const above = row > 0 && playable[index - BOARD_SIZE]
      if (!above) dispensers.push(index)
      else edges.push({ source: index - BOARD_SIZE, destination: index, kind: 'vertical' })
    }
  }
  return TopologySchema.parse({ playable, dispensers, edges })
}

function buildFlags(rows: readonly string[] | undefined, label: string): readonly boolean[] {
  if (!rows) return Array<boolean>(BOARD_SIZE * BOARD_SIZE).fill(false)
  if (rows.length !== BOARD_SIZE || rows.some(row => row.length !== BOARD_SIZE)) throw new Error(`Campaign ${label} grid must be 8x8`)
  return rows.flatMap(row => [...row].map(cell => {
    if (cell !== '0' && cell !== '1') throw new Error(`Invalid ${label} cell: ${cell}`)
    return cell === '1'
  }))
}

function buildLayers(rows: readonly string[] | undefined, max: number, label: string): readonly number[] {
  if (!rows) return Array<number>(BOARD_SIZE * BOARD_SIZE).fill(0)
  if (rows.length !== BOARD_SIZE || rows.some(row => row.length !== BOARD_SIZE)) throw new Error(`Campaign ${label} grid must be 8x8`)
  return rows.flatMap(row => [...row].map(cell => {
    const value = Number(cell)
    if (!Number.isInteger(value) || value < 0 || value > max) throw new Error(`Invalid ${label} cell: ${cell}`)
    return value
  }))
}

function makeLevel(index: number, spec: CampaignSpec): Level {
  const topology = buildTopology(spec.shape)
  const jelly = buildLayers(spec.jelly, 2, 'jelly')
  const frosting = buildLayers(spec.frosting, 5, 'frosting')
  const turtles = buildFlags(spec.turtles, 'turtles')
  for (let cell = 0; cell < BOARD_SIZE * BOARD_SIZE; cell++) {
    if (!topology.playable[cell] && (jelly[cell] || frosting[cell] || turtles[cell])) throw new Error(`Campaign level ${index} has a layer on void cell ${cell}`)
    if (turtles[cell] && (frosting[cell]! < 1 || frosting[cell]! > 2)) throw new Error(`Campaign level ${index} turtle cell ${cell} needs 1-2 frosting layers`)
  }
  const activeColors = ACTIVE_COLORS[spec.colors]
  const targetColor = spec.targetColor ?? activeColors[0]!
  if (!activeColors.includes(targetColor)) throw new Error(`Campaign level ${index} targets an inactive color`)
  const targetCount = spec.targetCount ?? 0
  const jellyTotal = jelly.reduce((total, layers) => total + layers, 0)
  const frostingTotal = frosting.reduce((total, layers) => total + layers, 0)
  const weights: Level['weights'] = spec.colors === 4 ? [1, 1, 1, 1, 0, 0] : [1, 1, 1, 1, 1, 0]
  const baseScore = 900 + spec.moves * 30 + targetCount * 25 + jellyTotal * 20 + frostingTotal * 30
  return LevelSchema.parse({
    id: 'level-' + index,
    version: 1,
    title: 'Level ' + index,
    topology,
    moves: spec.moves,
    targetColor,
    targetCount,
    starThresholds: [baseScore, Math.round(baseScore * 1.65)],
    weights,
    seed: 100 + index,
    jelly,
    frosting,
    turtles,
  })
}

// The opening 20 levels follow the reference levels' direct per-level order as
// inspiration: 10 Order, 7 Light up and 3 Jelly Order; 4/5 colors; 15-30 moves;
// shaped boards plus jelly and layered frosting. Layouts, layer placements and
// exact counts are original 8x8 designs, not copied tile maps. Unsupported
// reference features such as special spawners are intentionally omitted.
export const levels: readonly Level[] = [
  // Order, 4 colors, clean opening board.
  makeLevel(1, {
    moves: 28,
    colors: 4,
    targetColor: 'red',
    targetCount: 32,
    shape: [
      '.######.',
      '########',
      '########',
      '########',
      '########',
      '########',
      '########',
      '.######.',
    ],
  }),
  // Order, 4 colors, first layered frosting.
  makeLevel(2, {
    moves: 25,
    colors: 4,
    targetColor: 'blue',
    targetCount: 22,
    shape: [
      '..####..',
      '.######.',
      '.######.',
      '########',
      '########',
      '.######.',
      '.######.',
      '..####..',
    ],
    frosting: [
      '00000000',
      '00000000',
      '01100110',
      '01100110',
      '00111100',
      '01100110',
      '00100100',
      '00000000',
    ],
  }),
  // Order, 4 colors, stepped board with mixed frosting layers.
  makeLevel(3, {
    moves: 25,
    colors: 4,
    targetColor: 'green',
    targetCount: 24,
    shape: [
      '...##...',
      '..####..',
      '.##..##.',
      '########',
      '########',
      '.##..##.',
      '..####..',
      '...##...',
    ],
    frosting: [
      '00000000',
      '00000000',
      '02200220',
      '11000011',
      '00222200',
      '00000000',
      '00000000',
      '00000000',
    ],
    turtles: [
      '00000000',
      '00000000',
      '00000000',
      '00000000',
      '00111100',
      '00000000',
      '00000000',
      '00000000',
    ],
  }),
  // Order, 5 colors, wider frosting mix.
  makeLevel(4, {
    moves: 25,
    colors: 5,
    targetColor: 'yellow',
    targetCount: 28,
    shape: [
      '.######.',
      '########',
      '########',
      '.######.',
      '.######.',
      '########',
      '########',
      '.######.',
    ],
    frosting: [
      '00000000',
      '00000000',
      '01100110',
      '02200220',
      '02111120',
      '00222200',
      '01100110',
      '00000000',
    ],
  }),
  // Light-up/jelly, 4 colors, short 15-move intro; rows 3-4 form a central bridge so every jelly cell is normally matchable.
  makeLevel(5, {
    moves: 15,
    colors: 4,
    targetColor: 'red',
    shape: [
      '...##...',
      '..####..',
      '.##..##.',
      '########',
      '########',
      '.##..##.',
      '..####..',
      '...##...',
    ],
    jelly: [
      '00011000',
      '00111100',
      '00100100',
      '11011011',
      '00011000',
      '00100100',
      '00000000',
      '00000000',
    ],
  }),
  // Light-up/jelly, 5 colors, double-jelly center.
  makeLevel(6, {
    moves: 25,
    colors: 5,
    targetColor: 'green',
    shape: [
      '..####..',
      '########',
      '########',
      '.##..##.',
      '.##..##.',
      '########',
      '########',
      '..####..',
    ],
    jelly: [
      '00111100',
      '02222220',
      '01111110',
      '02200220',
      '01100110',
      '00222200',
      '00222200',
      '00000000',
    ],
  }),
  // Light-up/jelly, 5 colors, jelly plus edge frosting.
  makeLevel(7, {
    moves: 25,
    colors: 5,
    targetColor: 'purple',
    shape: [
      '.######.',
      '########',
      '########',
      '########',
      '.######.',
      '########',
      '########',
      '.######.',
    ],
    jelly: [
      '00011000',
      '00111100',
      '00111100',
      '00111100',
      '00011000',
      '00000000',
      '00011000',
      '00000000',
    ],
    frosting: [
      '00000000',
      '10000001',
      '11000011',
      '11000011',
      '01100110',
      '00000000',
      '00000000',
      '00000000',
    ],
  }),
  // Order, 5 colors, tough top-layer frosting.
  makeLevel(8, {
    moves: 30,
    colors: 5,
    targetColor: 'purple',
    targetCount: 32,
    shape: [
      '########',
      '########',
      '########',
      '.######.',
      '.######.',
      '########',
      '########',
      '########',
    ],
    frosting: [
      '00000000',
      '00055000',
      '00000000',
      '00055000',
      '00055000',
      '00000000',
      '00000000',
      '00000000',
    ],
  }),
  // Light-up/jelly, 4 colors, jelly with side frosting.
  makeLevel(9, {
    moves: 25,
    colors: 4,
    targetColor: 'blue',
    shape: [
      '..####..',
      '.##..##.',
      '##.##.##',
      '##.##.##',
      '##.##.##',
      '##.##.##',
      '.##..##.',
      '..####..',
    ],
    jelly: [
      '00111100',
      '01100110',
      '00011000',
      '00011000',
      '00011000',
      '00000000',
      '00000000',
      '00000000',
    ],
    frosting: [
      '00000000',
      '00000000',
      '11000011',
      '11000011',
      '00000000',
      '11000011',
      '00000000',
      '00000000',
    ],
  }),
  // Order, 5 colors, three frosting strengths.
  makeLevel(10, {
    moves: 27,
    colors: 5,
    targetColor: 'yellow',
    targetCount: 32,
    shape: [
      '.######.',
      '########',
      '.######.',
      '########',
      '########',
      '.######.',
      '########',
      '.######.',
    ],
    frosting: [
      '00000000',
      '00000000',
      '01100110',
      '02222220',
      '00333300',
      '01100110',
      '00000000',
      '00000000',
    ],
  }),
  // Order, 4 colors, compact board with double frosting.
  makeLevel(11, {
    moves: 27,
    colors: 4,
    targetColor: 'green',
    targetCount: 30,
    shape: [
      '..####..',
      '.######.',
      '########',
      '########',
      '########',
      '########',
      '.######.',
      '..####..',
    ],
    frosting: [
      '00000000',
      '00000000',
      '00111100',
      '02200220',
      '02222220',
      '00111100',
      '00000000',
      '00000000',
    ],
  }),
  // Light-up/jelly, 5 colors, all-playable jelly cover.
  makeLevel(12, {
    moves: 25,
    colors: 5,
    targetColor: 'blue',
    shape: [
      '.#####..',
      '#######.',
      '########',
      '.######.',
      '.######.',
      '########',
      '.#######',
      '..#####.',
    ],
    jelly: [
      '01111100',
      '11111110',
      '11111111',
      '01111110',
      '01111110',
      '11111111',
      '01111111',
      '00111110',
    ],
  }),
  // Jelly order, 5 colors, mixed jelly and frosting.
  makeLevel(13, {
    moves: 30,
    colors: 5,
    targetColor: 'purple',
    targetCount: 24,
    shape: [
      '.######.',
      '########',
      '########',
      '########',
      '########',
      '########',
      '########',
      '..####..',
    ],
    jelly: [
      '01111110',
      '01111110',
      '01111110',
      '00111100',
      '00111100',
      '01111110',
      '01111110',
      '00111100',
    ],
    frosting: [
      '00000000',
      '10000001',
      '10000001',
      '00022000',
      '00022000',
      '10000001',
      '10000001',
      '00000000',
    ],
  }),
  // Order, 5 colors, hourglass board with double frosting.
  makeLevel(14, {
    moves: 25,
    colors: 5,
    targetColor: 'red',
    targetCount: 24,
    shape: [
      '..####..',
      '.######.',
      '########',
      '##.##.##',
      '##.##.##',
      '########',
      '.######.',
      '..####..',
    ],
    frosting: [
      '00000000',
      '00000000',
      '02200220',
      '02022020',
      '02022020',
      '00000000',
      '00000000',
      '00000000',
    ],
  }),
  // Light-up/jelly, 5 colors, jelly and frosting combo.
  makeLevel(15, {
    moves: 25,
    colors: 5,
    targetColor: 'yellow',
    shape: [
      '.##..##.',
      '########',
      '########',
      '########',
      '########',
      '########',
      '########',
      '.##..##.',
    ],
    jelly: [
      '01100110',
      '01100110',
      '00222200',
      '01100110',
      '00222200',
      '01100110',
      '00111100',
      '00000000',
    ],
    frosting: [
      '00000000',
      '10000001',
      '20000002',
      '10000001',
      '20000002',
      '10000001',
      '10000001',
      '00000000',
    ],
  }),
  // Jelly order, 5 colors, double-jelly layers.
  makeLevel(16, {
    moves: 25,
    colors: 5,
    targetColor: 'green',
    targetCount: 22,
    shape: [
      '..####..',
      '.######.',
      '########',
      '########',
      '########',
      '########',
      '.######.',
      '..####..',
    ],
    jelly: [
      '00000000',
      '00111100',
      '01111110',
      '02222220',
      '02222220',
      '02222220',
      '00000000',
      '00000000',
    ],
  }),
  // Order, 5 colors, high-layer frosting showcase.
  makeLevel(17, {
    moves: 27,
    colors: 5,
    targetColor: 'yellow',
    targetCount: 32,
    shape: [
      '.######.',
      '########',
      '.######.',
      '########',
      '########',
      '.######.',
      '########',
      '########',
    ],
    frosting: [
      '00000000',
      '00000000',
      '01100110',
      '01100110',
      '10045001',
      '02100210',
      '01144000',
      '00000000',
    ],
  }),
  // Light-up/jelly, 5 colors, large double-jelly board.
  makeLevel(18, {
    moves: 30,
    colors: 5,
    targetColor: 'red',
    shape: [
      '########',
      '.######.',
      '########',
      '########',
      '########',
      '########',
      '.######.',
      '########',
    ],
    jelly: [
      '00111100',
      '00222200',
      '00222200',
      '02200220',
      '00222200',
      '02200220',
      '00222200',
      '00111100',
    ],
  }),
  // Jelly order, 5 colors, ring board with mixed layers.
  makeLevel(19, {
    moves: 27,
    colors: 5,
    targetColor: 'blue',
    targetCount: 16,
    shape: [
      '.######.',
      '.##..##.',
      '##.##.##',
      '##.##.##',
      '##.##.##',
      '##.##.##',
      '.##..##.',
      '.######.',
    ],
    jelly: [
      '00000000',
      '00000000',
      '11011011',
      '00011000',
      '00011000',
      '00022000',
      '00000000',
      '00011000',
    ],
    frosting: [
      '00000000',
      '00000000',
      '00000000',
      '00000000',
      '00000000',
      '00000000',
      '02000200',
      '03000000',
    ],
  }),
  // Order, 5 colors, late frostings.
  makeLevel(20, {
    moves: 28,
    colors: 5,
    targetColor: 'purple',
    targetCount: 32,
    shape: [
      '..####..',
      '.######.',
      '########',
      '########',
      '.######.',
      '.######.',
      '########',
      '..####..',
    ],
    frosting: [
      '00000000',
      '00000000',
      '02200220',
      '00222200',
      '00300300',
      '00050000',
      '00200200',
      '00000000',
    ],
  }),
]
