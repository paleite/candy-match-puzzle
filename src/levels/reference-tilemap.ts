import type { Color } from '../domain/core'
import type { CandyModifier } from './features'

export type ReferenceSpecial = 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'

/** Token meanings from the extracted Flash TileMapConstants (0..85). Tokens >= 86 are newer and intentionally unmapped. */
export const TILE_TOKEN_MEANINGS: Readonly<Record<string, string>> = {
  '000': 'VOID',
  '001': 'EMPTY',
  '002': 'REGULAR_CANDY',
  '003': 'LIGHT_1',
  '004': 'LIGHT_2',
  '005': 'CANDY_CANNON',
  '006': 'STATIC_BLOCKER',
  '007': 'FROSTING',
  '008': 'LIQUORICE_LOCK',
  '009': 'FUDGE',
  '010': 'INGREDIENT_COLLECTOR',
  '011': 'PORTAL',
  '012': 'PORTAL_ENTER_POINT',
  '013': 'PORTAL_EXIT_POINT',
  '014': 'PORTAL_VISIBLE',
  '015': 'PORTAL_VISIBLE_ENTER_POINT',
  '016': 'PORTAL_VISIBLE_EXIT_POINT',
  '017': 'LICORICE_SQUARE',
  '018': 'PEPPER_CANDY',
  '019': 'MULTI_FROSTING_1',
  '020': 'MULTI_FROSTING_2',
  '021': 'MULTI_FROSTING_3',
  '022': 'MULTI_FROSTING_4',
  '023': 'MULTI_FROSTING_5',
  '024': 'CHOCOLATE_SPAWNER',
  '025': 'MARMELADE_LOCK',
  '026': 'CANDY_CANNON_AMMO_CANDY',
  '027': 'CANDY_CANNON_AMMO_INGREDIENT',
  '028': 'CANDY_CANNON_AMMO_LIQUORICE_SQUARE',
  '029': 'CANDY_CANNON_AMMO_PEPPER',
  '030': 'CANDY_CANNON_AMMO_MULOCK_CANDY',
  '031': 'CANDY_CANNON_AMMO_MYSTERY_CANDY',
  '032': 'MYSTERY_CANDY',
  '033': 'CHAMELEON_CANDY',
  '035': 'CAKE_BOMB',
  '036': 'JELLY_FROG',
  '038': 'MULOCK_1',
  '039': 'MULOCK_2',
  '040': 'MULOCK_3',
  '041': 'MULOCK_4',
  '042': 'MULOCK_5',
  '043': 'COCONUT_WHEEL',
  '044': 'CANDY_COLOR',
  '045': 'CANDY_STRIPED_LINE',
  '046': 'CANDY_STRIPED_COLUMN',
  '047': 'CANDY_WRAPPED',
  '048': 'INGREDIENT',
  '049': 'FISH',
  '050': 'EXTRA_TIME',
  '051': 'MULOCK_KEY',
  '052': 'LUCKY_CANDY',
  '053': 'CHOCOLATE_FROG',
  '054': 'POPCORN',
  '055': 'CANDY_COLOR_RED',
  '056': 'CANDY_COLOR_YELLOW',
  '057': 'CANDY_COLOR_BLUE',
  '058': 'CANDY_COLOR_GREEN',
  '059': 'CANDY_COLOR_ORANGE',
  '060': 'CANDY_COLOR_PURPLE',
  '061': 'UFO',
  '062': 'EVIL_SPAWNER',
  '063': 'FROGGER_EXIT',
  '064': 'JELLY_COLOR_GREEN',
  '065': 'JELLY_COLOR_RED',
  '066': 'BOBBER',
  '067': 'CANDY_CANNON_AMMO_CHAMELEON',
  '068': 'CANDY_CANNON_AMMO_LUCKY',
  '069': 'CANDY_CANNON_AMMO_TIME',
  '070': 'PINATA_1X1',
  '071': 'CANDY_CANNON_AMMO_STRIPED',
  '072': 'CANDY_CANNON_AMMO_WRAPPED',
  '073': 'PINATA_2X1_HEAD_TOP',
  '074': 'PINATA_2X1_HEAD_LEFT',
  '075': 'PINATA_2X1_HEAD_BOTTOM',
  '076': 'PINATA_2X1_HEAD_RIGHT',
  '077': 'PINATA_2X1_TAIL',
  '078': 'PINATA',
  '079': 'ICECREAM_1',
  '080': 'ICECREAM_2',
  '081': 'ICECREAM_3',
  '082': 'ICECREAM_4',
  '083': 'ICECREAM_5',
  '084': 'EXTRA_MOVES',
  '085': 'CANDY_CANNON_AMMO_EXTRA_MOVES',
}

