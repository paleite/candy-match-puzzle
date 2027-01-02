import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'

import { DEBUG_LEVELS } from '../../src/levels/debug'
import { findChromeExecutable, runBrowserHarness } from '../presentation/chrome-harness.mjs'

const chromePath = findChromeExecutable()

describe('real GameScreen debug-level browser smoke', () => {
  it.skipIf(!chromePath)('mounts every canonical debug level through GameScreen/PixiBoard and exercises smoke swaps', async () => {
    const server = await createServer({
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    try {
      await server.listen()
      const base = server.resolvedUrls?.local[0]
      if (!base) throw new Error('Vite local URL unavailable')
      const url = new URL('acceptance/debug-levels/browser-harness.html?auto=1', base).toString()
      const result = await runBrowserHarness(url, {
        chromePath: chromePath ?? undefined,
        timeoutMs: 180000,
        windowSize: { width: 1200, height: 900 },
      })
      expect(result.available).toBe(true)
      expect(result.text, 'empty browser result').not.toBe('')
      const parsed = JSON.parse(result.text) as Readonly<{
        ok: boolean
        count: number
        results: readonly Readonly<{ id: string; label: string; ok: boolean; errors: readonly string[]; rows: number; columns: number; movesBefore: number; movesAfter: number; turnsStarted: number; status: string; canvasPixels: Readonly<{ width: number; height: number }> }>[]
        stageChecks: readonly Readonly<{ id: string; ok: boolean; errors: readonly string[]; featureCells: number; sprites: number }>[]
        adapterSamples: readonly Readonly<{ id: string; ok: boolean; errors: readonly string[]; supported: boolean; approximate: boolean; rows: number; columns: number }>[]
      }>
      expect(parsed.count).toBe(DEBUG_LEVELS.length + 1)
      const resultFailures = parsed.results.filter(entry => !entry.ok).map(entry => `${entry.id}: ${entry.errors.join('; ')}`)
      const stageFailures = parsed.stageChecks.filter(entry => !entry.ok).map(entry => `stage ${entry.id}: ${entry.errors.join('; ')}`)
      const adapterFailures = parsed.adapterSamples.filter(entry => !entry.ok).map(entry => `adapter ${entry.id}: ${entry.errors.join('; ')}`)
      expect(parsed.ok, [...resultFailures, ...stageFailures, ...adapterFailures].join('\n')).toBe(true)
      expect(result.status).toBe('PASS')
      for (const debug of DEBUG_LEVELS) {
        const entry = parsed.results.find(candidate => candidate.id === debug.id)
        expect(entry, `missing result for ${debug.id}`).toBeDefined()
        expect(entry?.errors).toEqual([])
        expect(entry?.rows).toBe(debug.level.topology.rows)
        expect(entry?.columns).toBe(debug.level.topology.columns)
        expect(entry?.canvasPixels).toEqual({ width: debug.level.topology.columns * 64, height: debug.level.topology.rows * 64 })
        if (!['debug-horizontal-striped', 'debug-vertical-striped', 'debug-wrapped', 'debug-color-bomb', 'debug-fish', 'debug-hammer', 'debug-shuffle', 'debug-extra-moves'].includes(debug.id)) {
          expect(entry?.turnsStarted).toBeGreaterThanOrEqual(1)
        }
      }
      const campaign = parsed.results.find(entry => entry.id === 'level-1')
      expect(campaign?.ok, campaign?.errors.join('; ')).toBe(true)
      expect(campaign?.movesAfter).toBeLessThan(campaign?.movesBefore ?? 0)
      expect(parsed.stageChecks.length).toBeGreaterThanOrEqual(15)
      for (const check of parsed.stageChecks) {
        expect(check.ok, `${check.id}: ${check.errors.join('; ')}`).toBe(true)
        expect(check.sprites).toBeGreaterThan(0)
      }
      expect(parsed.adapterSamples).toHaveLength(1)
      expect(parsed.adapterSamples[0]?.supported).toBe(true)
      expect(parsed.adapterSamples[0]?.approximate).toBe(false)
      expect(parsed.adapterSamples[0]?.rows).toBe(9)
      expect(parsed.adapterSamples[0]?.columns).toBe(9)
    } finally {
      await server.close()
    }
  }, 210000)
})
