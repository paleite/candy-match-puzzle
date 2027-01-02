// Strict schema for reference-level JSONL produced from the King levels_batched.db.
// Bounds and presence rules are derived from the full 23,765-level extraction (bundle 1.339.0.2).
// Every numeric field is an integer; there are no floating-point fields in the data.

import { z } from 'zod'

const int = (min, max) => z.number().int().min(min).max(max)

export const TILE_PROPERTY_TOKENS = Object.freeze([
  '000', '001', '002', '003', '004', '005', '006', '007', '008', '009', '010', '011', '012', '013',
  '017', '019', '020', '021', '022', '023', '024', '025', '026', '027', '028', '030', '035',
  '036', '038', '039', '040', '041', '042', '043', '044', '045', '046', '047', '049', '051', '052',
  '054', '055', '056', '057', '058', '059', '060', '061', '062', '066', '068', '071', '072',
  '079', '080', '081', '082', '083', '086', '087', '088', '089', '090', '094', '095', '096',
  '107', '108', '109', '110', '111', '112', '113', '114', '115', '116', '117', '118', '119', '120',
  '122', '123', '124', '125', '127', '128', '129', '130', '131', '132', '133', '134', '135', '136',
  '137', '140', '141', '142', '143', '144', '145', '146', '147', '148', '149', '150', '151',
  '152', '153', '154', '155', '156', '157', '158', '159', '160', '161', '162', '163', '164', '165',
  '166', '167', '168', '169', '170', '171', '172', '173', '174', '175', '176', '177', '178',
  '179', '180', '181', '182', '183', '184', '185', '186', '187', '188', '189', '190', '191', '192',
  '193', '194', '195', '196', '197', '198', '199', '200', '201', '211', '214', '215', '216',
  '217', '218', '219', '220', '221', '222', '223', '224', '225', '226', '227', '228', '230', '231',
  '232', '233', '234', '235', '236', '906', '912', '914', '920',
])
const TILE_PROPERTY_TOKEN_SET = new Set(TILE_PROPERTY_TOKENS)

const tileCellSchema = z.string()
  .min(3)
  .max(42)
  .regex(/^(?:\d{3})+$/, 'tile cell must concatenate 3-digit property tokens')
  .refine(cell => {
    for (let i = 0; i < cell.length; i += 3) {
      if (!TILE_PROPERTY_TOKEN_SET.has(cell.slice(i, i + 3))) return false
    }
    return true
  }, 'tile cell contains an unknown property token')

const tileRowSchema = z.array(tileCellSchema).length(9)
const tileMap9Schema = z.array(tileRowSchema).length(9)
const tileMapSchema = z.union([tileMap9Schema, z.array(tileRowSchema).length(11)])

const preferredColorsSchema = z.array(int(0, 5))
  .min(2)
  .max(6)
  .refine(colors => new Set(colors).size === colors.length, 'preferredColors must be unique')

const scoreTargetsSchema = z.tuple([int(0, 20_000_000), int(0, 20_000_000), int(0, 20_000_000)])
  .refine(([bronze, silver, gold]) => bronze <= silver && silver <= gold, 'scoreTargets must be nondecreasing')

const levelTypeSchema = z.array(z.enum(['Explosive', 'Excavation', 'Endurance', 'Sniping', 'LimitedPlaySpace', 'Puzzle'])).max(2)

const itemsToOrderSchema = z.array(z.strictObject({
  item: int(1, 43),
  quantity: int(0, 500),
})).min(1).max(3).refine(items => new Set(items.map(entry => entry.item)).size === items.length, 'item ids must be unique')

const objectiveSchemaByType = {
  ORDER: z.strictObject({ type: z.literal('ORDER'), amount: int(1, 205), item: int(1, 42) }),
  INGREDIENTS: z.strictObject({ type: z.literal('INGREDIENTS'), amount: int(1, 205) }),
  JELLY: z.strictObject({ type: z.literal('JELLY'), amount: int(1, 205).optional() }),
  RAINBOW_RAPIDS: z.strictObject({ type: z.literal('RAINBOW_RAPIDS'), amount: int(1, 205) }),
}
const objectiveSchema = z.discriminatedUnion('type', Object.values(objectiveSchemaByType))
const objectivesSchema = z.array(objectiveSchema).min(1).max(3)

