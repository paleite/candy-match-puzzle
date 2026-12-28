import {it,expect} from 'vitest'
import {horizontal} from './fixtures'
import {canonical,reconstruct,validate} from './oracle'
import type {Plan} from './contract'
it('oracle rejects dropped movement',()=>{const mutated={...horizontal,events:horizontal.events.filter(e=>e.id!=='fall-a')};expect(reconstruct(mutated)).not.toEqual(canonical(horizontal.final))})
it('oracle rejects unknown causal event',()=>{const mutated={...horizontal,events:horizontal.events.map(e=>e.id==='fall-a'?{...e,causes:['missing']}:e)};expect(()=>reconstruct(mutated)).toThrow()})
it('oracle rejects overlapping position tracks',()=>{const plan:Plan={duration:1,operations:horizontal.events.map(e=>({id:e.id,eventId:e.id,kind:e.kind==='move'?'move':'effect',start:0,duration:1,occupantId:e.kind==='move'?'same':undefined,milestones:{},dependencies:[]}))};expect(()=>validate(horizontal,plan)).toThrow()})
