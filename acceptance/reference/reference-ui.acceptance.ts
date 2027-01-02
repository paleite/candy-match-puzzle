import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'

import { findChromeExecutable, runBrowserHarness } from '../presentation/chrome-harness.mjs'

const chromePath = findChromeExecutable()

describe('reference feature debug UI browser smoke', () => {
  it.skipIf(!chromePath)('renders every reference debug screen and performs its smoke swaps through the real UI', async () => {
    const server = await createServer({
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    try {
      await server.listen()
      const base = server.resolvedUrls?.local[0]
      if (!base) throw new Error('Vite local URL unavailable')
      const url = new URL('acceptance/reference/ui-harness.html?auto=1', base).toString()
      const result = await runBrowserHarness(url, { chromePath: chromePath ?? undefined, timeoutMs: 150000 })
      expect(result.available).toBe(true)
      expect(result.status, result.text.slice(0, 3000)).toBe('PASS')
      const parsed = JSON.parse(result.text) as Readonly<{
        ok: boolean
        count: number
        results: readonly Readonly<{ id: string; ok: boolean; errors: readonly string[]; swaps: number }>[]
      }>
      const failures = parsed.results.filter(entry => !entry.ok)
      expect(parsed.ok, failures.map(entry => `${entry.id}: ${entry.errors.join('; ')}`).join('\n')).toBe(true)
      expect(parsed.count).toBeGreaterThanOrEqual(48)
      for (const entry of parsed.results) {
        expect(entry.errors).toEqual([])
        expect(entry.swaps).toBeGreaterThan(0)
      }
    } finally {
      await server.close()
    }
  }, 180000)
})
