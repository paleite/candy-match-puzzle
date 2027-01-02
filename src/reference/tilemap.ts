import type {
  ReferenceCandyModifier,
  ReferenceColor,
  ReferenceIngredientKind,
  ReferenceSpecial,
  SugarChestSpec,
} from './types'

export type DecodedCandyOverride = Readonly<{
  cell: number
  color?: ReferenceColor
  special?: ReferenceSpecial
  modifier?: ReferenceCandyModifier
  locked?: boolean
  bombCountdown?: number
  ingredient?: ReferenceIngredientKind
}>

export type DecodedTileMap = Readonly<{
  rows: number
  columns: number
  playable: readonly boolean[]
  jelly: readonly number[]
  frosting: readonly number[]
  chocolate: readonly boolean[]
  marmalade: readonly number[]
  licoriceLocks: readonly boolean[]
  licoriceSquares: readonly boolean[]
  cakeBombCells: readonly boolean[]
  magicMixerCells: readonly boolean[]
  frogCells: readonly number[]
  sugarChests: readonly SugarChestSpec[]
  candyCannons: readonly number[]
  candyOverrides: readonly DecodedCandyOverride[]
  tokensByCell: readonly (readonly string[])[]
}>

const FROSTING_TOKENS: Readonly<Record<string, number>> = {
  '007': 1,
  '019': 1,
  '020': 2,
  '021': 3,
  '022': 4,
  '023': 5,
}

const SUGAR_CHEST_TOKENS: Readonly<Record<string, number>> = {
  '038': 1,
  '039': 2,
  '040': 3,
  '041': 4,
  '042': 5,
}

const COLOR_TOKENS: Readonly<Record<string, ReferenceColor>> = {
  '055': 'red',
  '056': 'yellow',
  '057': 'blue',
  '058': 'green',
  '059': 'orange',
  '060': 'purple',
}

const SPECIAL_TOKENS: Readonly<Record<string, ReferenceSpecial>> = {
  '044': 'bomb',
  '045': 'horizontal',
  '046': 'vertical',
  '047': 'wrapped',
  '049': 'fish',
}

const MODIFIER_TOKENS: Readonly<Record<string, ReferenceCandyModifier>> = {
  '032': 'mystery',
  '033': 'chameleon',
  '050': 'time',
  '051': 'sugar-key',
  '052': 'lucky',
  '084': 'extra-moves',
}

function tokensOf(cell: string): readonly string[] {
  if (!/^(?:\d{3})+$/.test(cell)) throw new Error(`Invalid reference tile cell: ${cell}`)
  const tokens: string[] = []
  for (let offset = 0; offset < cell.length; offset += 3) tokens.push(cell.slice(offset, offset + 3))
  return tokens
}

/** Decode reference three-digit tile-property tokens into the feature engine's layer arrays. */
export function decodeReferenceTileMap(
  tileMap: readonly (readonly string[])[],
  rows: number,
  columns: number,
): DecodedTileMap {
  if (tileMap.length !== rows) throw new Error(`tileMap has ${tileMap.length} rows; expected ${rows}`)
  const cells = rows * columns
  const playable = Array<boolean>(cells).fill(true)
  const jelly = Array<number>(cells).fill(0)
  const frosting = Array<number>(cells).fill(0)
  const chocolate = Array<boolean>(cells).fill(false)
  const marmalade = Array<number>(cells).fill(0)
  const licoriceLocks = Array<boolean>(cells).fill(false)
  const licoriceSquares = Array<boolean>(cells).fill(false)
  const cakeBombCells = Array<boolean>(cells).fill(false)
  const magicMixerCells = Array<boolean>(cells).fill(false)
  const frogCells: number[] = []
  const sugarChests: SugarChestSpec[] = []
  const candyCannons: number[] = []
  const candyOverrides: DecodedCandyOverride[] = []
  const tokensByCell: (readonly string[])[] = []

  for (let row = 0; row < rows; row++) {
    const sourceRow = tileMap[row]
    if (!sourceRow || sourceRow.length !== columns) throw new Error(`tileMap row ${row} has ${sourceRow?.length ?? 0} columns; expected ${columns}`)
    for (let column = 0; column < columns; column++) {
      const cell = row * columns + column
      const tokens = tokensOf(sourceRow[column] ?? '')
      tokensByCell.push(tokens)
      const override: {
        cell: number
        color?: ReferenceColor
        special?: ReferenceSpecial
        modifier?: ReferenceCandyModifier
        locked?: boolean
        bombCountdown?: number
        ingredient?: ReferenceIngredientKind
      } = { cell }
      let modified = false
      for (const token of tokens) {
        if (token === '000') playable[cell] = false
        else if (token === '003') jelly[cell] = Math.max(jelly[cell] ?? 0, 1)
        else if (token === '004') jelly[cell] = Math.max(jelly[cell] ?? 0, 2)
        else if (token === '005') candyCannons.push(cell)
        else if (token === '008') { override.locked = true; modified = true }
        else if (token === '009' || token === '024') chocolate[cell] = true
        else if (token === '017') licoriceSquares[cell] = true
        else if (token === '018') { override.bombCountdown = 5; modified = true }
        else if (token === '025') marmalade[cell] = 1
        else if (token === '035' || token === '054') cakeBombCells[cell] = true
        else if (token === '036' || token === '053') frogCells.push(cell)
        else if (token === '048') { override.ingredient = 'gummi'; modified = true }
        else if (token === '062') magicMixerCells[cell] = true
        else if (token in FROSTING_TOKENS) frosting[cell] = Math.max(frosting[cell] ?? 0, FROSTING_TOKENS[token] ?? 0)
        else if (token in SUGAR_CHEST_TOKENS) {
          if (!sugarChests.some(chest => chest.cell === cell)) sugarChests.push({ cell, layers: SUGAR_CHEST_TOKENS[token] ?? 1 })
        } else if (token in COLOR_TOKENS) { override.color = COLOR_TOKENS[token]; modified = true }
        else if (token in SPECIAL_TOKENS) { override.special = SPECIAL_TOKENS[token]; modified = true }
        else if (token in MODIFIER_TOKENS) { override.modifier = MODIFIER_TOKENS[token]; modified = true }
      }
      // A cell may carry both a sugar chest and a color token; keep the first chest layer mapping.
      if (modified) candyOverrides.push(override)
      if (!playable[cell]) {
        jelly[cell] = 0
        frosting[cell] = 0
        chocolate[cell] = false
        marmalade[cell] = 0
        licoriceLocks[cell] = false
        licoriceSquares[cell] = false
        cakeBombCells[cell] = false
        magicMixerCells[cell] = false
      }
    }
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
    cakeBombCells,
    magicMixerCells,
    frogCells,
    sugarChests,
    candyCannons,
    candyOverrides,
    tokensByCell,
  }
}

export function emptyDecodedTileMap(rows: number, columns: number): DecodedTileMap {
  const cells = rows * columns
  return {
    rows,
    columns,
    playable: Array<boolean>(cells).fill(true),
    jelly: Array<number>(cells).fill(0),
    frosting: Array<number>(cells).fill(0),
    chocolate: Array<boolean>(cells).fill(false),
    marmalade: Array<number>(cells).fill(0),
    licoriceLocks: Array<boolean>(cells).fill(false),
    licoriceSquares: Array<boolean>(cells).fill(false),
    cakeBombCells: Array<boolean>(cells).fill(false),
    magicMixerCells: Array<boolean>(cells).fill(false),
    frogCells: [],
    sugarChests: [],
    candyCannons: [],
    candyOverrides: [],
    tokensByCell: Array.from({ length: cells }, () => []),
  }
}
