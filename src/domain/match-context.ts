import type { Causes } from './causality'
import type { Board } from './core'

/** A match request's independent ownership of causation while its formation is deferred. */
export type MatchOwner = Readonly<{
  id: number
  causes: Causes
}>

/** One deferred formation, owned by stable member occupant IDs and independent match owners. */
export type DeferredMatch = Readonly<{
  id: number
  memberIds: readonly number[]
  /** Occupant IDs at the native +0x40 geometry span when age-gated. */
  gateMemberIds?: readonly number[]
  owners: readonly MatchOwner[]
}>

export type MatchContext = Readonly<{
  nextOwnerId: number
  nextDeferredId: number
  pendingOwners: readonly MatchOwner[]
  deferred: ReadonlyMap<number, DeferredMatch>
}>

export function emptyMatchContext(): MatchContext {
  return { nextOwnerId: 1, nextDeferredId: 1, pendingOwners: [], deferred: new Map() }
}

export function addPendingOwner(
  context: MatchContext,
  causes: Causes = [],
): Readonly<{ context: MatchContext; owner: MatchOwner }> {
  const owner: MatchOwner = { id: context.nextOwnerId, causes: [...causes] }
  return {
    context: { ...context, nextOwnerId: context.nextOwnerId + 1, pendingOwners: [...context.pendingOwners, owner] },
    owner,
  }
}

export function mergeOwnerLists(...lists: readonly (readonly MatchOwner[])[]): readonly MatchOwner[] {
  const merged = new Map<number, Set<number>>()
  for (const list of lists) {
    for (const owner of list) {
      const existing = merged.get(owner.id) ?? new Set<number>()
      for (const cause of owner.causes) existing.add(cause)
      merged.set(owner.id, existing)
    }
  }
  return [...merged].map(([id, causes]) => ({ id, causes: [...causes].sort((first, second) => first - second) }))
}

function occupantPositions(board: Board): Map<number, number> {
  const positions = new Map<number, number>()
  for (const [index, occupant] of board.entries()) if (occupant) positions.set(occupant.id, index)
  return positions
}

/** Drop deferred formations whose member or gate-cell lifecycle binding was consumed. */
export function pruneDeferredByOccupantIds(context: MatchContext, occupantIds: Iterable<number>): MatchContext {
  const consumed = new Set(occupantIds)
  if (!consumed.size) return context
  let changed = false
  const deferred = new Map<number, DeferredMatch>()
  for (const [id, record] of context.deferred) {
    const livenessIds = record.gateMemberIds?.length
      ? [...record.memberIds, ...record.gateMemberIds]
      : record.memberIds
    if (livenessIds.some(memberId => consumed.has(memberId))) changed = true
    else deferred.set(id, record)
  }
  return changed ? { ...context, deferred } : context
}

/** Drop deferred formations that lost a member and retain independent owners only through surviving formations. */
export function pruneDeferredAfterDamage(context: MatchContext, board: Board): MatchContext {
  const positions = occupantPositions(board)
  const deferred = new Map<number, DeferredMatch>()
  let changed = false
  for (const [id, record] of context.deferred) {
    if (
      record.memberIds.every(memberId => positions.has(memberId))
      && (record.gateMemberIds ?? []).every(memberId => positions.has(memberId))
    ) {
      deferred.set(id, record)
    } else {
      changed = true
    }
  }
  return changed ? { ...context, deferred } : context
}

/** Causes that still keep a command pending: pending owners and member cells of active deferred formations. */
export function pendingContextCauses(
  context: MatchContext,
  board: Board,
  cellCauses: ReadonlyMap<number, Causes>,
): Causes {
  const causes = new Set<number>()
  for (const owner of context.pendingOwners) for (const cause of owner.causes) causes.add(cause)
  const positions = occupantPositions(board)
  for (const record of context.deferred.values()) {
    for (const owner of record.owners) for (const cause of owner.causes) causes.add(cause)
    for (const memberId of record.memberIds) {
      const index = positions.get(memberId)
      if (index === undefined) continue
      for (const cause of cellCauses.get(index) ?? []) causes.add(cause)
    }
  }
  return [...causes].sort((first, second) => first - second)
}

/** Reconcile pending owners after a match phase: keep only claims attached to surviving deferred work. */
export function reconcileContext(
  context: MatchContext,
  deferred: ReadonlyMap<number, DeferredMatch>,
  nextDeferredId: number,
): MatchContext {
  return { ...context, nextDeferredId, pendingOwners: [], deferred }
}
