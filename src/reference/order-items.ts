import type { ReferenceColor, ReferencePiece, ReferenceSpecial } from './types'

/**
 * Order item ids 1-21 follow the reference client's OrderCollectItemTypes constants.
 * Ids above 21 appear in newer bundled levels but have no confirmed public mapping;
 * they remain label-only and do not match legacy items.
 */
const ORDER_ITEM_LABELS: Readonly<Record<number, string>> = {
  1: 'Red candies',
  2: 'Blue candies',
  3: 'Yellow candies',
  4: 'Orange candies',
  5: 'Purple candies',
  6: 'Green candies',
  7: 'Wrapped candies',
  8: 'Striped candies',
  9: 'Color bombs',
  10: 'Striped + striped combos',
  11: 'Striped + wrapped combos',
  12: 'Striped + color bomb combos',
  13: 'Color bomb + color bomb combos',
  14: 'Color bomb + wrapped combos',
  15: 'Wrapped + wrapped combos',
  16: 'Chocolate',
  17: 'Frosting layers',
  18: 'Cake bombs',
  19: 'Licorice squares',
  20: 'Candy bombs',
  21: 'Fish',
}

const ITEM_COLORS: Readonly<Record<number, ReferenceColor>> = {
  1: 'red',
  2: 'blue',
  3: 'yellow',
  4: 'orange',
  5: 'purple',
  6: 'green',
}

const ITEM_SPECIALS: Readonly<Record<number, ReferenceSpecial>> = {
  7: 'wrapped',
  8: 'horizontal',
  9: 'bomb',
  21: 'fish',
}

export type OrderBlockerKind = 'chocolate' | 'frosting' | 'cakeBomb' | 'licoriceSquare' | 'fallingIcing' | 'candyBomb'

export function orderItemLabel(item: number): string {
  return ORDER_ITEM_LABELS[item] ?? `Order item ${item}`
}

export function orderItemColor(item: number): ReferenceColor | undefined {
  return ITEM_COLORS[item]
}

export function orderItemMatchesCandy(item: number, piece: ReferencePiece): boolean {
  if (piece.kind !== 'candy') return false
  const color = ITEM_COLORS[item]
  if (color) return piece.color === color
  const special = ITEM_SPECIALS[item]
  if (special === 'horizontal') return piece.special === 'horizontal' || piece.special === 'vertical'
  if (special) return piece.special === special
  return false
}

export function orderItemMatchesBlocker(item: number, kind: OrderBlockerKind): boolean {
  if (item === 16) return kind === 'chocolate'
  if (item === 17) return kind === 'frosting'
  if (item === 18) return kind === 'cakeBomb'
  if (item === 19) return kind === 'licoriceSquare'
  if (item === 20) return kind === 'candyBomb'
  return false
}