const tileGroupPointSchema = z.tuple([int(0, 8), int(0, 10)])
const tileGroupTilesSchema = z.array(tileGroupPointSchema).min(3).max(9)
const fourTileGroupTilesSchema = z.array(tileGroupPointSchema).length(4)
const baseTileGroupVariants = [
  z.strictObject({ type: z.literal('gummyRope'), tiles: tileGroupTilesSchema, params: z.strictObject({}) }),
  z.strictObject({ type: z.literal('heavyLayered'), tiles: fourTileGroupTilesSchema, params: z.strictObject({}) }),
  z.strictObject({
    type: z.literal('colorCluster'),
    tiles: fourTileGroupTilesSchema,
    params: z.strictObject({ colors: z.enum(['0000', '1111', '2222', '3102', '3333']) }),
  }),
]
const baseTileGroupsSchema = z.array(z.discriminatedUnion('type', baseTileGroupVariants)).max(12)
const dropDownTileGroupsSchema = z.array(z.discriminatedUnion('type', [
  ...baseTileGroupVariants,
  z.strictObject({
    type: z.literal('nest'),
    tiles: fourTileGroupTilesSchema,
    params: z.strictObject({ strength: int(1, 5) }),
  }),
])).max(12)

const cannonEntrySchema = z.array(int(26, 219))
  .min(1)
  .max(24)
  .refine(entry => entry.length <= 7 || [18, 19, 20, 21, 24].includes(entry.length), 'unexpected cannon entry length')
const cannonsSchema = z.array(cannonEntrySchema).min(1).max(28)
const ammoCannonsSchema = z.array(z.array(int(26, 219)).min(1).max(7)).max(28)

const orlockObjectDataSchema = z.tuple([int(0, 8), int(0, 8), int(1, 9), int(1, 9), int(1, 42), int(1, 200)])
const orlockArrayDataSchema = z.tuple([int(0, 8), int(0, 8), int(1, 9), int(1, 9), int(1, 39), int(1, 400)])
const orlockObjectSchema = z.strictObject({
  data: orlockObjectDataSchema,
  skin: z.literal(0),
  type: z.literal(0),
})
const orlocksPerLevelSchema = z.union([
  z.array(orlockObjectSchema).max(56),
  z.array(orlockArrayDataSchema).max(56),
])
const orlocks05Schema = z.array(orlockArrayDataSchema).max(56)
const orlocks06Schema = z.array(orlockObjectSchema).max(56)

const skullSchema = z.tuple([int(0, 8), int(0, 10), int(0, 13), z.boolean(), z.boolean()])
const skullsSchema = z.array(skullSchema).max(46)

const gateSchema = z.tuple([
  z.tuple([int(0, 8), int(0, 8)]),
  z.tuple([int(0, 8), int(0, 8)]),
  z.tuple([int(0, 3)]),
  z.tuple([int(0, 3)]),
])
const gatesSchema = z.array(gateSchema).max(81)

const portalEndpointSchema = z.tuple([int(0, 8), int(0, 8), z.literal(14)])
const portalSchema = z.tuple([portalEndpointSchema, portalEndpointSchema])
const portalsSchema = z.array(portalSchema).max(45)

const candyCobraSchema = z.tuple([int(0, 8), int(0, 8), int(1, 5), int(0, 8), int(0, 8)])
const candyCobrasSchema = z.array(candyCobraSchema).min(1).max(18)

const candyBarRowSchema = z.tuple([
  int(0, 8), int(0, 8),
  z.null(), z.null(), z.null(), z.null(), z.null(),
  z.null(), z.null(), z.null(), z.null(), z.null(),
])
const candyBarsSchema = z.tuple([candyBarRowSchema, candyBarRowSchema])

const wonderfulWrapperSchema = z.tuple([
  int(0, 8), int(0, 8), int(1, 2),
  int(-1, 5), int(-1, 5), int(-1, 5), int(-1, 5), int(-1, 5),
  int(44, 49), int(44, 49),
  int(-1, 5), int(-1, 5),
])
const wonderfulWrappersSchema = z.array(wonderfulWrapperSchema).min(1).max(24)

const randomConfigSchema = z.strictObject({
  mode: z.enum(['Numbers Pool', 'Seed Pool']),
  modeModifier: z.enum(['Default', 'Tutorial Only']),
  seedPool: z.array(int(0, 2)).length(1),
})

