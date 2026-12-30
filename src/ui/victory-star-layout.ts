// Reference composition: 360 × 205, with a 94-unit base sprite. The middle star balances the gaps between the rendered silhouettes.
export const VICTORY_STAR_LAYOUT = [
  { x: 66, y: 133, scale: 0.78, rotation: -30 },
  { x: 160.7, y: 103, scale: 1.08, rotation: 19.5 },
  { x: 280, y: 73, scale: 1.38, rotation: -13.5 },
] as const

export function victoryStarStyle(slot: (typeof VICTORY_STAR_LAYOUT)[number]) {
  return {
    left: `${slot.x / 360 * 100}%`,
    top: `${slot.y / 205 * 100}%`,
    width: `${94 * slot.scale / 360 * 100}%`,
    transform: 'translate(-50%, -50%)',
  }
}
