export type Occupant = { id: string; cell: number; appearance: string }
export type State = { occupants: readonly Occupant[]; layers: Readonly<Record<number, number>>; score: number; moves: number }
export type Event = { id: string; tick: number; causes: readonly string[] } & (
 { kind: 'move'; occupantId: string; from: number; to: number } |
 { kind: 'remove'; occupantId: string; cell: number } |
 { kind: 'spawn'; occupant: Occupant } |
 { kind: 'transform'; occupantId: string; appearance: string } |
 { kind: 'effect'; effect: string; anchor: number; targets: readonly number[] } |
 { kind: 'layer'; cell: number; value: number } |
 { kind: 'hud'; score: number; moves: number })
export type Recording = { initial: State; events: readonly Event[]; final: State }
export type Timing = { swap: number; clear: number; fall: number; propagation: number; beam: number; stagger: number; anticipation: number; fishFlight: number }
export type Operation = { id: string; eventId: string; kind: string; start: number; duration: number; occupantId?: string; cell?: number; from?: number; to?: number; appearance?: string; milestones: Readonly<Record<string, number>>; dependencies: readonly { operationId: string; milestone: string; offset: number }[] }
export type Plan = { operations: readonly Operation[]; duration: number }
export type FixtureName = 'horizontal' | 'vertical' | 'bombStripe' | 'wrapped12345' | 'wrapped2' | 'wrapped3' | 'fish' | 'hammer' | 'shuffle' | 'extraMoves' | 'terminal' | 'independent'
export type Adapter = {
 resolveFixture(name: FixtureName): Recording;
 plan(recording: Recording, timing: Timing): Plan;
 play(plan: Plan, initial: State): { advanceTo(time: number): void; pause(): void; resume(): void; cancel(): void; replace(plan: Plan, initial: State): void; state(): State; executed(): readonly { operationId: string; generation: number }[]; completions(): number };
 // Must use actual Pixi scene graph, not a projection of the plan.
 renderFixture(name: FixtureName, timing: Timing): Promise<{ advanceTo(time: number): Promise<void>; state(): Promise<State>; dispose(): Promise<void>; plan: Plan; recording: Recording }>;
}
export const timing: Timing = { swap: .1, clear: .2, fall: .25, propagation: .12, beam: .4, stagger: .27, anticipation: .3, fishFlight: .5 }
export const names: FixtureName[] = ['horizontal','vertical','bombStripe','wrapped12345','wrapped2','wrapped3','fish','hammer','shuffle','extraMoves','terminal','independent']