const numericLevelIdSchema = z.string()
  .regex(/^[1-9]\d*$/, 'levelId string must be a canonical positive integer')
  .refine(value => {
    const number = Number(value)
    return Number.isSafeInteger(number) && number >= 108560 && number <= 1702157
  }, 'levelId string is outside the observed numeric range')
const levelIdSchema = z.union([int(0, 1_443_500), numericLevelIdSchema])

const nameSchema = z.string()
  .min(17)
  .max(49)
  .regex(/^[A-Za-z0-9_]+$/, 'name must contain only letters, digits and underscores')

const GAME_MODES = Object.freeze([
  'Order',
  'Light up',
  'Jelly Order',
  'Drop down',
  'Order Drop Down',
  'Jelly Drop down',
  'Rainbow Rapids',
  'Rainbow Rapids Order',
  'Rainbow Rapids Jelly',
  'Rainbow Rapids Drop Down',
])
const PROTOCOL_GAME_MODES = Object.freeze({
  '0.3': GAME_MODES,
  '0.5.0': Object.freeze(['Order', 'Jelly Order', 'Order Drop Down', 'Rainbow Rapids Order']),
  '0.6.0': GAME_MODES,
})
// Game modes are combinations of three orthogonal capabilities:
// - Order modes require _itemsToOrder.
// - Drop-down modes require ingredients and may carry the ingredient screen/spawn fields.
// - Rainbow Rapids modes require rainbowRapidsTargets; the base mode has no side objectives,
//   while variants may carry mode-compatible side objectives.
// Legacy event fields (Moon Struck, Time Candy, named levels, etc.) occur only in some old
// 0.3 levels, but their absence is tied to content generation rather than mode mechanics, so
// they are deliberately left optional in 0.3 instead of being mode-gated (avoid overfitting).
const ORDER_MODES = new Set(['Order', 'Jelly Order', 'Order Drop Down', 'Rainbow Rapids Order'])
const DROP_DOWN_MODES = new Set(['Drop down', 'Order Drop Down', 'Jelly Drop down', 'Rainbow Rapids Drop Down'])
const RAINBOW_MODES = new Set(['Rainbow Rapids', 'Rainbow Rapids Order', 'Rainbow Rapids Jelly', 'Rainbow Rapids Drop Down'])
const JELLY_OBJECTIVE_MODES = new Set(['Light up', 'Jelly Order', 'Jelly Drop down', 'Rainbow Rapids Jelly'])
const DROP_DOWN_ONLY_FIELDS = new Set([
  'ingredients',
  'ingredientSpawnDensity',
  'maxNumIngredientsOnScreen',
  'numIngredientsOnScreen',
])
// legacy 0.3 level profiles: these modes always emitted qa/levelType; other modes
// kept them optional until the 0.5/0.6 protocols required them globally.
const LEGACY_MODE_REQUIRED_FIELDS = {
  qa: new Set(['Jelly Order', 'Order Drop Down', 'Rainbow Rapids', 'Rainbow Rapids Order', 'Rainbow Rapids Jelly', 'Rainbow Rapids Drop Down']),
  levelType: new Set(['Order Drop Down', 'Rainbow Rapids', 'Rainbow Rapids Order', 'Rainbow Rapids Jelly', 'Rainbow Rapids Drop Down']),
}

function objectivesSchemaForMode(mode) {
  const types = []
  if (ORDER_MODES.has(mode)) types.push('ORDER')
  if (DROP_DOWN_MODES.has(mode)) types.push('INGREDIENTS')
  if (JELLY_OBJECTIVE_MODES.has(mode)) types.push('JELLY')
  if (RAINBOW_MODES.has(mode)) types.push('RAINBOW_RAPIDS')
  return z.array(z.discriminatedUnion('type', types.map(type => objectiveSchemaByType[type])))
    .min(1)
    .max(3)
    .superRefine((objectives, context) => {
      for (const type of types) {
        if (!objectives.some(objective => objective.type === type)) {
          context.addIssue({ code: 'custom', path: [], message: `${mode} objectives must include a ${type} objective` })
        }
      }
    })
}

