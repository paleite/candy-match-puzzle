import type { Game } from './core'
import type { Special } from './specials'
import { areaCells, stripeCells } from './effects'

export type CombinationPlan = Readonly<{
  footprints: readonly (readonly number[])[]
  conversions: readonly { occupantId: number; special: Special }[]
  fish: readonly (Special | undefined)[]
  delayed: readonly { occupantId: number; radius: number }[]
}>

/** Plan the immediate effects; the resolver owns damage, RNG and delayed execution. */
export function planCombination(game: Game, source: number, destination: number): CombinationPlan {
  const left = game.board[source], right = game.board[destination]
  if (!left?.special || !right?.special) throw new Error('Combination requires two specials')
  const footprints: number[][] = []
  const conversions: { occupantId: number; special: Special }[] = []
  const fish: (Special | undefined)[] = []
  const delayed: { occupantId: number; radius: number }[] = []
  const isStripe = (special: Special) => special === 'horizontal' || special === 'vertical'
  if (left.special === 'bomb' && right.special === 'bomb') {
    footprints.push(game.level.topology.playable.flatMap((playable, index) => playable ? [index] : []))
  } else if (left.special === 'bomb' || right.special === 'bomb') {
    const partner = left.special === 'bomb' ? right : left
    const special = partner.special!
    for (const occupant of game.board) {
      if (!occupant || occupant.armed || occupant.licorice || occupant.special === 'bomb' || occupant.color !== partner.color || occupant.id === left.id || occupant.id === right.id) continue
      conversions.push({ occupantId: occupant.id, special: isStripe(special) ? (conversions.length % 2 ? 'vertical' : 'horizontal') : special })
    }
  } else if (left.special === 'fish' || right.special === 'fish') {
    const partner = left.special === 'fish' ? right.special : left.special
    fish.push(...Array<Special | undefined>(3).fill(partner === 'fish' ? undefined : partner))
  } else if (left.special === 'wrapped' && right.special === 'wrapped') {
    footprints.push(areaCells(8, destination, 2))
    delayed.push({ occupantId: right.id, radius: 2 })
  } else {
    const radius = left.special === 'wrapped' || right.special === 'wrapped' ? 1 : 0
    for (let offset = -radius; offset <= radius; offset++) {
      const row = Math.floor(destination / 8) + offset
      const column = destination % 8 + offset
      if (row >= 0 && row < 8) footprints.push(stripeCells(game.board, 8, row * 8 + destination % 8, 'horizontal'))
      if (column >= 0 && column < 8) footprints.push(stripeCells(game.board, 8, Math.floor(destination / 8) * 8 + column, 'vertical'))
    }
  }
  const covered = new Set(footprints.flat())
  const uncoveredPartners = [source, destination].filter(index => !covered.has(index))
  if (uncoveredPartners.length) footprints.unshift(uncoveredPartners)
  return { footprints: footprints.map(cells => cells.filter(index => game.level.topology.playable[index])), conversions, fish, delayed }
}
