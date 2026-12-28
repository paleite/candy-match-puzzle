import type { TurnRecording } from '../../src/domain/recording'
import type { PresentationPlan } from '../../src/presentation/plan'
import type { PresentationTiming } from '../../src/presentation/timing'

export type FixtureName =
  | 'horizontal'
  | 'vertical'
  | 'bombStripe'
  | 'wrapped12345'
  | 'wrapped2'
  | 'wrapped3'
  | 'fish'
  | 'hammer'
  | 'shuffle'
  | 'extraMoves'
  | 'terminal'
  | 'independent'
  | 'invalidSwap'

export type Adapter = Readonly<{
  resolveFixture: (name: FixtureName) => TurnRecording
  plan: (recording: TurnRecording, timing: PresentationTiming) => PresentationPlan
}>

export const names: readonly FixtureName[] = [
  'horizontal',
  'vertical',
  'bombStripe',
  'wrapped12345',
  'wrapped2',
  'wrapped3',
  'fish',
  'hammer',
  'shuffle',
  'extraMoves',
  'terminal',
  'independent',
]
