import { defineConfig } from 'vitest/config'

// Run explicitly while the production adapter is being implemented.
export default defineConfig({
  test: { include: ['acceptance/presentation/**/*.acceptance.ts'] },
})
