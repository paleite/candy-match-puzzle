import { recordDamage } from './causality'
import { applyDamage } from './damage'
import { isTemporaryWrapped } from './eligibility'
import { schedule } from './event-queue'
import type { OccupantReference } from './interaction'
import { advanceResolution, emitPresentation, type Resolution, type ResolutionRules } from './resolution'
import { scoreDamage } from './scoring'
import { shuffleEligible } from './shuffle'

export const BOOSTER_IDS = ['hammer', 'shuffle', 'extraMoves'] as const
export type BoosterId = typeof BOOSTER_IDS[number]
export type BoosterInventory = Readonly<Record<BoosterId, number>>
export const emptyBoosterInventory: BoosterInventory = { hammer: 0, shuffle: 0, extraMoves: 0 }
export const EXTRA_MOVES = 3

export type BoosterCommand =
  | Readonly<{ booster: 'hammer'; target: OccupantReference }>
  | Readonly<{ booster: 'shuffle' }>
  | Readonly<{ booster: 'extraMoves' }>

export type BoosterRejection = 'no-inventory' | 'not-playing' | 'busy' | 'invalid-target' | 'unsafe-shuffle'

export type BoosterSubmission =
  | Readonly<{ accepted: true; resolution: Resolution; reason: null }>
  | Readonly<{ accepted: false; resolution: Resolution; reason: BoosterRejection }>

export function validateBooster(resolution: Resolution, command: BoosterCommand): BoosterRejection | null {
  if (resolution.game.status !== 'playing') return 'not-playing'
  if (resolution.moving.size > 0 || resolution.queue.pending.length > 0) return 'busy'
  if (command.booster === 'hammer') {
    const { index, id } = command.target
    if (!Number.isInteger(index) || index < 0 || index >= resolution.game.board.length) return 'invalid-target'
    const occupant = resolution.game.board[index]
    if (!occupant || isTemporaryWrapped(occupant) || occupant.id !== id) return 'invalid-target'
  }
  return null
}

export function spendBooster(inventory: BoosterInventory, booster: BoosterId): BoosterInventory {
  switch (booster) {
    case 'hammer': return { ...inventory, hammer: Math.max(0, inventory.hammer - 1) }
    case 'shuffle': return { ...inventory, shuffle: Math.max(0, inventory.shuffle - 1) }
    case 'extraMoves': return { ...inventory, extraMoves: Math.max(0, inventory.extraMoves - 1) }
  }
}

export function submitBooster(resolution: Resolution, command: BoosterCommand, inventory: BoosterInventory, rules: ResolutionRules): BoosterSubmission {
  const rejection = validateBooster(resolution, command)
  if (rejection) return { accepted: false, resolution, reason: rejection }
  if (inventory[command.booster] <= 0) return { accepted: false, resolution, reason: 'no-inventory' }
  switch (command.booster) {
    case 'extraMoves':
      return { accepted: true, resolution: { ...resolution, game: { ...resolution.game, moves: resolution.game.moves + EXTRA_MOVES } }, reason: null }
    case 'shuffle': {
      const shuffled = shuffleEligible(resolution.game)
      if (!shuffled.game) return { accepted: false, resolution, reason: 'unsafe-shuffle' }
      return { accepted: true, resolution: { ...resolution, game: shuffled.game }, reason: null }
    }
    case 'hammer': {
      const index = command.target.index
      const damage = applyDamage(resolution.game, [{ cells: [index] }])
      const scored = scoreDamage(resolution.game, damage.game, damage.removedIds)
      const causes = [resolution.chocolateCommands.length]
      const recorded = recordDamage(resolution, scored, causes)
      const moving = new Set([...resolution.moving].filter(id => !damage.removedIds.has(id)))
      const hammered = emitPresentation(
        {
          ...recorded,
          activeCauses: causes,
          moving,
          queue: schedule(resolution.queue, resolution.queue.tick, 'transport', { kind: 'transport' }),
        },
        { kind: 'damage', cells: [index], removedIds: [...damage.removedIds] },
      )
      return { accepted: true, resolution: advanceResolution(hammered, hammered.queue.tick, rules), reason: null }
    }
  }
}
