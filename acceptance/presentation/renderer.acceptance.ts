import {it,expect} from 'vitest'
import {adapter} from './repository-adapter'
import {timing} from './contract'
import {canonical} from './oracle'
for(const name of ['horizontal','bombStripe','wrapped12345','fish','shuffle'] as const)it(`real Pixi scene: ${name}`,async()=>{const scene=await adapter.renderFixture(name,timing);try{await scene.advanceTo(scene.plan.duration);expect(canonical(await scene.state())).toEqual(canonical(scene.recording.final))}finally{await scene.dispose()}})
