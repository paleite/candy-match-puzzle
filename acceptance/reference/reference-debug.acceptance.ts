import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'

import { findChromeExecutable, runBrowserHarness } from '../presentation/chrome-harness.mjs'

const chromePath = findChromeExecutable()

const expectedIds = [
  'board-9x9',
  'board-11x9',
  'board-shaped-void',
  'tilemap-decoder',
  'score-targets-3',
  'mode-light-up',
  'mode-order',
  'mode-jelly-order',
  'mode-drop-down',
  'mode-order-drop-down',
  'mode-jelly-drop-down',
  'mode-rainbow-rapids',
  'mode-rainbow-rapids-order',
  'mode-rainbow-rapids-jelly',
  'mode-rainbow-rapids-drop-down',
  'special-striped',
  'special-wrapped',
  'special-color-bomb',
  'special-fish',
  'order-lock',
  'sugar-chest',
  'magic-mixer',
  'color-cannon',
  'conveyor-belt',
  'teleporter',
  'sour-skull',
  'candy-cobra',
  'wonderful-wrapper',
  'multi-frosting',
  'licorice-lock',
  'licorice-square',
  'marmalade',
  'cake-bomb',
  'candy-bomb',
  'falling-icing',
  'mall-o-matic',
  'citrus-chew',
  'color-cluster',
  'sprinks-nest',
  'lucky-candy',
  'chameleon-candy',
  'mystery-candy',
  'time-candy',
  'extra-moves-candy',
  'candy-frog',
  'moonstruck-odus',
  'ingredient-drop',
  'order-items',
] as const

describe('reference feature debug browser smoke', () => {
  it.skipIf(!chromePath)('runs every debug level smoke swap in a real browser and asserts authoritative state', async () => {
    const server = await createServer({
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    try {
      await server.listen()
      const base = server.resolvedUrls?.local[0]
      if (!base) throw new Error('Vite local URL unavailable')
      const url = new URL('acceptance/reference/browser-harness.html?auto=1', base).toString()
      const result = await runBrowserHarness(url, { chromePath: chromePath ?? undefined, timeoutMs: 120000 })
      expect(result.available).toBe(true)
      expect(result.status, result.text.slice(0, 3000)).toBe('PASS')
      const parsed = JSON.parse(result.text) as Readonly<{
        ok: boolean
        count: number
        results: readonly Readonly<{ id: string; name: string; ok: boolean; errors: readonly string[]; swaps: number; status: string }>[]
      }>
      expect(parsed.ok, parsed.results.filter(entry => !entry.ok).map(entry => `${entry.id}: ${entry.errors.join('; ')}`).join('\n')).toBe(true)
      expect(parsed.results).toHaveLength(expectedIds.length)
      expect(parsed.results.filter(entry => entry.ok).map(entry => entry.id.replace(/^ref-/, ''))).toEqual([...expectedIds])
      for (const entry of parsed.results) {
        expect(entry.errors).toEqual([])
        expect(entry.swaps).toBeGreaterThan(0)
      }
    } finally {
      await server.close()
    }
  }, 150000)
})