const LEVEL_FIELD_SCHEMAS = {
  protocolVersion: z.enum(['0.3', '0.5.0', '0.6.0']),
  numberOfColours: int(2, 6),
  preferredColors: preferredColorsSchema,
  boardRows: z.union([z.literal(9), z.literal(11)]),
  boardColumns: z.literal(9),
  randomSeed: int(0, 520_000),
  qa: z.literal(false),
  disablePreLevelBoosters: z.boolean(),
  scoreTargets: scoreTargetsSchema,
  moveLimit: int(14, 37),
  gameModeName: z.enum(GAME_MODES),
  levelType: levelTypeSchema,
  tileMap: tileMapSchema,
  tileGroups: baseTileGroupsSchema,
  _itemsToOrder: itemsToOrderSchema,
  levelDefinitionId_meta: int(100_101_615, 111_191_444),
  version_meta: int(3, 475),
  id_meta: int(1, 23_765),
  stripedRowCandySpawn: int(0, 15),
  stripedColumnCandySpawn: int(0, 20),
  colorBombSpawn: int(0, 20),
  stripedCandySpawn: int(0, 8),
  wrappedCandySpawn: int(0, 10),
  ingredients: z.tuple([z.literal(0), int(1, 60)]),
  stripedRowCandyMax: int(0, 100),
  fishMax: int(0, 100),
  fishSpawn: int(0, 10),
  episodeId: z.union([z.literal(0), z.literal(6)]),
  levelId: levelIdSchema,
  luckyCandyMax: int(0, 1000),
  luckyCandySpawn: int(0, 6),
  portals: portalsSchema,
  cannons: cannonsSchema,
  ammoCannons: ammoCannonsSchema,
  evilSpawnerCount: int(0, 28),
  ingredientSpawnDensity: int(0, 20),
  stripedCandyMax: int(0, 50),
  licoriceMax: int(0, 1000),
  licoriceSpawn: int(0, 21),
  maxNumIngredientsOnScreen: int(0, 25),
  wrappedCandyMax: int(0, 100),
  colorBombMax: int(0, 101),
  pepperCandyExplosionTurns: int(0, 99),
  numIngredientsOnScreen: int(0, 36),
  objectives: objectivesSchema,
  gates: gatesSchema,
  isOwlModeEnabled: z.literal(false),
  mulockCandyMax: int(0, 100),
  mulockCandySpawn: int(0, 123_123),
  pepperCandyMax: z.literal(0),
  pepperCandySpawn: z.literal(0),
  mysteryCandyMax: z.literal(0),
  mysteryCandySpawn: z.literal(0),
  chameleonCandyMax: z.literal(0),
  chameleonCandySpawn: z.literal(0),
  stripedColumnCandyMax: int(0, 200),
  fallingIcingMax: int(0, 999),
  fallingIcingSpawn: int(0, 10),
  fallingIcingLevel: int(0, 5),
  shieldMax: int(0, 999),
  shieldSpawn: int(0, 33),
  shieldLevel: int(0, 3),
  evilSpawnerElements: z.array(int(2, 53)).max(5),
  evilSpawnerAmount: int(1, 8),
  evilSpawnerInterval: int(2, 5),
  orlocks: orlocksPerLevelSchema,
  skulls: skullsSchema,
  leftWeightToTriggerMoonStruck: int(0, 10),
  initialMovesDuringMoonStruck: int(0, 5),
  rightWeightToTriggerMoonStruck: int(0, 10),
  frogStomachSize: z.literal(0),
  totalWeightToTriggerMoonStruck: int(0, 20),
  useSplitWeightConditionToTriggerMoonStruck: z.literal(false),
  maxAllowedScaleDiff: int(0, 9),
  useTotalWeightConditionToTriggerMoonStruck: z.literal(false),
  initialMovesUntilMoonStruck: int(0, 20),
  name: nameSchema,
  extraMovesMin: z.literal(0),
  extraMovesSpawn: z.literal(0),
  timeCandyMax: z.union([z.literal(0), z.literal(9)]),
  timeCandySpawn: z.union([z.literal(0), z.literal(9)]),
  extraMovesSpawnRate: z.union([z.literal(0), z.literal(5)]),
  candyCobras: candyCobrasSchema,
  custom_score_match: z.union([
    z.literal(538),
    z.literal(6000),
    z.literal(7000),
    z.literal(9000),
    z.literal(10_000),
    z.literal(111_111),
  ]),
  randomConfig: randomConfigSchema,
  rainbowRapidsTargets: int(1, 36),
  butterscotchBashers: z.tuple([]),
  candyBars: candyBarsSchema,
  wonderfulWrappers: wonderfulWrappersSchema,
}