/** Tokens decoded with a documented approximation rather than exact semantics. */
export const APPROXIMATE_TILE_TOKENS: Readonly<Record<string, string>> = {
  '024': 'CHOCOLATE_SPAWNER mapped to chocolate blocker',
  '053': 'CHOCOLATE_FROG mapped to Candy Frog',
  '054': 'POPCORN mapped to Cake Bomb blocker',
  '064': 'JELLY_COLOR_GREEN mapped to uncolored jelly',
  '065': 'JELLY_COLOR_RED mapped to uncolored jelly',
}

/** Tokens decoded into canonical state. Anything else is reported unsupported rather than guessed. */
export const SUPPORTED_TILE_TOKENS: Readonly<Record<string, string>> = {
  '000': 'void terrain', '001': 'empty tile', '002': 'regular candy', '003': 'jelly layer 1', '004': 'jelly layer 2',
  '005': 'candy cannon emitter', '007': 'frosting layer 1', '008': 'licorice lock', '009': 'chocolate/fudge',
  '010': 'ingredient collector', '011': 'portal', '012': 'portal enter', '013': 'portal exit', '014': 'portal visible',
  '015': 'portal visible enter', '016': 'portal visible exit', '017': 'licorice square', '018': 'pepper candy bomb',
  '019': 'multi-frosting 1', '020': 'multi-frosting 2', '021': 'multi-frosting 3', '022': 'multi-frosting 4', '023': 'multi-frosting 5',
  '025': 'marmalade lock', '026': 'cannon ammo candy', '032': 'mystery candy', '033': 'chameleon candy',
  '035': 'cake bomb', '036': 'jelly frog', '038': 'sugar chest 1', '039': 'sugar chest 2', '040': 'sugar chest 3',
  '041': 'sugar chest 4', '042': 'sugar chest 5', '044': 'color bomb', '045': 'horizontal striped candy',
  '046': 'vertical striped candy', '047': 'wrapped candy', '048': 'ingredient', '049': 'fish candy', '050': 'time candy',
  '051': 'sugar key candy', '052': 'lucky candy', '055': 'red color', '056': 'yellow color', '057': 'blue color',
  '058': 'green color', '059': 'orange color', '060': 'purple color', '062': 'magic mixer', '084': 'extra moves candy',
}

const JELLY_TOKENS: Readonly<Record<string, number>> = { '003': 1, '004': 2, '064': 1, '065': 1 }
const FROSTING_TOKENS: Readonly<Record<string, number>> = {
  '007': 1, '019': 1, '020': 2, '021': 3, '022': 4, '023': 5,
}
const SUGAR_CHEST_TOKENS: Readonly<Record<string, number>> = {
  '038': 1, '039': 2, '040': 3, '041': 4, '042': 5,
}
const COLOR_TOKENS: Readonly<Record<string, Color>> = {
  '055': 'red', '056': 'yellow', '057': 'blue', '058': 'green', '059': 'orange', '060': 'purple',
}
const SPECIAL_TOKENS: Readonly<Record<string, ReferenceSpecial>> = {
  '044': 'bomb', '045': 'horizontal', '046': 'vertical', '047': 'wrapped', '049': 'fish',
}
const MODIFIER_TOKENS: Readonly<Record<string, CandyModifier>> = {
  '032': 'mystery', '033': 'chameleon', '050': 'time', '051': 'sugar-key', '052': 'lucky', '084': 'extra-moves',
}
const AMMO_TOKENS: Readonly<Record<string, true>> = {
  '026': true, '027': true, '028': true, '029': true, '030': true, '031': true,
  '067': true, '068': true, '069': true, '071': true, '072': true, '085': true,
}
const PORTAL_KIND: Readonly<Record<string, 'enter' | 'exit' | 'generic'>> = {
  '011': 'generic', '012': 'enter', '013': 'exit', '014': 'generic', '015': 'enter', '016': 'exit',
}

