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
const tileMapSchema = z.array(tileRowSchema)
  .min(9)
  .max(11)
  .refine(rows => rows.length === 9 || rows.length === 11, 'tileMap must have 9 or 11 rows')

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

const objectiveSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ORDER'), amount: int(1, 205), item: int(1, 42) }),
  z.strictObject({ type: z.literal('INGREDIENTS'), amount: int(1, 205) }),
  z.strictObject({ type: z.literal('JELLY'), amount: int(1, 205).optional() }),
  z.strictObject({ type: z.literal('RAINBOW_RAPIDS'), amount: int(1, 205) }),
])
const objectivesSchema = z.array(objectiveSchema).min(1).max(3)

const tileGroupTilesSchema = z.array(z.tuple([int(0, 8), int(0, 10)])).min(3).max(9)
const tileGroupSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('gummyRope'), tiles: tileGroupTilesSchema, params: z.strictObject({}) }),
  z.strictObject({ type: z.literal('heavyLayered'), tiles: tileGroupTilesSchema, params: z.strictObject({}) }),
  z.strictObject({
    type: z.literal('colorCluster'),
    tiles: tileGroupTilesSchema,
    params: z.strictObject({ colors: z.enum(['0000', '1111', '2222', '3102', '3333']) }),
  }),
  z.strictObject({
    type: z.literal('nest'),
    tiles: tileGroupTilesSchema,
    params: z.strictObject({ strength: int(1, 5) }),
  }),
])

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
const orlocksSchema = z.union([
  z.array(orlockObjectSchema).max(56),
  z.array(orlockArrayDataSchema).max(56),
])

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
const ORDER_MODES = new Set(['Order', 'Jelly Order', 'Order Drop Down', 'Rainbow Rapids Order'])
const DROP_DOWN_MODES = new Set(['Drop down', 'Order Drop Down', 'Jelly Drop down', 'Rainbow Rapids Drop Down'])
const RAINBOW_MODES = new Set(['Rainbow Rapids', 'Rainbow Rapids Order', 'Rainbow Rapids Jelly', 'Rainbow Rapids Drop Down'])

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
  tileGroups: z.array(tileGroupSchema).max(12),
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
  orlocks: orlocksSchema,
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

function buildModeVariant(protocol, mode) {
  const required = new Set(PROTOCOL_REQUIRED_FIELDS[protocol])
  const absent = new Set(PROTOCOL_ABSENT_FIELDS[protocol])
  const shape = {}
  for (const [key, schema] of Object.entries(LEVEL_FIELD_SCHEMAS)) {
    if (absent.has(key)) continue
    if (key === 'protocolVersion') {
      shape[key] = z.literal(protocol)
    } else if (key === 'gameModeName') {
      shape[key] = z.literal(mode)
    } else if (key in MODE_REQUIRED_FIELDS) {
      if (MODE_REQUIRED_FIELDS[key].has(mode)) shape[key] = schema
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