const CORE_REQUIRED_FIELDS = [
  'protocolVersion',
  'numberOfColours',
  'randomSeed',
  'scoreTargets',
  'moveLimit',
  'gameModeName',
  'tileMap',
  'levelDefinitionId_meta',
  'version_meta',
  'id_meta',
]
const PROTOCOL_REQUIRED_FIELDS = {
  '0.3': [...CORE_REQUIRED_FIELDS],
  '0.5.0': [...CORE_REQUIRED_FIELDS, 'boardRows', 'boardColumns', 'qa', 'levelType', '_itemsToOrder'],
  '0.6.0': [...CORE_REQUIRED_FIELDS, 'boardRows', 'boardColumns', 'qa', 'disablePreLevelBoosters', 'levelType', 'orlocks'],
}
const LEGACY_ONLY_FIELDS = [
  'cannons',
  'ammoCannons',
  'evilSpawnerCount',
  'pepperCandyExplosionTurns',
  'objectives',
  'isOwlModeEnabled',
  'pepperCandyMax',
  'pepperCandySpawn',
  'mysteryCandyMax',
  'mysteryCandySpawn',
  'chameleonCandyMax',
  'chameleonCandySpawn',
  'evilSpawnerInterval',
  'leftWeightToTriggerMoonStruck',
  'initialMovesDuringMoonStruck',
  'rightWeightToTriggerMoonStruck',
  'frogStomachSize',
  'totalWeightToTriggerMoonStruck',
  'useSplitWeightConditionToTriggerMoonStruck',
  'maxAllowedScaleDiff',
  'useTotalWeightConditionToTriggerMoonStruck',
  'initialMovesUntilMoonStruck',
  'name',
  'extraMovesMin',
  'extraMovesSpawn',
  'timeCandyMax',
  'timeCandySpawn',
  'extraMovesSpawnRate',
  'custom_score_match',
  'randomConfig',
  'butterscotchBashers',
  'candyBars',
]
const PROTOCOL_ABSENT_FIELDS = {
  '0.3': [],
  '0.5.0': LEGACY_ONLY_FIELDS,
  '0.6.0': [...LEGACY_ONLY_FIELDS, 'episodeId', 'levelId', 'tileGroups'],
}
const MODE_REQUIRED_FIELDS = {
  _itemsToOrder: ORDER_MODES,
  ingredients: DROP_DOWN_MODES,
  rainbowRapidsTargets: RAINBOW_MODES,
}
// Protocol-specific field overrides keep package-version shapes precise without changing
// the shared field catalog.
const PROTOCOL_FIELD_OVERRIDES = {
  '0.3': {},
  '0.5.0': {
    boardRows: z.literal(9),
    tileMap: tileMap9Schema,
    episodeId: z.literal(0),
    levelId: numericLevelIdSchema,
    orlocks: orlocks05Schema,
  },
  '0.6.0': {
    boardRows: z.literal(9),
    tileMap: tileMap9Schema,
    orlocks: orlocks06Schema,
  },
}

function buildModeVariant(protocol, mode) {
  const required = new Set(PROTOCOL_REQUIRED_FIELDS[protocol])
  const absent = new Set(PROTOCOL_ABSENT_FIELDS[protocol])
  const overrides = PROTOCOL_FIELD_OVERRIDES[protocol]
  const shape = {}
  for (const [key, defaultSchema] of Object.entries(LEVEL_FIELD_SCHEMAS)) {
    if (absent.has(key)) continue
    if (DROP_DOWN_ONLY_FIELDS.has(key) && !DROP_DOWN_MODES.has(mode)) continue
    if (key === 'objectives') {
      if (mode === 'Rainbow Rapids') continue
      shape[key] = objectivesSchemaForMode(mode).optional()
      continue
    }
    if (key === 'tileGroups') {
      shape[key] = (DROP_DOWN_MODES.has(mode) ? dropDownTileGroupsSchema : baseTileGroupsSchema).optional()
      continue
    }
    const schema = overrides[key] ?? defaultSchema
    if (key === 'protocolVersion') {
      shape[key] = z.literal(protocol)
    } else if (key === 'gameModeName') {
      shape[key] = z.literal(mode)
    } else if (key in MODE_REQUIRED_FIELDS) {
      if (MODE_REQUIRED_FIELDS[key].has(mode)) shape[key] = schema
    } else if (LEGACY_MODE_REQUIRED_FIELDS[key]?.has(mode)) {
      shape[key] = schema
    } else {
      shape[key] = required.has(key) ? schema : schema.optional()
    }
  }
  return z.strictObject(shape)
}

