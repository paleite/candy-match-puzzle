import { buildPresentationPlan } from '../../src/presentation/plan'
import type { Adapter } from './contract'
import { resolveFixture } from './fixtures'

/** Thin production binding: all fixture resolution and planning stays in production code. */
export const adapter: Adapter = {
  resolveFixture,
  plan: (recording, timing) => buildPresentationPlan(recording, timing),
}
