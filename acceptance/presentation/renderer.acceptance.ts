import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'

import { findChromeExecutable, runBrowserHarness } from './chrome-harness.mjs'

const chromePath = findChromeExecutable()

const expectedNames = [
  'horizontal',
  'bombStripe',
  'wrapped12345',
  'fish',
  'shuffle',
  'blockers',
  'horizontal-intermediate',
  'level1-3-11',
  'level1-4-12',
  'pause-resume',
  'cancel-replace',
  'restart-rapid-navigation',
  'zero-timing',
] as const

const spriteScenarios = new Set(['horizontal', 'bombStripe', 'wrapped12345', 'fish', 'shuffle', 'blockers', 'level1-3-11', 'level1-4-12', 'zero-timing'])

describe('real Pixi browser scene acceptance', () => {
  it.skipIf(!chromePath)('plays representative fixtures and lifecycle scenarios in a real browser scene', async () => {
    const server = await createServer({
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    try {
      await server.listen()
      const base = server.resolvedUrls?.local[0]
      if (!base) throw new Error('Vite local URL unavailable')
      const url = new URL('acceptance/presentation/browser-harness.html?auto=1&fast=1', base).toString()
      const result = await runBrowserHarness(url, { chromePath: chromePath ?? undefined, timeoutMs: 120000 })
      expect(result.status, result.text.slice(0, 2000)).toBe('PASS')
      const parsed = JSON.parse(result.text) as Readonly<{ ok: boolean; results: readonly Readonly<{ name: string; ok: boolean; errors: readonly string[]; sprites?: number; operations?: number; evidence?: string }>[] }>
      expect(parsed.ok).toBe(true)
      expect(parsed.results.map(entry => entry.name)).toEqual([...expectedNames])
      for (const entry of parsed.results) {
        expect(entry.ok, `${entry.name}: ${entry.errors.join('; ')}`).toBe(true)
        expect(entry.errors).toEqual([])
        expect(entry.operations).toBeGreaterThan(0)
        if (spriteScenarios.has(entry.name)) expect(entry.sprites).toBeGreaterThan(0)
      }
    } finally {
      await server.close()
    }
  }, 150000)
})
