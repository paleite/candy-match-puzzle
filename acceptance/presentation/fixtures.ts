import type { Recording } from './contract'
// Hand-authored 8-wide board excerpt. Two independent columns; no domain algorithm used.
export const horizontal: Recording = {
 initial:{occupants:[{id:'early',cell:0,appearance:'green'},{id:'late',cell:7,appearance:'orange'},{id:'a',cell:8,appearance:'blue'},{id:'b',cell:15,appearance:'blue'}],layers:{},score:0,moves:5},
 events:[{id:'stripe',tick:0,causes:[],kind:'effect',effect:'stripe-row',anchor:8,targets:[8,15]}, {id:'clear-a',tick:0,causes:['stripe'],kind:'remove',occupantId:'a',cell:8},{id:'clear-b',tick:0,causes:['stripe'],kind:'remove',occupantId:'b',cell:15},{id:'fall-a',tick:1,causes:['clear-a'],kind:'move',occupantId:'early',from:0,to:8},{id:'fall-b',tick:1,causes:['clear-b'],kind:'move',occupantId:'late',from:7,to:15}],
 final:{occupants:[{id:'early',cell:8,appearance:'green'},{id:'late',cell:15,appearance:'orange'}],layers:{},score:0,moves:5}
}
