import type { Color, Game, TemporaryWrappedRequest } from './core'
import { areaCells, type Axis, stripeCells } from './effects'
import { isTemporaryWrapped } from './eligibility'
import type { Special } from './specials'

export type WrappedStripeCause = Readonly<{ orientation: Axis; anchor: number; occupantId: number }>
export type WrappedStripePlan = Readonly<{
  anchor: number
  occupantId: number
  color: Color
  stripeColor: Color
  stripe: Axis
  rows: readonly number[]
  columns: readonly number[]
  causes: readonly (WrappedStripeCause | undefined)[]
}>
export type WrappedWrappedCause = Readonly<{ special: 'wrapped'; anchor: number; occupantId: number }>

export type CombinationPlan = Readonly<{
  footprints: readonly (readonly number[])[]
  conversions: readonly { occupantId: number; special: Special }[]
  fish: readonly (Special | undefined)[]
  temporaryWrapped: readonly TemporaryWrappedRequest[]
  wrappedStripe?: WrappedStripePlan
  wrappedWrapped?: WrappedWrappedCause
}>

/** Plan the immediate effects; the resolver owns damage, RNG and delayed execution. */
export function planCombination(game: Game, source: number, destination: number): CombinationPlan {
  const left = game.board[source], right = game.board[destination]
  if (!left?.special || !right?.special) throw new Error('Combination requires two specials')
  const footprints: number[][] = []
  const causes: (WrappedStripeCause | undefined)[] = []
  const conversions: { occupantId: number; special: Special }[] = []
  const fish: (Special | undefined)[] = []
  const temporaryWrapped: TemporaryWrappedRequest[] = []
  const isStripe = (special: Special | undefined): special is Axis => special === 'horizontal' || special === 'vertical'
  let wrappedStripe: Omit<WrappedStripePlan, 'causes'> | undefined
  let wrappedWrapped: WrappedWrappedCause | undefined
  if (left.special === 'bomb' && right.special === 'bomb') {
    footprints.push(game.level.topology.playable.flatMap((playable, index) => playable ? [index] : []))
    causes.push(undefined)
  } else if (left.special === 'bomb' || right.special === 'bomb') {
    const partner = left.special === 'bomb' ? right : left
    const special = partner.special!
    let stripeConversions = 0
    for (const occupant of game.board) {
      if (!occupant || isTemporaryWrapped(occupant) || occupant.licorice || occupant.special === 'bomb' || occupant.color !== partner.color || occupant.id === left.id || occupant.id === right.id) continue
      // Flash Color Bomb + Striped keeps existing line/column specials at their
      // original orientation and only alternates newly created temporary stripes.
      if (isStripe(special) && (occupant.special === 'horizontal' || occupant.special === 'vertical')) {
        conversions.push({ occupantId: occupant.id, special: occupant.special })
        continue
      }
      conversions.push({ occupantId: occupant.id, special: isStripe(special) ? (stripeConversions++ % 2 ? 'vertical' : 'horizontal') : special })
    }
  } else if (left.special === 'fish' || right.special === 'fish') {
    const partner = left.special === 'fish' ? right.special : left.special
    fish.push(...Array<Special | undefined>(partner === 'fish' ? 3 : 1).fill(partner === 'fish' ? undefined : partner))
  } else if (left.special === 'wrapped' && right.special === 'wrapped') {
    footprints.push(areaCells(8, destination, 2))
    causes.push(undefined)
    wrappedWrapped = { special: 'wrapped', anchor: destination, occupantId: right.id }
    temporaryWrapped.push({ index: destination, color: right.color, radius: 2, sourceId: right.id })
  } else if ((left.special === 'wrapped' && isStripe(right.special)) || (right.special === 'wrapped' && isStripe(left.special))) {
    const wrapped = left.special === 'wrapped' ? left : right
    const stripe = left.special === 'wrapped' ? right : left
    const stripeAxis = stripe.special as Axis
    const centerRow = Math.floor(destination / 8)
    const centerColumn = destination % 8
    const rows = [centerRow - 1, centerRow, centerRow + 1].filter(row => row >= 0 && row < 8)
    const columns = [centerColumn - 1, centerColumn, centerColumn + 1].filter(column => column >= 0 && column < 8)
    const rowLines = rows.map(row => {
      const anchor = row * 8 + centerColumn
      return { cells: stripeCells(game.board, 8, anchor, 'horizontal'), cause: { orientation: 'horizontal' as const, anchor, occupantId: wrapped.id } }
    })
    const columnLines = columns.map(column => {
      const anchor = centerRow * 8 + column
      return { cells: stripeCells(game.board, 8, anchor, 'vertical'), cause: { orientation: 'vertical' as const, anchor, occupantId: wrapped.id } }
    })
    const ordered = stripeAxis === 'horizontal' ? [...rowLines, ...columnLines] : [...columnLines, ...rowLines]
    for (const line of ordered) {
      footprints.push(line.cells)
      causes.push(line.cause)
    }
    wrappedStripe = { anchor: destination, occupantId: wrapped.id, color: wrapped.color, stripeColor: stripe.color, stripe: stripeAxis, rows, columns }
  } else {
    const radius = 0
    for (let offset = -radius; offset <= radius; offset++) {
      const row = Math.floor(destination / 8) + offset
      const column = destination % 8 + offset
      if (row >= 0 && row < 8) {
        footprints.push(stripeCells(game.board, 8, row * 8 + destination % 8, 'horizontal'))
        causes.push(undefined)
      }
      if (column >= 0 && column < 8) {
        footprints.push(stripeCells(game.board, 8, Math.floor(destination / 8) * 8 + column, 'vertical'))
        causes.push(undefined)
      }
    }
  }
  const covered = new Set(footprints.flat())
  const uncoveredPartners = [source, destination].filter(index => !covered.has(index))
  if (uncoveredPartners.length) {
    footprints.unshift(uncoveredPartners)
    causes.unshift(undefined)
  }
  return {
    footprints: footprints.map(cells => cells.filter(index => game.level.topology.playable[index])),
    conversions,
    fish,
    temporaryWrapped,
    ...(wrappedStripe ? { wrappedStripe: { ...wrappedStripe, causes } } : {}),
    ...(wrappedWrapped ? { wrappedWrapped } : {}),
  }
}
