/** Domain time is an integer tick, never a presentation timestamp. */
export const phase = { effect: 0, arrival: 1, match: 2, transport: 3, input: 4, terminal: 5 } as const
export type Phase = keyof typeof phase
export type ScheduledEvent<Payload> = Readonly<{ tick: number; phase: Phase; sequence: number; payload: Payload }>
export type EventQueue<Payload> = Readonly<{ tick: number; nextSequence: number; pending: readonly ScheduledEvent<Payload>[] }>
export function emptyQueue<Payload>(): EventQueue<Payload> {
  return { tick: 0, nextSequence: 0, pending: [] }
}
export function schedule<Payload>(queue: EventQueue<Payload>, tick: number, eventPhase: Phase, payload: NoInfer<Payload>): EventQueue<Payload> {
  if (!Number.isSafeInteger(tick) || tick < queue.tick || !Number.isSafeInteger(queue.nextSequence + 1)) throw new Error('Invalid logical event timestamp or sequence')
  const event = { tick, phase: eventPhase, sequence: queue.nextSequence, payload }
  return { ...queue, nextSequence: queue.nextSequence + 1, pending: [...queue.pending, event].sort((left, right) => left.tick - right.tick || phase[left.phase] - phase[right.phase] || left.sequence - right.sequence) }
}
export function takeDue<Payload>(queue: EventQueue<Payload>, throughTick: number): { queue: EventQueue<Payload>; event: ScheduledEvent<Payload> | null } {
  if (!Number.isSafeInteger(throughTick) || throughTick < queue.tick) throw new Error('Invalid logical clock advance')
  const event = queue.pending[0]
  if (!event || event.tick > throughTick) return { queue: { ...queue, tick: throughTick }, event: null }
  return { queue: { ...queue, tick: event.tick, pending: queue.pending.slice(1) }, event }
}
/** Re-select after every event, including newly inserted earlier-phase work. */
export function advance<Payload, State>(initial: State, initialQueue: EventQueue<Payload>, throughTick: number, reduce: (state: State, queue: EventQueue<Payload>, event: ScheduledEvent<Payload>) => { state: State; queue: EventQueue<Payload> }, budget = 4096): { state: State; queue: EventQueue<Payload>; exhausted: boolean } {
  let state = initial
  let queue = initialQueue
  let processed = 0
  while (true) {
    if (processed >= budget && queue.pending[0] && queue.pending[0].tick <= throughTick) return { state, queue, exhausted: true }
    const next = takeDue(queue, throughTick)
    queue = next.queue
    if (!next.event) return { state, queue, exhausted: false }
    const result = reduce(state, queue, next.event)
    state = result.state
    queue = result.queue
    processed++
  }
}
