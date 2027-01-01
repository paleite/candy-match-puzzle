import type { Game } from './core'
import { findLegalCommand } from './legal-commands'

/** Shared settled-board search for hints and automatic shuffle detection. */
export function findHint(game: Game): readonly [number, number] | null {
  const command = findLegalCommand(game)
  return command ? [command.first.index, command.second.index] : null
}
