import { describe, expect, it } from 'vitest'

import { VICTORY_STAR_LAYOUT, victoryStarStyle } from '../../src/ui/victory-star-layout'

describe('victory star composition', () => {
  it('uses the approved ascending geometry in earning order', () => {
    expect(VICTORY_STAR_LAYOUT).toEqual([
      { x: 66, y: 133, scale: 0.78, rotation: -30 },
      { x: 173, y: 103, scale: 1.08, rotation: 19.5 },
      { x: 280, y: 73, scale: 1.38, rotation: -13.5 },
    ])
  })

  it('maps reference coordinates and sizes proportionally to the responsive container', () => {
    for (const slot of VICTORY_STAR_LAYOUT) {
      const style = victoryStarStyle(slot)
      expect(Number.parseFloat(style.left) * 3.6).toBeCloseTo(slot.x)
      expect(Number.parseFloat(style.top) * 2.05).toBeCloseTo(slot.y)
      expect(Number.parseFloat(style.width) * 3.6).toBeCloseTo(94 * slot.scale)
      expect(style.transform).toBe(`translate(-50%, -50%) rotate(${slot.rotation}deg)`)
    }
  })
})
