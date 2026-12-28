import type { Adapter } from './contract'
// Integration seam only. Replace with thin bindings to actual production entry points.
// Never implement gameplay, planning, playback or scene reconstruction here.
function missing(): never { throw new Error('RED: bind the production implementation to the acceptance contract') }
export const adapter: Adapter = {resolveFixture:missing,plan:missing,play:missing,renderFixture:missing}