export type DecodedCandyOverride = Readonly<{
  cell: number
  color?: Color
  special?: ReferenceSpecial
  modifier?: CandyModifier
}>

export type DecodedCannon = Readonly<{
  cell: number
  color?: Color
  ammoTokens: readonly string[]
}>

export type DecodedPortalPoint = Readonly<{ cell: number; kind: 'enter' | 'exit' | 'generic' }>

export type DecodedReferenceTileMap = Readonly<{
  rows: number
  columns: number
  playable: readonly boolean[]
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  marmalade: readonly number[]
  licoriceLocks: readonly boolean[]
  licoriceSquares: readonly boolean[]
  cakeBombCells: readonly number[]
  magicMixerCells: readonly number[]
  frogCells: readonly number[]
  pepperCandyCells: readonly number[]
  ingredientCells: readonly number[]
  ingredientCollectors: readonly number[]
  sugarChests: readonly Readonly<{ cell: number; layers: number }>[]
  candyCannons: readonly DecodedCannon[]
  portalPoints: readonly DecodedPortalPoint[]
  candyOverrides: readonly DecodedCandyOverride[]
  tokensByCell: readonly (readonly string[])[]
  unsupportedTokens: readonly string[]
  approximateTokens: readonly string[]
}>

function tokensOf(cell: string): readonly string[] {
  if (!/^(?:\d{3})+$/.test(cell)) throw new Error(`Invalid reference tile cell: ${cell}`)
  const tokens: string[] = []
  for (let offset = 0; offset < cell.length; offset += 3) tokens.push(cell.slice(offset, offset + 3))
  return tokens
}

