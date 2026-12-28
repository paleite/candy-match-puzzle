import { expect } from 'vitest'
import type { Recording, State, Plan, Operation } from './contract'
export function canonical(state: State) { return { ...state, occupants: [...state.occupants].sort((a,b)=>a.id.localeCompare(b.id)) } }
export function reconstruct(recording: Recording): State {
 const occupants = new Map(recording.initial.occupants.map(o=>[o.id,{...o}]))
 const layers = {...recording.initial.layers}; let {score,moves}=recording.initial
 const seen = new Set<string>(); let tick = -Infinity
 for(const event of recording.events){
  expect(seen.has(event.id)).toBe(false); expect(event.tick).toBeGreaterThanOrEqual(tick); tick=event.tick
  for(const cause of event.causes) expect(seen.has(cause)).toBe(true)
  seen.add(event.id)
  switch(event.kind){
   case 'move': { const occupant=occupants.get(event.occupantId); expect(occupant?.cell).toBe(event.from); occupants.set(event.occupantId,{...occupant!,cell:event.to}); break }
   case 'remove': expect(occupants.get(event.occupantId)?.cell).toBe(event.cell); occupants.delete(event.occupantId); break
   case 'spawn': expect(occupants.has(event.occupant.id)).toBe(false); occupants.set(event.occupant.id,{...event.occupant}); break
   case 'transform': { const occupant=occupants.get(event.occupantId); expect(occupant).toBeDefined(); occupants.set(event.occupantId,{...occupant!,appearance:event.appearance}); break }
   case 'layer': layers[event.cell]=event.value; break
   case 'hud': score=event.score; moves=event.moves; break
   case 'effect': break
  }
 }
 expect(new Set([...occupants.values()].map(o=>o.cell)).size).toBe(occupants.size)
 return canonical({occupants:[...occupants.values()],layers,score,moves})
}
export const end = (operation: Operation) => operation.start+operation.duration
export function validate(recording: Recording, plan: Plan){
 const operations=new Map(plan.operations.map(o=>[o.id,o])); expect(operations.size).toBe(plan.operations.length)
 const events=new Set(recording.events.map(e=>e.id)); const covered=new Set<string>()
 const visiting=new Set<string>(), visited=new Set<string>()
 function visit(id:string){ expect(visiting.has(id)).toBe(false); if(visited.has(id))return; visiting.add(id); const op=operations.get(id)!; for(const dep of op.dependencies){expect(operations.has(dep.operationId)).toBe(true);visit(dep.operationId)} visiting.delete(id);visited.add(id) }
 for(const op of plan.operations){
  expect(events.has(op.eventId)).toBe(true);covered.add(op.eventId)
  expect(Number.isFinite(op.start)&&Number.isFinite(op.duration)).toBe(true);expect(op.start).toBeGreaterThanOrEqual(0);expect(op.duration).toBeGreaterThanOrEqual(0);expect(end(op)).toBeLessThanOrEqual(plan.duration+1e-8)
  for(const value of Object.values(op.milestones)){expect(value).toBeGreaterThanOrEqual(0);expect(value).toBeLessThanOrEqual(op.duration)}
  for(const dep of op.dependencies){const source=operations.get(dep.operationId);expect(source).toBeDefined();const offset=dep.milestone==='start'?0:dep.milestone==='end'?source!.duration:source!.milestones[dep.milestone];expect(Number.isFinite(offset)).toBe(true);expect(op.start+1e-8).toBeGreaterThanOrEqual(source!.start+offset+dep.offset)}
  visit(op.id)
 }
 for(const event of recording.events)expect(covered.has(event.id)).toBe(true)
 const tracks=plan.operations.filter(o=>['move','swap'].includes(o.kind))
 for(const a of tracks)for(const b of tracks)if(a.id!==b.id&&a.occupantId===b.occupantId)expect(Math.min(end(a),end(b))-Math.max(a.start,b.start)).toBeLessThanOrEqual(1e-8)
}