function buildProtocolSchema(protocol) {
  return z.discriminatedUnion('gameModeName', PROTOCOL_GAME_MODES[protocol].map(mode => buildModeVariant(protocol, mode)))
}

const protocolLevelSchemas = ['0.3', '0.5.0', '0.6.0'].map(buildProtocolSchema)

// Flat JSON fields that are emitted as indivisible configuration groups in the bundle.
const TOGETHER_FIELD_GROUPS = [
  ['timeCandyMax', 'timeCandySpawn'],
  ['chameleonCandyMax', 'chameleonCandySpawn', 'mysteryCandyMax', 'mysteryCandySpawn'],
  ['evilSpawnerAmount', 'evilSpawnerElements'],
  [
    'leftWeightToTriggerMoonStruck',
    'initialMovesDuringMoonStruck',
    'rightWeightToTriggerMoonStruck',
    'totalWeightToTriggerMoonStruck',
    'useSplitWeightConditionToTriggerMoonStruck',
    'maxAllowedScaleDiff',
    'useTotalWeightConditionToTriggerMoonStruck',
    'initialMovesUntilMoonStruck',
  ],
]

function countTileCellsWithToken(tileMap, token) {
  let count = 0
  for (const row of tileMap) {
    for (const cell of row) {
      for (let offset = 0; offset < cell.length; offset += 3) {
        if (cell.slice(offset, offset + 3) === token) {
          count++
          break
        }
      }
    }
  }
  return count
}

