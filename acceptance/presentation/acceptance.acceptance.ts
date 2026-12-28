import { describe,it,expect } from 'vitest'
import { adapter } from './repository-adapter'
import { names,timing } from './contract'
import { canonical,reconstruct,validate,end } from './oracle'
import { horizontal } from './fixtures'
const profiles=[timing,...[0,.5,2].map(factor=>Object.fromEntries(Object.entries(timing).map(([key,value])=>[key,value*factor])) as typeof timing)]
describe('production recording and playback',()=>{
 for(const name of names)it(name,()=>{
  const recording=adapter.resolveFixture(name);expect(recording.events.length).toBeGreaterThan(0)
  expect(adapter.resolveFixture(name)).toEqual(recording)
  expect(reconstruct(recording)).toEqual(canonical(recording.final))
  for(const profile of profiles){const before=structuredClone(recording);const plan=adapter.plan(recording,profile);expect(recording).toEqual(before);expect(adapter.plan(recording,profile)).toEqual(plan);validate(recording,plan);const player=adapter.play(plan,recording.initial);player.advanceTo(plan.duration);expect(canonical(player.state())).toEqual(canonical(recording.final));expect(player.completions()).toBe(1);expect(new Set(player.executed().map(e=>e.operationId))).toEqual(new Set(plan.operations.map(o=>o.id)))}
 })
})
it('horizontal propagation allows early gravity before distant clear finishes',()=>{
 const plan=adapter.plan(horizontal,timing);validate(horizontal,plan)
 const operation=(id:string,kind:string)=>{const found=plan.operations.find(o=>o.eventId===id&&o.kind===kind);expect(found).toBeDefined();return found!}
 const early=operation('clear-a','clear'),late=operation('clear-b','clear'),fall=operation('fall-a','move'),lateFall=operation('fall-b','move')
 expect(fall.start).toBeGreaterThanOrEqual(end(early)-1e-8);expect(fall.start).toBeLessThan(end(late));expect(lateFall.start).toBeGreaterThanOrEqual(end(late)-1e-8)
})
it('wrapped second blast uses settled temporary occupant and recorded stripe activation',()=>{
 for(const [name,activates] of [['wrapped12345',true],['wrapped2',false],['wrapped3',true]] as const){
  const recording=adapter.resolveFixture(name);const first=recording.events.find(e=>e.kind==='effect'&&e.effect==='wrapped-first');const second=recording.events.find(e=>e.kind==='effect'&&e.effect==='wrapped-second');expect(first).toBeDefined();expect(second).toBeDefined();if(second?.kind!=='effect')throw Error('missing second blast');
  const temporary=recording.events.find(e=>e.kind==='spawn'&&e.occupant.appearance==='temporary-wrapped');if(temporary?.kind!=='spawn')throw Error('missing temporary occupant');const moves=recording.events.filter(e=>e.kind==='move'&&e.occupantId===temporary.occupant.id&&e.tick<=second.tick);expect(moves.length).toBeGreaterThan(0);const last=moves.at(-1);if(last?.kind!=='move')throw Error('missing fall');expect(second.anchor).toBe(last.to)
  const plan=adapter.plan(recording,timing);const blast=plan.operations.find(o=>o.eventId===second.id&&o.kind==='effect')!;const fall=plan.operations.find(o=>o.eventId===last.id&&o.kind==='move')!;expect(blast.start+(blast.milestones.impact??0)).toBeGreaterThanOrEqual(end(fall)-1e-8)
  const stripe=recording.events.find(e=>e.kind==='effect'&&e.effect==='created-stripe');expect(Boolean(stripe)).toBe(activates);if(stripe){const activation=plan.operations.find(o=>o.eventId===stripe.id&&o.kind==='effect')!;expect(activation.start).toBeGreaterThanOrEqual(blast.start+(blast.milestones.impact??0)-1e-8)}
 }
})
it('cancelled generation cannot execute after replacement',()=>{const plan=adapter.plan(horizontal,timing);const player=adapter.play(plan,horizontal.initial);player.advanceTo(.01);player.cancel();const count=player.executed().length;player.replace(plan,horizontal.initial);player.advanceTo(plan.duration);const later=player.executed().slice(count);expect(later.length).toBeGreaterThan(0);expect(new Set(later.map(e=>e.generation)).size).toBe(1);expect(later[0]?.generation).not.toBe(player.executed()[0]?.generation);expect(canonical(player.state())).toEqual(canonical(horizontal.final))})
