import type { Color } from './core'

/**
 * Order item ids follow the bundled client's OrderCollectItemTypes constants.
 * Ids 1-21 are observable constants in the extracted client. Newer reference
 * levels use ids above 21; those have no confirmed public mapping and remain
 * unsupported until evidence is available.
 */
export const ORDER_ITEM_LABELS: Readonly<Record<number, string>> = {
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
  18: 'Popcorn',
  19: 'Licorice squares',
  20: 'Candy bombs',
  21: 'Fish',
}

const ITEM_COLORS: Readonly<Record<number, Color>> = {
  1: 'red',
  2: 'blue',
  3: 'yellow',
  4: 'orange',
  5: 'purple',
  6: 'green',
}

const ITEM_SPECIALS: Readonly<Record<number, 'wrapped' | 'striped' | 'bomb' | 'fish'>> = {
  7: 'wrapped',
  8: 'striped',
  9: 'bomb',
  21: 'fish',
}

export type OrderBlockerKind = 'chocolate' | 'frosting' | 'popcorn' | 'licoriceSquare' | 'candyBomb'

export function orderItemLabel(item: number): string {
  return ORDER_ITEM_LABELS[item] ?? `Order item ${item}`
}

export function isSupportedOrderItem(item: number): boolean {
  return item in ORDER_ITEM_LABELS
}

export function orderItemMatchesCandy(item: number, candy: Readonly<{ color: Color; special?: string; temp?: boolean }>): boolean {
  if (candy.temp) return false
  const color = ITEM_COLORS[item]
  if (color) return candy.color === color
  const special = ITEM_SPECIALS[item]
  if (special === 'striped') return candy.special === 'horizontal' || candy.special === 'vertical'
  if (special) return candy.special === special
  return false
}

export function orderItemMatchesBlocker(item: number, kind: OrderBlockerKind): boolean {
  if (item === 16) return kind === 'chocolate'
  if (item === 17) return kind === 'frosting'
  if (item === 18) return kind === 'popcorn'
  if (item === 19) return kind === 'licoriceSquare'
  if (item === 20) return kind === 'candyBomb'
  return false
}