function sameNumberArrays(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function tileCellsConnected(tiles) {
  const remaining = new Set(tiles.map(([x, y]) => `${x},${y}`))
  const pending = [tiles[0]]
  const visited = new Set([`${tiles[0][0]},${tiles[0][1]}`])
  while (pending.length > 0) {
    const [x, y] = pending.pop()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${x + dx},${y + dy}`
      if (remaining.has(key) && !visited.has(key)) {
        visited.add(key)
        pending.push([x + dx, y + dy])
      }
    }
  }
  return visited.size === remaining.size
}

export const ReferenceLevelSchema = z.discriminatedUnion('protocolVersion', protocolLevelSchemas).superRefine((level, context) => {
  if ((level.boardRows === undefined) !== (level.boardColumns === undefined)) {
    context.addIssue({ code: 'custom', path: ['boardColumns'], message: 'boardRows and boardColumns must appear together' })
  }
  if (level.boardRows !== undefined && level.boardRows !== level.tileMap.length) {
    context.addIssue({ code: 'custom', path: ['boardRows'], message: 'boardRows must equal tileMap row count' })
  }
  if (level.boardRows === undefined && level.tileMap.length !== 9) {
    context.addIssue({ code: 'custom', path: ['tileMap'], message: 'tileMap without boardRows must have 9 rows' })
  }
  if (level.preferredColors && level.preferredColors.length !== level.numberOfColours) {
    context.addIssue({ code: 'custom', path: ['preferredColors'], message: 'preferredColors length must equal numberOfColours' })
  }
  if (level.levelId !== undefined && level.episodeId === undefined) {
    context.addIssue({ code: 'custom', path: ['levelId'], message: 'levelId requires episodeId' })
  }
  if ((level.cannons === undefined) !== (level.evilSpawnerCount === undefined)) {
    context.addIssue({ code: 'custom', path: ['cannons'], message: 'cannons and evilSpawnerCount must appear together' })
  }
  if (level.ammoCannons !== undefined && level.cannons === undefined) {
    context.addIssue({ code: 'custom', path: ['ammoCannons'], message: 'ammoCannons requires cannons' })
  }
  if (level.ammoCannons !== undefined && level.cannons !== undefined && level.ammoCannons.length > level.cannons.length) {
    context.addIssue({ code: 'custom', path: ['ammoCannons'], message: 'ammoCannons cannot outnumber cannons' })
  }
  if (level.cannons !== undefined) {
    const cannonCells = countTileCellsWithToken(level.tileMap, '005')
    if (level.cannons.length !== cannonCells) {
      context.addIssue({
        code: 'custom',
        path: ['cannons'],
        message: `cannons length must equal the number of tile cells containing token 005 (${cannonCells})`,
      })
    }
  }
  if (level.ammoCannons !== undefined && level.cannons !== undefined) {
    const expectedAmmoCannons = level.cannons.filter(entry => entry.length <= 7)
    const matches = expectedAmmoCannons.length === level.ammoCannons.length
      && expectedAmmoCannons.every((entry, index) => sameNumberArrays(entry, level.ammoCannons[index]))
    if (!matches) {
      context.addIssue({
        code: 'custom',
        path: ['ammoCannons'],
        message: 'ammoCannons must equal the cannons entries of length at most 7, in order',
      })
    }
  }
  for (const group of TOGETHER_FIELD_GROUPS) {
    const present = group.filter(field => level[field] !== undefined)
    if (present.length > 0 && present.length < group.length) {
      context.addIssue({
        code: 'custom',
        path: [present.length === 1 ? present[0] : group[0]],
        message: `${group.join(', ')} must appear together`,
      })
    }
  }
  if (level.timeCandyMax !== undefined && level.timeCandyMax !== level.timeCandySpawn) {
    context.addIssue({ code: 'custom', path: ['timeCandySpawn'], message: 'timeCandyMax and timeCandySpawn must have equal values' })
  }
  if (level.leftWeightToTriggerMoonStruck !== undefined) {
    const left = level.leftWeightToTriggerMoonStruck
    const right = level.rightWeightToTriggerMoonStruck
    const during = level.initialMovesDuringMoonStruck
    const total = level.totalWeightToTriggerMoonStruck
    const until = level.initialMovesUntilMoonStruck
    const maxDiff = level.maxAllowedScaleDiff
    if (left !== right) {
      context.addIssue({ code: 'custom', path: ['rightWeightToTriggerMoonStruck'], message: 'left and right Moon Struck weights must match' })
    }
    if (total !== left + right) {
      context.addIssue({ code: 'custom', path: ['totalWeightToTriggerMoonStruck'], message: 'total Moon Struck weight must equal left + right weight' })
    }
    if (until !== total) {
      context.addIssue({ code: 'custom', path: ['initialMovesUntilMoonStruck'], message: 'initialMovesUntilMoonStruck must equal totalWeightToTriggerMoonStruck' })
    }
    const active = total > 0
    if ((during > 0) !== active) {
      context.addIssue({ code: 'custom', path: ['initialMovesDuringMoonStruck'], message: 'Moon Struck duration must be positive exactly when the trigger is active' })
    }
    if ((maxDiff > 0) !== active) {
      context.addIssue({ code: 'custom', path: ['maxAllowedScaleDiff'], message: 'Moon Struck maxAllowedScaleDiff must be positive exactly when the trigger is active' })
    }
  }
  if (level.objectives !== undefined) {
    const orderObjectives = level.objectives.filter(objective => objective.type === 'ORDER')
    if (orderObjectives.length > 0) {
      const orderedItems = level._itemsToOrder ?? []
      const matches = orderedItems.length === orderObjectives.length
        && orderObjectives.every((objective, index) => objective.item === orderedItems[index].item && objective.amount === orderedItems[index].quantity)
      if (!matches) {
        context.addIssue({
          code: 'custom',
          path: ['objectives'],
          message: 'ORDER objectives must match _itemsToOrder item/quantity pairs in order',
        })
      }
    }
    level.objectives.forEach((objective, index) => {
      if (objective.type === 'INGREDIENTS' && objective.amount !== level.ingredients?.[1]) {
        context.addIssue({
          code: 'custom',
          path: ['objectives', index, 'amount'],
          message: 'INGREDIENTS objective amount must equal ingredients[1]',
        })
      }
      if (objective.type === 'RAINBOW_RAPIDS' && objective.amount !== level.rainbowRapidsTargets) {
        context.addIssue({
          code: 'custom',
          path: ['objectives', index, 'amount'],
          message: 'RAINBOW_RAPIDS objective amount must equal rainbowRapidsTargets',
        })
      }
    })
  }
  if (level.evilSpawnerInterval !== undefined && (level.evilSpawnerAmount === undefined || level.evilSpawnerElements === undefined)) {
    context.addIssue({ code: 'custom', path: ['evilSpawnerInterval'], message: 'evilSpawnerInterval requires evilSpawnerAmount and evilSpawnerElements' })
  }
  const hasExtraMovesMin = level.extraMovesMin !== undefined
  const hasExtraMovesSpawn = level.extraMovesSpawn !== undefined
  const hasExtraMovesSpawnRate = level.extraMovesSpawnRate !== undefined
  if (hasExtraMovesSpawn && hasExtraMovesSpawnRate) {
    context.addIssue({ code: 'custom', path: ['extraMovesSpawn'], message: 'extraMovesSpawn and extraMovesSpawnRate are mutually exclusive' })
  }
  if (hasExtraMovesMin !== (hasExtraMovesSpawn || hasExtraMovesSpawnRate)) {
    context.addIssue({ code: 'custom', path: ['extraMovesMin'], message: 'extraMovesMin must appear exactly with extraMovesSpawn or extraMovesSpawnRate' })
  }

  const rows = level.tileMap.length
  const checkCoordinate = (path, x, y) => {
    if (x < 0 || x >= 9 || y < 0 || y >= rows) {
      context.addIssue({ code: 'custom', path, message: `coordinate (${x}, ${y}) is outside the ${rows}x9 board` })
    }
  }
  level.tileGroups?.forEach((group, groupIndex) => {
    const seen = new Set()
    group.tiles.forEach(([x, y], tileIndex) => {
      checkCoordinate(['tileGroups', groupIndex, 'tiles', tileIndex], x, y)
      const key = `${x},${y}`
      if (seen.has(key)) {
        context.addIssue({ code: 'custom', path: ['tileGroups', groupIndex, 'tiles', tileIndex], message: 'tileGroup coordinates must be unique' })
      }
      seen.add(key)
    })
    if (seen.size === group.tiles.length && !tileCellsConnected(group.tiles)) {
      context.addIssue({ code: 'custom', path: ['tileGroups', groupIndex, 'tiles'], message: 'tileGroup tiles must be orthogonally connected' })
    }
  })
  level.skulls?.forEach((skull, index) => checkCoordinate(['skulls', index], skull[0], skull[1]))
  level.orlocks?.forEach((orlock, index) => {
    const data = Array.isArray(orlock) ? orlock : orlock.data
    checkCoordinate(['orlocks', index], data[0], data[1])
    if (data[0] + data[2] > 9 || data[1] + data[3] > rows) {
      context.addIssue({ code: 'custom', path: ['orlocks', index], message: 'orlock extent must stay inside the board' })
    }
  })
  level.portals?.forEach((portal, portalIndex) => {
    portal.forEach((endpoint, endpointIndex) => checkCoordinate(['portals', portalIndex, endpointIndex], endpoint[0], endpoint[1]))
  })
  level.gates?.forEach((gate, gateIndex) => {
    for (const endpointIndex of [0, 1]) {
      checkCoordinate(['gates', gateIndex, endpointIndex], gate[endpointIndex][0], gate[endpointIndex][1])
    }
  })
  level.candyCobras?.forEach((cobra, index) => {
    checkCoordinate(['candyCobras', index], cobra[0], cobra[1])
    const sameRow = cobra[1] === cobra[4] && cobra[0] !== cobra[3]
    const sameColumn = cobra[0] === cobra[3] && cobra[1] !== cobra[4]
    if (!sameRow && !sameColumn) {
      context.addIssue({ code: 'custom', path: ['candyCobras', index], message: 'candyCobra endpoints must share a row or column and differ' })
    }
  })
  level.wonderfulWrappers?.forEach((wrapper, index) => checkCoordinate(['wonderfulWrappers', index], wrapper[0], wrapper[1]))
  level.candyBars?.forEach((bar, index) => checkCoordinate(['candyBars', index], bar[0], bar[1]))
})

export const ReferenceLevelRowSchema = z.strictObject({
  ordinal: int(0, 23_764),
  levelNumber: int(1, 23_765),
  level: ReferenceLevelSchema,
}).superRefine((row, context) => {
  if (row.ordinal + 1 !== row.levelNumber) {
    context.addIssue({ code: 'custom', path: ['levelNumber'], message: 'levelNumber must equal ordinal + 1' })
  }
  if (row.level.id_meta !== row.levelNumber) {
    context.addIssue({ code: 'custom', path: ['level', 'id_meta'], message: 'level.id_meta must equal levelNumber' })
  }
})