/** Decode reference three-digit tile-property tokens into canonical layers and feature placements. */
export function decodeReferenceTileMap(
  tileMap: readonly (readonly string[])[],
  rows: number,
  columns: number,
): DecodedReferenceTileMap {
  if (tileMap.length !== rows) throw new Error(`tileMap has ${tileMap.length} rows; expected ${rows}`)
  const cells = rows * columns
  const playable = Array<boolean>(cells).fill(true)
  const jelly = Array<number>(cells).fill(0)
  const frosting = Array<number>(cells).fill(0)
  const chocolate = Array<boolean>(cells).fill(false)
  const marmalade = Array<number>(cells).fill(0)
  const licoriceLocks = Array<boolean>(cells).fill(false)
  const licoriceSquares = Array<boolean>(cells).fill(false)
  const cakeBombCells: number[] = []
  const magicMixerCells: number[] = []
  const frogCells: number[] = []
  const pepperCandyCells: number[] = []
  const ingredientCells: number[] = []
  const ingredientCollectors: number[] = []
  const sugarChests: { cell: number; layers: number }[] = []
  const candyCannons: DecodedCannon[] = []
  const portalPoints: DecodedPortalPoint[] = []
  const candyOverrides: DecodedCandyOverride[] = []
  const tokensByCell: (readonly string[])[] = []
  const unsupported = new Set<string>()
  const approximate = new Set<string>()
  for (let row = 0; row < rows; row++) {
    const sourceRow = tileMap[row]
    if (!sourceRow || sourceRow.length !== columns) throw new Error(`tileMap row ${row} has ${sourceRow?.length ?? 0} columns; expected ${columns}`)
    for (let column = 0; column < columns; column++) {
      const cell = row * columns + column
      const tokens = tokensOf(sourceRow[column] ?? '')
      tokensByCell.push(tokens)
      for (const token of tokens) {
        if (SUPPORTED_TILE_TOKENS[token]) continue
        if (APPROXIMATE_TILE_TOKENS[token]) {
          approximate.add(token)
          continue
        }
        unsupported.add(token)
      }
      if (tokens.includes('000')) {
        playable[cell] = false
        continue
      }
      let color: Color | undefined
      let special: ReferenceSpecial | undefined
      let modifier: CandyModifier | undefined
      let hasCannon = false
      const ammoTokens: string[] = []
      for (const token of tokens) {
        const jellyLayers = JELLY_TOKENS[token]
        if (jellyLayers) jelly[cell] = Math.max(jelly[cell]!, jellyLayers)
        const frostingLayers = FROSTING_TOKENS[token]
        if (frostingLayers) frosting[cell] = Math.max(frosting[cell]!, frostingLayers)
        const chestLayers = SUGAR_CHEST_TOKENS[token]
        if (chestLayers) {
          if (!sugarChests.some(chest => chest.cell === cell)) sugarChests.push({ cell, layers: chestLayers })
        }
        const tokenColor = COLOR_TOKENS[token]
        if (tokenColor) color = tokenColor
        const tokenSpecial = SPECIAL_TOKENS[token]
        if (tokenSpecial) special = tokenSpecial
        const tokenModifier = MODIFIER_TOKENS[token]
        if (tokenModifier) modifier = tokenModifier
        if (token === '005') hasCannon = true
        if (AMMO_TOKENS[token]) ammoTokens.push(token)
        if (token === '008') licoriceLocks[cell] = true
        else if (token === '009' || token === '024') chocolate[cell] = true
        else if (token === '010') ingredientCollectors.push(cell)
        else if (token in PORTAL_KIND) portalPoints.push({ cell, kind: PORTAL_KIND[token]! })
        else if (token === '017') licoriceSquares[cell] = true
        else if (token === '018') pepperCandyCells.push(cell)
        else if (token === '025') marmalade[cell] = Math.max(marmalade[cell]!, 1)
        else if (token === '035' || token === '054') cakeBombCells.push(cell)
        else if (token === '036' || token === '053') frogCells.push(cell)
        else if (token === '048') ingredientCells.push(cell)
        else if (token === '062') magicMixerCells.push(cell)
      }
      if (hasCannon) candyCannons.push({ cell, ...(color ? { color } : {}), ammoTokens })
      if (color !== undefined || special !== undefined || modifier !== undefined) {
        candyOverrides.push({
          cell,
          ...(color ? { color } : {}),
          ...(special ? { special } : {}),
          ...(modifier ? { modifier } : {}),
        })
      }
      if (!playable[cell]) {
        jelly[cell] = 0
        frosting[cell] = 0
        chocolate[cell] = false
        marmalade[cell] = 0
        licoriceLocks[cell] = false
        licoriceSquares[cell] = false
      }
    }
  }
  const uniqueValues = (values: readonly number[]): number[] => [...new Set(values)]
  const uniquePortals = new Map<string, DecodedPortalPoint>()
  for (const point of portalPoints) {
    const key = `${point.cell}:${point.kind}`
    if (!uniquePortals.has(key)) uniquePortals.set(key, point)
  }
  return {
    rows,
    columns,
    playable,
    jelly,
    frosting,
    chocolate,
    marmalade,
    licoriceLocks,
    licoriceSquares,
    cakeBombCells: uniqueValues(cakeBombCells),
    magicMixerCells: uniqueValues(magicMixerCells),
    frogCells: uniqueValues(frogCells),
    pepperCandyCells: uniqueValues(pepperCandyCells),
    ingredientCells: uniqueValues(ingredientCells),
    ingredientCollectors: uniqueValues(ingredientCollectors),
    sugarChests,
    candyCannons,
    portalPoints: [...uniquePortals.values()],
    candyOverrides,
    tokensByCell,
    unsupportedTokens: [...unsupported].sort(),
    approximateTokens: [...approximate].sort(),
  }
}
