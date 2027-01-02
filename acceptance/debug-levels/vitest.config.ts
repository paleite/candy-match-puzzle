import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['acceptance/debug-levels/**/*.acceptance.ts'] },
})
