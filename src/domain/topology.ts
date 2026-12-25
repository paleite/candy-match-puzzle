import { z } from 'zod'
const EdgeSchema = z.object({ source: z.number().int().nonnegative(), destination: z.number().int().nonnegative(), kind: z.enum(['vertical', 'diagonal', 'portal']) }).strict()
export const TopologySchema = z.object({
  playable: z.array(z.boolean()).length(64),
  dispensers: z.array(z.number().int().min(0).max(63)),
  edges: z.array(EdgeSchema),
}).strict().superRefine((topology, context) => {
  const reachable = new Set(topology.dispensers)
  const incoming = Array<number>(64).fill(0)
  const outgoing = Array.from({ length: 64 }, () => [] as number[])
  for (const dispenser of topology.dispensers) if (!topology.playable[dispenser]) context.addIssue({ code: 'custom', message: 'Dispenser must be playable' })
  for (const edge of topology.edges) {
    if (!topology.playable[edge.source] || !topology.playable[edge.destination]) { context.addIssue({ code: 'custom', message: 'Transport endpoints must be playable' }); continue }
    outgoing[edge.source]!.push(edge.destination)
    incoming[edge.destination] = incoming[edge.destination]! + 1
  }
  const queue = topology.playable.flatMap((playable, index) => playable && incoming[index] === 0 ? [index] : [])
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const source = queue[cursor]!
    for (const destination of outgoing[source]!) {
      if (reachable.has(source)) reachable.add(destination)
      incoming[destination] = incoming[destination]! - 1
      if (incoming[destination] === 0) queue.push(destination)
    }
  }
  if (queue.length !== topology.playable.filter(Boolean).length) context.addIssue({ code: 'custom', message: 'Transport graph must be acyclic' })
  if (topology.playable.some((playable, index) => playable && !reachable.has(index))) context.addIssue({ code: 'custom', message: 'Every playable cell must be reachable from a dispenser' })
})
export type Topology = z.infer<typeof TopologySchema>
export const rectangularTopology: Topology = TopologySchema.parse({
  playable: Array<boolean>(64).fill(true),
  dispensers: Array.from({ length: 8 }, (_, index) => index),
  edges: Array.from({ length: 56 }, (_, source) => ({ source, destination: source + 8, kind: 'vertical' })),
})
