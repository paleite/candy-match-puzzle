import { z } from 'zod'

import { type BoardGeometry,cellCount } from './geometry'

const EdgeSchema = z.object({ source: z.number().int().nonnegative(), destination: z.number().int().nonnegative(), kind: z.enum(['vertical', 'diagonal', 'portal']) }).strict()
export const TopologySchema = z.object({
  rows: z.number().int().min(1).max(24).default(8),
  columns: z.number().int().min(1).max(24).default(8),
  playable: z.array(z.boolean()),
  dispensers: z.array(z.number().int().nonnegative()),
  edges: z.array(EdgeSchema),
}).strict().superRefine((topology, context) => {
  const cells = topology.rows * topology.columns
  if (topology.playable.length !== cells) context.addIssue({ code: 'custom', path: ['playable'], message: `Playable mask must have ${cells} cells` })
  const incoming = Array<number>(cells).fill(0)
  const outgoing = Array.from({ length: cells }, () => [] as number[])
  const reachable = new Set<number>()
  for (const dispenser of topology.dispensers) {
    if (dispenser >= cells || topology.playable[dispenser] !== true) {
      context.addIssue({ code: 'custom', path: ['dispensers'], message: 'Dispenser must be a playable cell' })
      continue
    }
    reachable.add(dispenser)
  }
  for (const edge of topology.edges) {
    if (edge.source >= cells || edge.destination >= cells || topology.playable[edge.source] !== true || topology.playable[edge.destination] !== true) {
      context.addIssue({ code: 'custom', path: ['edges'], message: 'Transport endpoints must be playable' })
      continue
    }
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

export function rectangularTopologyFor(rows: number, columns: number): Topology {
  const playable = Array<boolean>(rows * columns).fill(true)
  const dispensers = Array.from({ length: columns }, (_, column) => column)
  const edges: Topology['edges'] = []
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns; column++) {
      const source = row * columns + column
      edges.push({ source, destination: source + columns, kind: 'vertical' })
    }
  }
  return TopologySchema.parse({ rows, columns, playable, dispensers, edges })
}

export const rectangularTopology: Topology = rectangularTopologyFor(8, 8)

export function topologyGeometry(topology: Pick<Topology, 'rows' | 'columns'>): BoardGeometry {
  return { rows: topology.rows, columns: topology.columns }
}

export function topologyCells(topology: Pick<Topology, 'rows' | 'columns'>): number {
  return cellCount(topologyGeometry(topology))
}
